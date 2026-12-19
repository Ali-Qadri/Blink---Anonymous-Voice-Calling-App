import "server-only";
import { randomBytes } from "node:crypto";
import { FieldValue, Timestamp, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";
import { ApiError } from "@/lib/api/errors";
import type { AuthedGuest, GuestSessionDoc } from "@/lib/auth/guest-session";
import { CALL_RECORD_RETENTION_MS, RING_TIMEOUT_MS } from "@/lib/config";
import { adminDb, COLLECTIONS } from "@/lib/firebase/admin";
import { closeCallRoom, createCallRoom, createParticipantToken, livekitServerUrl } from "@/lib/livekit/server";
import { bump, peekCount, rateLimit } from "@/lib/rate-limit";
import type { CallEndReason, CallRequestStatus, CallTokenResponse } from "@/lib/types";
import { isRequestLive, refs, writeSignals, type ActiveCallDoc, type CallRequestDoc } from "./model";

const randomId = () => randomBytes(16).toString("hex");
const DECLINE_WINDOW_MS = 15 * 60_000;
const DECLINE_BLOCK_THRESHOLD = 3;

function sessionOnline(s: GuestSessionDoc | undefined, now: number): s is GuestSessionDoc {
  return !!s && s.status === "active" && s.expiresAt.toMillis() > now && s.purgeAt.toMillis() > now;
}

/**
 * Move a ringing request to a terminal status inside a transaction: update the
 * request, release both sessions' pending pointers and notify both sides.
 */
function finishRequest(
  tx: Transaction,
  requestId: string,
  r: CallRequestDoc,
  callerSnap: DocumentSnapshot,
  receiverSnap: DocumentSnapshot,
  status: Exclude<CallRequestStatus, "ringing" | "accepted">,
  reason: CallEndReason | null = null,
): void {
  const now = Date.now();
  tx.update(refs.request(requestId), {
    status,
    endReason: reason,
    respondedAt: FieldValue.serverTimestamp(),
    purgeAt: Timestamp.fromMillis(now + CALL_RECORD_RETENTION_MS),
  });
  for (const snap of [callerSnap, receiverSnap]) {
    if (snap.exists && (snap.data() as GuestSessionDoc).pendingRequestId === requestId) {
      tx.update(snap.ref, { pendingRequestId: null });
    }
  }
  writeSignals(tx, requestId, { ...r, status, endReason: reason }, {
    caller: callerSnap.exists,
    receiver: receiverSnap.exists,
  });
}

// ---------------------------------------------------------------------------
// Initiate
// ---------------------------------------------------------------------------

export async function requestCall(
  caller: AuthedGuest,
  targetPublicId: string,
  ip: string,
): Promise<{ requestId: string; expiresAtMs: number }> {
  if (caller.session.publicId === targetPublicId) {
    throw new ApiError(400, "SELF_CALL", "That's your own ID. Enter the ID of the person you want to call.");
  }

  await rateLimit(`call:session:${caller.sessionId}`, 6, 60_000, "You're placing calls too quickly. Wait a moment and try again.");
  await rateLimit(`call:ip:${ip}`, 60, 10 * 60_000);

  const db = adminDb();
  const idSnap = await refs.publicId(targetPublicId).get();
  if (!idSnap.exists) {
    // Unknown IDs count against a small budget to make ID enumeration slow.
    await rateLimit(`lookup-miss:session:${caller.sessionId}`, 10, 10 * 60_000, "Too many unknown IDs. Please wait a few minutes before trying again.");
    await rateLimit(`lookup-miss:ip:${ip}`, 30, 10 * 60_000, "Too many unknown IDs. Please wait a few minutes before trying again.");
    throw new ApiError(404, "ID_NOT_FOUND", "No one is using that ID right now. Check the number and try again.");
  }
  const targetSessionId = (idSnap.data() as { sessionId: string }).sessionId;
  if (targetSessionId === caller.sessionId) {
    throw new ApiError(400, "SELF_CALL", "That's your own ID. Enter the ID of the person you want to call.");
  }

  if ((await peekCount(`declines:${targetSessionId}:${caller.sessionId}`, DECLINE_WINDOW_MS)) >= DECLINE_BLOCK_THRESHOLD) {
    throw new ApiError(403, "BLOCKED", "This person declined your recent calls. Please try again later.");
  }
  await rateLimit(`pair:${caller.sessionId}:${targetSessionId}`, 5, 10 * 60_000, "You've called this ID several times. Please wait a few minutes before calling again.");

  const requestId = randomId();
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const callerRef = refs.session(caller.sessionId);
    const targetRef = refs.session(targetSessionId);
    const [cSnap, tSnap] = await tx.getAll(callerRef, targetRef);
    const c = cSnap.data() as GuestSessionDoc | undefined;
    const t = tSnap.data() as GuestSessionDoc | undefined;
    if (!c || c.purgeAt.toMillis() <= now) {
      throw new ApiError(410, "SESSION_EXPIRED", "Your temporary session has expired.");
    }
    if (!t || t.purgeAt.toMillis() <= now || t.publicId !== targetPublicId) {
      throw new ApiError(404, "ID_NOT_FOUND", "No one is using that ID right now. Check the number and try again.");
    }
    if (!sessionOnline(t, now)) {
      throw new ApiError(409, "USER_OFFLINE", `${targetPublicId} is offline right now.`);
    }

    // Busy checks: pointers can be stale, so read what they point to.
    const lookups: { who: "caller" | "target"; ref: FirebaseFirestore.DocumentReference }[] = [];
    if (c.activeCallId) lookups.push({ who: "caller", ref: refs.call(c.activeCallId) });
    if (c.pendingRequestId) lookups.push({ who: "caller", ref: refs.request(c.pendingRequestId) });
    if (t.activeCallId) lookups.push({ who: "target", ref: refs.call(t.activeCallId) });
    if (t.pendingRequestId) lookups.push({ who: "target", ref: refs.request(t.pendingRequestId) });
    const snaps = lookups.length ? await tx.getAll(...lookups.map((l) => l.ref)) : [];
    const busy = { caller: false, target: false };
    snaps.forEach((snap, i) => {
      const data = snap.data();
      if (!data) return;
      const live =
        snap.ref.parent.id === COLLECTIONS.calls
          ? (data as ActiveCallDoc).status === "active"
          : isRequestLive(data as CallRequestDoc, now);
      if (live) busy[lookups[i]!.who] = true;
    });
    if (busy.caller) throw new ApiError(409, "CALLER_BUSY", "You're already in a call. End it before starting another.");
    if (busy.target) throw new ApiError(409, "RECIPIENT_BUSY", `${targetPublicId} is on another call. Try again shortly.`);

    const expiresAt = Timestamp.fromMillis(now + RING_TIMEOUT_MS);
    const request: CallRequestDoc = {
      callerSessionId: caller.sessionId,
      receiverSessionId: targetSessionId,
      callerPublicId: c.publicId,
      receiverPublicId: t.publicId,
      status: "ringing",
      createdAt: FieldValue.serverTimestamp(),
      expiresAt,
      respondedAt: null,
      activeCallId: null,
      endReason: null,
      purgeAt: Timestamp.fromMillis(now + CALL_RECORD_RETENTION_MS),
    };
    tx.set(refs.request(requestId), request);
    tx.update(callerRef, { pendingRequestId: requestId });
    tx.update(targetRef, { pendingRequestId: requestId });
    writeSignals(tx, requestId, request, { caller: true, receiver: true });
    return { requestId, expiresAtMs: expiresAt.toMillis() };
  });
}

