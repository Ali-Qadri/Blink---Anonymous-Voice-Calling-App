/** Timing and limits shared by client and server. All values in milliseconds. */
export const HEARTBEAT_INTERVAL_MS = 15_000;
/** A guest is reachable only if it sent a heartbeat within this window. */
export const ONLINE_WINDOW_MS = 60_000;
/** After a tab hides/closes, how long a refresh has to reclaim the session. */
export const LEAVE_GRACE_MS = 15_000;
/** A session with no heartbeat for this long is deleted (crash / lost network). */
export const SESSION_PURGE_MS = 5 * 60_000;
/** How long an unanswered call rings before it expires. */
export const RING_TIMEOUT_MS = 30_000;
/** How long ended call records are retained before TTL deletion. */
export const CALL_RECORD_RETENTION_MS = 24 * 60 * 60_000;
/** If the other participant never joins the room within this window, end the call. */
export const PEER_JOIN_TIMEOUT_MS = 25_000;

export const PUBLIC_ID_MIN = 100_000;
export const PUBLIC_ID_MAX = 999_999;

export const SESSION_STORAGE_KEY = "blink.session.v1";
