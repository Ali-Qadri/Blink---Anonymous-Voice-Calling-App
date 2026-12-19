import "server-only";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/api/errors";

let app: App | null = null;

function readPrivateKey(): string | undefined {
  const raw = process.env.FIREBASE_PRIVATE_KEY;
  if (!raw) return undefined;
  // Vercel and .env files usually store the key with literal "\n" sequences.
  return raw.replace(/^"|"$/g, "").replace(/\\n/g, "\n");
}

function getAdminApp(): App {
  if (app) return app;
  if (getApps().length) {
    app = getApp();
    return app;
  }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = readPrivateKey();
  if (!projectId || !clientEmail || !privateKey) {
    throw new ApiError(
      503,
      "CONFIG_MISSING",
      "Blink's server is not configured yet (Firebase Admin credentials are missing).",
    );
  }
  app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
  return app;
}

let db: Firestore | null = null;

export function adminDb(): Firestore {
  if (db) return db;
  db = getFirestore(getAdminApp());
  db.settings({ ignoreUndefinedProperties: true });
  return db;
}

export function adminAuth(): Auth {
  return getAuth(getAdminApp());
}

export const COLLECTIONS = {
  sessions: "guest_sessions",
  signals: "guest_signals",
  publicIds: "public_ids",
  requests: "call_requests",
  calls: "active_calls",
  rateLimits: "rate_limits",
} as const;