// ---------------------------------------------------------------------------
// Respond (accept / decline)
// ---------------------------------------------------------------------------

type RespondOutcome = "accepted" | "rejected" | "expired" | "caller_left";

export async function respondToCall(
  receiver: AuthedGuest,
  requestId: string,
  accept: boolean,
): Promise<{ outcome: "accepted" | "rejected" }> {
  // Create the LiveKit room before committing, so that once both clients see
  // "accepted" the room already exists with the 2-participant limit.
  const roomName = accept ? `blink-${randomBytes(16).toString("hex")}` : null;
  if (roomName) {
    const pre = await refs.request(requestId).get();
    const r = pre.data() as CallRequestDoc | undefined;
    if (!r || r.receiverSessionId !== receiver.sessionId) {
      throw new ApiError(404, "CALL_NOT_FOUND", "This call no longer exists.");
    }
    try {
      await createCallRoom(roomName);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      console.error("[blink] LiveKit createRoom failed", err);
      throw new ApiError(502, "LIVEKIT_FAILED", "We couldn't open a voice channel. Please try again.");
    }
  }

  const callId = randomId();
  let outcome: RespondOutcome;
  let callerSessionId = "";
  try {
    outcome = await adminDb().runTransaction<RespondOutcome>(async (tx) => {
      const now = Date.now();
      const reqSnap = await tx.get(refs.request(requestId));
      const r = reqSnap.data() as CallRequestDoc | undefined;
      if (!r || r.receiverSessionId !== receiver.sessionId) {
        throw new ApiError(404, "CALL_NOT_FOUND", "This call no longer exists.");
      }
      callerSessionId = r.callerSessionId;
      if (r.status !== "ringing") {
        const msg = r.status === "cancelled" ? "The caller hung up." : "This call is no longer ringing.";
        throw new ApiError(409, "CALL_NOT_ACTIVE", msg);
      }
      const [cSnap, rSnap] = await tx.getAll(refs.session(r.callerSessionId), refs.session(r.receiverSessionId));
      if (r.expiresAt.toMillis() <= now) {
        finishRequest(tx, requestId, r, cSnap, rSnap, "expired");
        return "expired";
      }
      if (!sessionOnline(cSnap.data() as GuestSessionDoc | undefined, now)) {
        finishRequest(tx, requestId, r, cSnap, rSnap, "cancelled", "peer_left");
        return "caller_left";
      }
      if (!accept) {
        finishRequest(tx, requestId, r, cSnap, rSnap, "rejected");
        return "rejected";
      }

      const call: ActiveCallDoc = {
        callRequestId: requestId,
        callerSessionId: r.callerSessionId,
        receiverSessionId: r.receiverSessionId,
        callerPublicId: r.callerPublicId,
        receiverPublicId: r.receiverPublicId,
        roomName: roomName!,
        status: "active",
        createdAt: FieldValue.serverTimestamp(),
        endedAt: null,
        endReason: null,
        purgeAt: Timestamp.fromMillis(now + CALL_RECORD_RETENTION_MS),
      };
      tx.set(refs.call(callId), call);
      tx.update(refs.request(requestId), {
        status: "accepted",
        activeCallId: callId,
        respondedAt: FieldValue.serverTimestamp(),
      });
      tx.update(cSnap.ref, { activeCallId: callId, pendingRequestId: null });
      tx.update(rSnap.ref, { activeCallId: callId, pendingRequestId: null });
      writeSignals(tx, requestId, { ...r, status: "accepted", activeCallId: callId }, { caller: true, receiver: true });
      return "accepted";
    });
  } catch (err) {
    if (roomName) await closeCallRoom(roomName);
    throw err;
  }

  if (outcome !== "accepted" && roomName) await closeCallRoom(roomName);
  if (outcome === "expired") throw new ApiError(410, "CALL_EXPIRED", "This call timed out before it was answered.");
  if (outcome === "caller_left") throw new ApiError(409, "CALLER_LEFT", "The caller is no longer available.");
  if (outcome === "rejected") {
    await bump(`declines:${receiver.sessionId}:${callerSessionId}`, DECLINE_WINDOW_MS);
  }
  return { outcome };
}

