import "server-only";
import { randomInt } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "@/lib/api/errors";
import {
  hashSecret,
  newSessionId,
  newSessionSecret,
  type AuthedGuest,
  type GuestSessionDoc,
} from "@/lib/auth/guest-session";
import { closeRingingRequest, endActiveCall } from "@/lib/calls/call-service";
import { refs } from "@/lib/calls/model";
import {
  LEAVE_GRACE_MS,
  ONLINE_WINDOW_MS,
  PUBLIC_ID_MAX,
  PUBLIC_ID_MIN,
  SESSION_PURGE_MS,
} from "@/lib/config";
import { adminDb, COLLECTIONS } from "@/lib/firebase/admin";
import { rateLimit } from "@/lib/rate-limit";
import type { CreateGuestResponse, GuestSignal, GuestStatusResponse } from "@/lib/types";

const MAX_ALLOCATION_ATTEMPTS = 12;

/** Cryptographically secure six-digit ID with no leading zero. */
export function generatePublicId(): string {
  return String(randomInt(PUBLIC_ID_MIN, PUBLIC_ID_MAX + 1));
}

/**
 * Create a guest session and atomically claim a unique public ID.
 *
 * Uniqueness is enforced by public_ids/{publicId}: a transaction only claims
 * the ID if that document is absent or points at a session that has expired.
 */
export async function createGuestSession(firebaseUid: string, ip: string): Promise<CreateGuestResponse> {
  // Relaxed outside production so local multi-tab testing doesn't trip it.
  const perIpLimit = process.env.NODE_ENV === "production" ? 20 : 500;
  await rateLimit(`guest-create:ip:${ip}`, perIpLimit, 10 * 60_000, "Too many new sessions from your network. Please wait a few minutes.");
  await rateLimit(`guest-create:uid:${firebaseUid}`, 5, 10 * 60_000);

  const db = adminDb();
  const sessionId = newSessionId();
  const secret = newSessionSecret();

  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt++) {
    const publicId = generatePublicId();
    const claimed = await db.runTransaction(async (tx) => {
      const now = Date.now();
      const idRef = refs.publicId(publicId);
      const idSnap = await tx.get(idRef);
      if (idSnap.exists) {
        const holderId = (idSnap.data() as { sessionId: string }).sessionId;
        const holder = await tx.get(refs.session(holderId));
        const h = holder.data() as GuestSessionDoc | undefined;
        if (h && h.purgeAt.toMillis() > now) return false; // genuinely in use
      }
      const session: GuestSessionDoc = {
        publicId,
        firebaseUid,
        sessionSecretHash: hashSecret(secret),
        status: "active",
        createdAt: FieldValue.serverTimestamp() as unknown as Timestamp,
        lastSeenAt: FieldValue.serverTimestamp() as unknown as Timestamp,
        expiresAt: Timestamp.fromMillis(now + ONLINE_WINDOW_MS),
        purgeAt: Timestamp.fromMillis(now + SESSION_PURGE_MS),
        activeCallId: null,
        pendingRequestId: null,
      };
      const signal: GuestSignal & { firebaseUid: string; updatedAt: FieldValue } = {
        firebaseUid,
        publicId,
        sessionStatus: "active",
        call: null,
        updatedAt: FieldValue.serverTimestamp(),
      };
      tx.set(idRef, { sessionId, claimedAt: FieldValue.serverTimestamp() });
      tx.set(refs.session(sessionId), session);
      tx.set(refs.signal(sessionId), signal);
      return true;
    });
    if (claimed) return { sessionId, sessionSecret: secret, publicId };
  }
  throw new ApiError(503, "ID_SPACE_EXHAUSTED", "We couldn't assign an ID right now. Please try again.");
}

