import "server-only";
import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { ApiError } from "@/lib/api/errors";
import { adminDb, COLLECTIONS } from "@/lib/firebase/admin";

interface Bucket {
  count: number;
  windowStart: Timestamp;
  expiresAt: Timestamp;
}

/** Keys may contain IPs or session ids, so only a hash is stored. */
function bucketRef(key: string) {
  const id = createHash("sha256").update(key).digest("hex").slice(0, 40);
  return adminDb().collection(COLLECTIONS.rateLimits).doc(id);
}

/**
 * Fixed-window counter stored in Firestore so it holds across serverless
 * instances. Throws 429 once `limit` hits are recorded in `windowMs`.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  message = "You're doing that too often. Please wait a minute and try again.",
): Promise<void> {
  const ref = bucketRef(key);
  const allowed = await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    const data = snap.exists ? (snap.data() as Bucket) : null;
    if (!data || data.windowStart.toMillis() + windowMs <= now) {
      tx.set(ref, {
        count: 1,
        windowStart: Timestamp.fromMillis(now),
        expiresAt: Timestamp.fromMillis(now + windowMs),
      });
      return true;
    }
    if (data.count >= limit) return false;
    tx.update(ref, { count: data.count + 1 });
    return true;
  });
  if (!allowed) throw new ApiError(429, "RATE_LIMITED", message);
}

/** Read a counter without incrementing it. */
export async function peekCount(key: string, windowMs: number): Promise<number> {
  const snap = await bucketRef(key).get();
  if (!snap.exists) return 0;
  const data = snap.data() as Bucket;
  return data.windowStart.toMillis() + windowMs <= Date.now() ? 0 : data.count;
}

/** Increment a counter without enforcing a limit. */
export async function bump(key: string, windowMs: number): Promise<void> {
  await rateLimit(key, Number.MAX_SAFE_INTEGER, windowMs).catch(() => undefined);
}
