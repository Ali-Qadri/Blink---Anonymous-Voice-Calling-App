import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { ApiError } from "@/lib/api/errors";
import { assertSameOrigin } from "@/lib/api/request";
import { adminAuth, adminDb, COLLECTIONS } from "@/lib/firebase/admin";
import { credentialSchema } from "@/lib/validation/schemas";
import type { GuestStatus } from "@/lib/types";

/** Firestore shape of guest_sessions/{sessionId}. Never sent to clients. */
export interface GuestSessionDoc {
  publicId: string;
  firebaseUid: string;
  sessionSecretHash: string;
  status: GuestStatus;
  createdAt: Timestamp;
  lastSeenAt: Timestamp;
  /** Reachable until this instant (last heartbeat + online window). */
  expiresAt: Timestamp;
  /** Deleted after this instant (TTL policy + sweeper). */
  purgeAt: Timestamp;
  activeCallId: string | null;
  pendingRequestId: string | null;
}

export interface AuthedGuest {
  sessionId: string;
  session: GuestSessionDoc;
}

export const SESSION_HEADER = "x-blink-session";

export function newSessionId(): string {
  return randomBytes(16).toString("hex");
}

/** 256-bit secret, base64url (43 chars). */
export function newSessionSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function secretMatches(secret: string, expectedHash: string): boolean {
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(expectedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parseCredential(raw: string | null | undefined): { sessionId: string; secret: string } {
  const parsed = credentialSchema.safeParse(raw ?? "");
  if (!parsed.success) {
    throw new ApiError(401, "UNAUTHORIZED", "Missing or invalid session credential.");
  }
  const [sessionId, secret] = parsed.data.split(".") as [string, string];
  return { sessionId, secret };
}

/** Verify the Firebase ID token in the Authorization header; returns the uid. */
export async function verifyFirebaseUser(req: Request): Promise<string> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) throw new ApiError(401, "UNAUTHORIZED", "Missing Firebase identity token.");
  try {
    const decoded = await adminAuth().verifyIdToken(match[1]!);
    if (decoded.firebase?.sign_in_provider !== "anonymous") {
      throw new ApiError(401, "UNAUTHORIZED", "Only guest identities can use Blink.");
    }
    return decoded.uid;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(401, "UNAUTHORIZED", "Your guest identity could not be verified.");
  }
}

/**
 * Load and validate a session from a credential. Expired sessions are treated
 * as gone. The optional uid check binds the credential to the Firebase identity
 * that created it.
 */
export async function authenticateCredential(
  credential: string | null | undefined,
  expectedUid?: string,
): Promise<AuthedGuest> {
  const { sessionId, secret } = parseCredential(credential);
  const snap = await adminDb().collection(COLLECTIONS.sessions).doc(sessionId).get();
  if (!snap.exists) {
    throw new ApiError(410, "SESSION_EXPIRED", "Your temporary session has expired.");
  }
  const session = snap.data() as GuestSessionDoc;
  if (!secretMatches(secret, session.sessionSecretHash)) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid session credential.");
  }
  if (expectedUid && session.firebaseUid !== expectedUid) {
    throw new ApiError(401, "UNAUTHORIZED", "This session belongs to a different guest identity.");
  }
  if (session.purgeAt.toMillis() <= Date.now()) {
    throw new ApiError(410, "SESSION_EXPIRED", "Your temporary session has expired.");
  }
  return { sessionId, session };
}

/** Full check for privileged routes: same origin + Firebase identity + session credential. */
export async function requireGuest(req: Request): Promise<AuthedGuest> {
  assertSameOrigin(req);
  const uid = await verifyFirebaseUser(req);
  return authenticateCredential(req.headers.get(SESSION_HEADER), uid);
}