/** Keep a session alive. Also revives a session that is inside its leave grace period (page refresh). */
export async function heartbeat(guest: AuthedGuest): Promise<GuestStatusResponse> {
  const now = Date.now();
  const update = {
    status: "active" as const,
    lastSeenAt: FieldValue.serverTimestamp(),
    expiresAt: Timestamp.fromMillis(now + ONLINE_WINDOW_MS),
    purgeAt: Timestamp.fromMillis(now + SESSION_PURGE_MS),
  };
  try {
    await refs.session(guest.sessionId).update(update);
  } catch {
    throw new ApiError(410, "SESSION_EXPIRED", "Your temporary session has expired.");
  }
  if (guest.session.status !== "active") {
    await refs.signal(guest.sessionId).set({ sessionStatus: "active" }, { merge: true });
  }
  return getStatus({ ...guest, session: { ...guest.session, status: "active", expiresAt: update.expiresAt } });
}

export async function getStatus(guest: AuthedGuest): Promise<GuestStatusResponse> {
  const signal = (await refs.signal(guest.sessionId).get()).data() as GuestSignal | undefined;
  const now = Date.now();
  return {
    publicId: guest.session.publicId,
    status: guest.session.status,
    online: guest.session.status === "active" && guest.session.expiresAt.toMillis() > now,
    call: signal?.call ?? null,
  };
}

/** End any call or ringing request the session is part of. */
async function releaseCalls(session: GuestSessionDoc): Promise<void> {
  if (session.activeCallId) await endActiveCall(session.activeCallId, "peer_left");
  if (session.pendingRequestId) await closeRingingRequest(session.pendingRequestId, "cancelled", "peer_left");
}

/**
 * Tab hidden/closed (pagehide) or explicit "End session".
 *  - pagehide: go offline immediately, end calls, keep the identity for a short
 *    grace period so a refresh can reclaim it.
 *  - end: delete the identity now.
 */
export async function leave(guest: AuthedGuest, mode: "pagehide" | "end"): Promise<void> {
  const now = Date.now();
  await refs.session(guest.sessionId).update({
    status: "leaving",
    expiresAt: Timestamp.fromMillis(now),
    purgeAt: Timestamp.fromMillis(now + (mode === "end" ? 0 : LEAVE_GRACE_MS)),
  });
  await releaseCalls(guest.session);
  if (mode === "end") {
    await purgeSession(guest.sessionId);
  } else {
    await refs.signal(guest.sessionId).set({ sessionStatus: "leaving" }, { merge: true });
  }
}

/** Permanently delete a session, its signal document and its public ID claim. */
export async function purgeSession(sessionId: string): Promise<void> {
  const snap = await refs.session(sessionId).get();
  const s = snap.data() as GuestSessionDoc | undefined;
  if (s) {
    // Make sure nobody can reach it while calls are being torn down.
    if (s.status === "active") {
      await snap.ref.update({ status: "leaving", expiresAt: Timestamp.fromMillis(Date.now()) }).catch(() => undefined);
    }
    await releaseCalls(s);
  }
  await adminDb().runTransaction(async (tx) => {
    const fresh = await tx.get(refs.session(sessionId));
    const data = fresh.data() as GuestSessionDoc | undefined;
    const idRef = data ? refs.publicId(data.publicId) : null;
    const idSnap = idRef ? await tx.get(idRef) : null;
    if (idSnap?.exists && (idSnap.data() as { sessionId: string }).sessionId === sessionId) {
      tx.delete(idSnap.ref);
    }
    tx.delete(refs.session(sessionId));
    tx.delete(refs.signal(sessionId));
  });
}

/** Delete sessions whose purge time has passed. Returns how many were removed. */
export async function sweepExpiredSessions(limit = 25): Promise<number> {
  const q = await adminDb()
    .collection(COLLECTIONS.sessions)
    .where("purgeAt", "<=", Timestamp.fromMillis(Date.now()))
    .limit(limit)
    .get();
  await Promise.all(
    q.docs.map((d) =>
      purgeSession(d.id).catch((err) => console.error("[blink] purge failed", d.id, err)),
    ),
  );
  return q.size;
}

let lastOpportunisticSweep = 0;

/**
 * Run a sweep at most every 30 s per server instance. Called after heartbeats so
 * expired sessions are cleaned up continuously even without a cron job.
 */
export async function maybeSweep(): Promise<void> {
  const now = Date.now();
  if (now - lastOpportunisticSweep < 30_000) return;
  lastOpportunisticSweep = now;
  try {
    await sweepExpiredSessions();
  } catch (err) {
    console.error("[blink] sweep failed", err);
  }
}