// ---------------------------------------------------------------------------
// Cancel (caller) / timeout (either side)
// ---------------------------------------------------------------------------

export async function cancelCall(
  guest: AuthedGuest,
  requestId: string,
  reason: "cancel" | "timeout",
): Promise<{ status: CallRequestStatus }> {
  return adminDb().runTransaction(async (tx) => {
    const now = Date.now();
    const reqSnap = await tx.get(refs.request(requestId));
    const r = reqSnap.data() as CallRequestDoc | undefined;
    const isCaller = r?.callerSessionId === guest.sessionId;
    const isReceiver = r?.receiverSessionId === guest.sessionId;
    if (!r || (!isCaller && !isReceiver)) {
      throw new ApiError(404, "CALL_NOT_FOUND", "This call no longer exists.");
    }
    if (r.status !== "ringing") return { status: r.status }; // idempotent
    let status: "cancelled" | "expired";
    if (reason === "timeout") {
      // Allow a little clock skew between client and server.
      if (r.expiresAt.toMillis() > now + 1_500) {
        throw new ApiError(409, "CALL_NOT_ACTIVE", "This call is still ringing.");
      }
      status = "expired";
    } else {
      if (!isCaller) throw new ApiError(403, "CALL_NOT_FOUND", "Only the caller can cancel this call.");
      status = "cancelled";
    }
    const [cSnap, rSnap] = await tx.getAll(refs.session(r.callerSessionId), refs.session(r.receiverSessionId));
    finishRequest(tx, requestId, r, cSnap, rSnap, status);
    return { status };
  });
}

// ---------------------------------------------------------------------------
// End
// ---------------------------------------------------------------------------

/**
 * End an active call: mark it ended, release both sessions, notify both sides
 * and close the LiveKit room (which disconnects anyone still connected).
 * Idempotent. When `bySessionId` is given, that session must be a participant.
 */
