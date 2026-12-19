"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserSessionPersistence,
  getAuth,
  initializeAuth,
  type Auth,
} from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export function isFirebaseConfigured(): boolean {
  return Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
}

function app(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(config);
}

let auth: Auth | null = null;

/**
 * Auth state is persisted in sessionStorage, so every browser tab gets its own
 * anonymous identity, and a refresh of the same tab keeps it.
 */
export function clientAuth(): Auth {
  if (auth) return auth;
  try {
    auth = initializeAuth(app(), { persistence: browserSessionPersistence });
  } catch {
    // Already initialised (e.g. React Fast Refresh in development).
    auth = getAuth(app());
  }
  return auth;
}

export function clientDb(): Firestore {
  return getFirestore(app());
}
