"use client";

import { SESSION_STORAGE_KEY } from "@/lib/config";

export interface StoredSession {
  sessionId: string;
  secret: string;
  publicId: string;
}

/**
 * sessionStorage is scoped to one tab, survives refreshes of that tab, and is
 * not shared with other tabs. localStorage is deliberately never used.
 */
export function loadSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof s.sessionId === "string" && typeof s.secret === "string" && typeof s.publicId === "string") {
      return s as StoredSession;
    }
  } catch {
    // corrupted entry: fall through
  }
  clearSession();
  return null;
}

export function saveSession(s: StoredSession): void {
  sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s));
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function credentialOf(s: StoredSession): string {
  return `${s.sessionId}.${s.secret}`;
}

const CHANNEL = "blink-tabs";

/**
 * Browsers copy sessionStorage when a tab is duplicated, which would give two
 * tabs the same identity. A freshly loaded tab asks the other tabs whether the
 * stored session is already live; if one answers, this tab starts fresh.
 */
export function isSessionClaimedElsewhere(sessionId: string, waitMs = 250): Promise<boolean> {
  if (typeof BroadcastChannel === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const nonce = crypto.randomUUID();
    const timer = setTimeout(() => {
      channel.close();
      resolve(false);
    }, waitMs);
    channel.onmessage = (e: MessageEvent) => {
      if (e.data?.type === "claimed" && e.data.nonce === nonce) {
        clearTimeout(timer);
        channel.close();
        resolve(true);
      }
    };
    channel.postMessage({ type: "probe", sessionId, nonce });
  });
}

/** Answer probes from duplicated tabs while this tab owns `sessionId`. */
export function guardSession(sessionId: string): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent) => {
    if (e.data?.type === "probe" && e.data.sessionId === sessionId) {
      channel.postMessage({ type: "claimed", nonce: e.data.nonce });
    }
  };
  return () => channel.close();
}
