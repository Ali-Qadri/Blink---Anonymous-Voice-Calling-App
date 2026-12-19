"use client";

import { clientAuth } from "@/lib/firebase/client";
import type { ApiErrorBody, ErrorCode } from "@/lib/types";
import { credentialOf, type StoredSession } from "./session-store";

export class BlinkError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly status = 0,
  ) {
    super(message);
    this.name = "BlinkError";
  }
}

export const NETWORK_MESSAGE = "You appear to be offline. Check your connection and try again.";

interface ApiOptions {
  method?: "GET" | "POST";
  body?: unknown;
  session?: StoredSession | null;
}

/** Call a Blink API route with the tab's Firebase ID token and session credential. */
export async function api<T>(path: string, { method = "POST", body, session }: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const user = clientAuth().currentUser;
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  if (session) headers["x-blink-session"] = credentialOf(session);
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new BlinkError("NETWORK", NETWORK_MESSAGE);
  }
  const data = (await res.json().catch(() => null)) as T | ApiErrorBody | null;
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new BlinkError(err?.code ?? "INTERNAL", err?.message ?? "Something went wrong. Please try again.", res.status);
  }
  return data as T;
}

/** Best-effort notification that the tab is going away. Works during unload. */
export function beaconLeave(session: StoredSession): void {
  const payload = JSON.stringify({ credential: credentialOf(session), mode: "pagehide" });
  // text/plain keeps the beacon a "simple" request in every browser.
  const blob = new Blob([payload], { type: "text/plain;charset=UTF-8" });
  if (!navigator.sendBeacon?.("/api/guest/leave", blob)) {
    void fetch("/api/guest/leave", { method: "POST", body: payload, keepalive: true }).catch(() => undefined);
  }
}

export function isSessionGone(err: unknown): boolean {
  return err instanceof BlinkError && (err.code === "SESSION_EXPIRED" || err.code === "UNAUTHORIZED");
}
