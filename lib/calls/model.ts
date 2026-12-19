import "server-only";
import { FieldValue, type Timestamp, type Transaction } from "firebase-admin/firestore";
import { adminDb, COLLECTIONS } from "@/lib/firebase/admin";
import type { CallEndReason, CallRequestStatus, CallRole, SignalCall } from "@/lib/types";

/** call_requests/{requestId} */
export interface CallRequestDoc {
  callerSessionId: string;
  receiverSessionId: string;
  callerPublicId: string;
  receiverPublicId: string;
  status: CallRequestStatus;
  createdAt: Timestamp | FieldValue;
  expiresAt: Timestamp;
  respondedAt: Timestamp | FieldValue | null;
  activeCallId: string | null;
  endReason: CallEndReason | null;
  purgeAt: Timestamp;
}

/** active_calls/{callId} */
export interface ActiveCallDoc {
  callRequestId: string;
  callerSessionId: string;
  receiverSessionId: string;
  callerPublicId: string;
  receiverPublicId: string;
  roomName: string;
  status: "active" | "ended";
  createdAt: Timestamp | FieldValue;
  endedAt: Timestamp | FieldValue | null;
  endReason: CallEndReason | null;
  purgeAt: Timestamp;
}

export const refs = {
  session: (id: string) => adminDb().collection(COLLECTIONS.sessions).doc(id),
  signal: (id: string) => adminDb().collection(COLLECTIONS.signals).doc(id),
  publicId: (id: string) => adminDb().collection(COLLECTIONS.publicIds).doc(id),
  request: (id: string) => adminDb().collection(COLLECTIONS.requests).doc(id),
  call: (id: string) => adminDb().collection(COLLECTIONS.calls).doc(id),
};

export function isRequestLive(r: Pick<CallRequestDoc, "status" | "expiresAt"> | undefined, now = Date.now()): boolean {
  return !!r && r.status === "ringing" && r.expiresAt.toMillis() > now;
}

export function signalFor(
  requestId: string,
  r: Pick<CallRequestDoc, "callerPublicId" | "receiverPublicId" | "status" | "expiresAt" | "activeCallId" | "endReason">,
  role: CallRole,
): SignalCall {
  return {
    requestId,
    role,
    peerPublicId: role === "caller" ? r.receiverPublicId : r.callerPublicId,
    status: r.status,
    activeCallId: r.activeCallId,
    expiresAtMs: r.expiresAt.toMillis(),
    reason: r.endReason,
    updatedAtMs: Date.now(),
  };
}

/**
 * Publish the call state to both participants' signal documents. mergeFields
 * replaces `call` wholesale so no stale fields from a previous call survive.
 */
export function writeSignals(
  tx: Transaction,
  requestId: string,
  r: Parameters<typeof signalFor>[1] & Pick<CallRequestDoc, "callerSessionId" | "receiverSessionId">,
  existing: { caller: boolean; receiver: boolean },
): void {
  const opts = { mergeFields: ["call", "updatedAt"] };
  if (existing.caller) {
    tx.set(refs.signal(r.callerSessionId), { call: signalFor(requestId, r, "caller"), updatedAt: FieldValue.serverTimestamp() }, opts);
  }
  if (existing.receiver) {
    tx.set(refs.signal(r.receiverSessionId), { call: signalFor(requestId, r, "receiver"), updatedAt: FieldValue.serverTimestamp() }, opts);
  }
}