export async function endActiveCall(callId: string, reason: CallEndReason, bySessionId?: string): Promise<boolean> {
  const roomName = await adminDb().runTransaction<string | null>(async (tx) => {
    const callSnap = await tx.get(refs.call(callId));
    const c = callSnap.data() as ActiveCallDoc | undefined;
    if (!c) return null;
    if (bySessionId && c.callerSessionId !== bySessionId && c.receiverSessionId !== bySessionId) {
      throw new ApiError(404, "CALL_NOT_FOUND", "This call no longer exists.");
    }
    if (c.status !== "active") return null;
    const [reqSnap, aSnap, bSnap] = await tx.getAll(
      refs.request(c.callRequestId),
      refs.session(c.callerSessionId),
      refs.session(c.receiverSessionId),
    );
    const now = Date.now();
    tx.update(callSnap.ref, {
      status: "ended",
      endedAt: FieldValue.serverTimestamp(),
      endReason: reason,
      purgeAt: Timestamp.fromMillis(now + CALL_RECORD_RETENTION_MS),
    });
    const r = reqSnap.data() as CallRequestDoc | undefined;
    if (r) tx.update(reqSnap.ref, { status: "ended", endReason: reason });
    for (const snap of [aSnap, bSnap]) {
      if (snap.exists && (snap.data() as GuestSessionDoc).activeCallId === callId) {
        tx.update(snap.ref, { activeCallId: null });
      }
    }
    if (r) {
      writeSignals(tx, c.callRequestId, { ...r, status: "ended", endReason: reason, activeCallId: callId }, {
        caller: aSnap.exists,
        receiver: bSnap.exists,
      });
    }
    return c.roomName;
  });
  if (roomName) await closeCallRoom(roomName);
  return roomName !== null;
}

/** Close a ringing request on behalf of the system (e.g. a session purge). */
export async function closeRingingRequest(
  requestId: string,
  status: "cancelled" | "expired",
  reason: CallEndReason | null,
): Promise<void> {
  await adminDb().runTransaction(async (tx) => {
    const reqSnap = await tx.get(refs.request(requestId));
    const r = reqSnap.data() as CallRequestDoc | undefined;
    if (!r || r.status !== "ringing") return;
    const [cSnap, rSnap] = await tx.getAll(refs.session(r.callerSessionId), refs.session(r.receiverSessionId));
    finishRequest(tx, requestId, r, cSnap, rSnap, status, reason);
  });
}

/** End whatever the guest is doing: an active call, or a ringing request. */
export async function endCall(guest: AuthedGuest, reason: CallEndReason): Promise<{ ended: boolean }> {
  const snap = await refs.session(guest.sessionId).get();
  const s = snap.data() as GuestSessionDoc | undefined;
  if (!s) throw new ApiError(410, "SESSION_EXPIRED", "Your temporary session has expired.");
  if (s.activeCallId) {
    return { ended: await endActiveCall(s.activeCallId, reason, guest.sessionId) };
  }
  if (s.pendingRequestId) {
    const reqSnap = await refs.request(s.pendingRequestId).get();
    const r = reqSnap.data() as CallRequestDoc | undefined;
    if (r && r.status === "ringing") {
      const status = r.callerSessionId === guest.sessionId ? "cancelled" : "rejected";
      await adminDb().runTransaction(async (tx) => {
        const fresh = await tx.get(reqSnap.ref);
        const fr = fresh.data() as CallRequestDoc | undefined;
        if (!fr || fr.status !== "ringing") return;
        const [cSnap, rSnap] = await tx.getAll(refs.session(fr.callerSessionId), refs.session(fr.receiverSessionId));
        finishRequest(tx, reqSnap.id, fr, cSnap, rSnap, status);
      });
      return { ended: true };
    }
  }
  return { ended: false };
}

/** Used by the LiveKit webhook when a participant leaves or a room closes. */
export async function endCallByRoom(roomName: string, reason: CallEndReason): Promise<void> {
  const q = await adminDb()
    .collection(COLLECTIONS.calls)
    .where("roomName", "==", roomName)
    .where("status", "==", "active")
    .limit(1)
    .get();
  for (const doc of q.docs) await endActiveCall(doc.id, reason);
}

// ---------------------------------------------------------------------------
// Token
// ---------------------------------------------------------------------------

export async function issueCallToken(guest: AuthedGuest): Promise<CallTokenResponse> {
  await rateLimit(`token:${guest.sessionId}`, 20, 60_000);
  const callId = guest.session.activeCallId;
  if (!callId) throw new ApiError(409, "CALL_NOT_ACTIVE", "You're not in an active call.");
  const snap = await refs.call(callId).get();
  const c = snap.data() as ActiveCallDoc | undefined;
  const isCaller = c?.callerSessionId === guest.sessionId;
  const isReceiver = c?.receiverSessionId === guest.sessionId;
  if (!c || c.status !== "active" || (!isCaller && !isReceiver)) {
    throw new ApiError(409, "CALL_NOT_ACTIVE", "This call has already ended.");
  }
  const token = await createParticipantToken(c.roomName, guest.session.publicId);
  return {
    token,
    serverUrl: livekitServerUrl(),
    peerPublicId: isCaller ? c.receiverPublicId : c.callerPublicId,
  };
}
