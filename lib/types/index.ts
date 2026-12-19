/**
 * Shared types for Blink. Server-only document shapes live alongside the
 * client-visible shapes so both sides agree on statuses and payloads.
 */

export type GuestStatus = "active" | "leaving";

export type CallRequestStatus =
  | "ringing"
  | "accepted"
  | "rejected"
  | "cancelled"
  | "ended"
  | "expired";

export type CallEndReason =
  | "hangup"
  | "peer_left"
  | "disconnected"
  | "session_expired"
  | "livekit_failed"
  | "no_peer";

export type CallRole = "caller" | "receiver";

/** The call state each guest sees in their own realtime signal document. */
export interface SignalCall {
  requestId: string;
  role: CallRole;
  peerPublicId: string;
  status: CallRequestStatus;
  activeCallId: string | null;
  expiresAtMs: number;
  reason: CallEndReason | null;
  updatedAtMs: number;
}

/** guest_signals/{sessionId}: the only document a client may read. */
export interface GuestSignal {
  publicId: string;
  sessionStatus: GuestStatus;
  call: SignalCall | null;
}

/** Payload returned by /api/guest/create. */
export interface CreateGuestResponse {
  sessionId: string;
  sessionSecret: string;
  publicId: string;
}

/** Payload returned by /api/guest/status and /api/guest/heartbeat. */
export interface GuestStatusResponse {
  publicId: string;
  status: GuestStatus;
  online: boolean;
  call: SignalCall | null;
}

export interface CallTokenResponse {
  token: string;
  serverUrl: string;
  peerPublicId: string;
}

export type ErrorCode =
  | "INVALID_INPUT"
  | "INVALID_ID"
  | "ID_NOT_FOUND"
  | "USER_OFFLINE"
  | "SELF_CALL"
  | "RECIPIENT_BUSY"
  | "CALLER_BUSY"
  | "CALL_NOT_FOUND"
  | "CALL_EXPIRED"
  | "CALL_NOT_ACTIVE"
  | "CALLER_LEFT"
  | "BLOCKED"
  | "RATE_LIMITED"
  | "UNAUTHORIZED"
  | "SESSION_EXPIRED"
  | "FORBIDDEN_ORIGIN"
  | "LIVEKIT_FAILED"
  | "CONFIG_MISSING"
  | "ID_SPACE_EXHAUSTED"
  | "INTERNAL"
  // client-only codes
  | "NETWORK"
  | "MIC_DENIED"
  | "MIC_NOT_FOUND"
  | "MIC_UNAVAILABLE";

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string };
}
