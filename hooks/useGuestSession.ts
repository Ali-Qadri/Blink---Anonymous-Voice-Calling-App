"use client";

import { onAuthStateChanged, signInAnonymously, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, beaconLeave, BlinkError, isSessionGone } from "@/lib/client/api";
import {
  clearSession,
  guardSession,
  isSessionClaimedElsewhere,
  loadSession,
  saveSession,
  type StoredSession,
} from "@/lib/client/session-store";
import { HEARTBEAT_INTERVAL_MS } from "@/lib/config";
import { clientAuth, clientDb, isFirebaseConfigured } from "@/lib/firebase/client";
import type { CreateGuestResponse, GuestSignal, GuestStatusResponse, SignalCall } from "@/lib/types";

export type SessionPhase = "booting" | "welcome" | "starting" | "ready" | "expired";
export type NetworkState = "online" | "reconnecting" | "offline";

/** Resolves once Firebase has restored (or not) this tab's persisted user. */
function authReady(): Promise<void> {
  const auth = clientAuth();
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, () => {
      unsub();
      resolve();
    });
  });
}

export function useGuestSession() {
  const [phase, setPhase] = useState<SessionPhase>("booting");
  const [session, setSession] = useState<StoredSession | null>(null);
  const [call, setCall] = useState<SignalCall | null>(null);
  const [network, setNetwork] = useState<NetworkState>("online");
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<StoredSession | null>(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const expire = useCallback(() => {
    clearSession();
    setSession(null);
    setCall(null);
    setPhase("expired");
    void signOut(clientAuth()).catch(() => undefined);
  }, []);

  // ---- Boot: restore this tab's session after a refresh ---------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isFirebaseConfigured()) {
        setError("Blink is not configured: Firebase environment variables are missing.");
        setPhase("welcome");
        return;
      }
      const stored = loadSession();
      if (!stored) {
        setPhase("welcome");
        return;
      }
      if (await isSessionClaimedElsewhere(stored.sessionId)) {
        // Duplicated tab: the identity belongs to the original tab.
        clearSession();
        await signOut(clientAuth()).catch(() => undefined);
        if (!cancelled) setPhase("welcome");
        return;
      }
      await authReady();
      if (cancelled) return;
      if (!clientAuth().currentUser) {
        expire();
        return;
      }
      try {
        const status = await api<GuestStatusResponse>("/api/guest/heartbeat", { session: stored });
        if (cancelled) return;
        setSession(stored);
        setCall(status.call);
        setPhase("ready");
      } catch (err) {
        if (cancelled) return;
        if (isSessionGone(err)) {
          expire();
        } else {
          // Probably offline: keep the identity and let heartbeats recover.
          setSession(stored);
          setNetwork("offline");
          setPhase("ready");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [expire]);

  // ---- Start as guest ------------------------------------------------------
  const start = useCallback(async () => {
    setError(null);
    setPhase("starting");
    try {
      const auth = clientAuth();
      if (!auth.currentUser) await signInAnonymously(auth);
      const created = await api<CreateGuestResponse>("/api/guest/create");
      const stored: StoredSession = {
        sessionId: created.sessionId,
        secret: created.sessionSecret,
        publicId: created.publicId,
      };
      saveSession(stored);
      setSession(stored);
      setCall(null);
      setNetwork("online");
      setPhase("ready");
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      let message = err instanceof BlinkError ? err.message : "We couldn't start a guest session. Please try again.";
      if (
        code === "auth/operation-not-allowed" ||
        code === "auth/admin-restricted-operation" ||
        code === "auth/configuration-not-found"
      ) {
        message = "Guest sign-in is disabled for this Blink project (enable Anonymous auth in Firebase).";
      } else if (code === "auth/network-request-failed") {
        message = "You appear to be offline. Check your connection and try again.";
      }
      setError(message);
      setPhase("welcome");
    }
  }, []);

  // ---- End session ---------------------------------------------------------
  const endSession = useCallback(async () => {
    const s = sessionRef.current;
    if (s) {
      await api("/api/guest/leave", { session: s, body: { mode: "end" } }).catch(() => undefined);
    }
    clearSession();
    setSession(null);
    setCall(null);
    setPhase("welcome");
    await signOut(clientAuth()).catch(() => undefined);
  }, []);

  const startOver = useCallback(() => {
    setError(null);
    setPhase("welcome");
  }, []);

  // ---- Heartbeat + lifecycle while ready -----------------------------------
  useEffect(() => {
    if (phase !== "ready" || !session) return;
    let stopped = false;

    const beat = async () => {
      try {
        await api<GuestStatusResponse>("/api/guest/heartbeat", { session });
        if (!stopped) setNetwork("online");
      } catch (err) {
        if (stopped) return;
        if (isSessionGone(err)) expire();
        else if (err instanceof BlinkError && err.code === "NETWORK") setNetwork("offline");
      }
    };

    const interval = setInterval(beat, HEARTBEAT_INTERVAL_MS);
    // Switching tabs does not mark the guest offline; coming back just refreshes promptly.
    const onVisible = () => {
      if (document.visibilityState === "visible") void beat();
    };
    const onOnline = () => {
      setNetwork("reconnecting");
      void beat();
    };
    const onOffline = () => setNetwork("offline");
    // pagehide fires on close, navigation and refresh. The server only marks the
    // session "leaving" with a short grace period; a refresh reclaims it.
    const onPageHide = () => beaconLeave(session);
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void beat(); // restored from back/forward cache
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    const releaseGuard = guardSession(session.sessionId);

    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      releaseGuard();
    };
  }, [phase, session, expire]);

  // ---- Realtime signal (incoming calls, call state) ------------------------
  useEffect(() => {
    if (phase !== "ready" || !session) return;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let seen = false;

    // Fallback if the realtime listener is unavailable (e.g. rules not deployed).
    const startPolling = () => {
      if (pollTimer) return;
      const poll = async () => {
        try {
          const status = await api<GuestStatusResponse>("/api/guest/status", { method: "GET", session });
          setCall(status.call);
        } catch (err) {
          if (isSessionGone(err)) expire();
        }
      };
      void poll();
      pollTimer = setInterval(poll, 2_500);
    };

    const unsub = onSnapshot(
      doc(clientDb(), "guest_signals", session.sessionId),
      (snap) => {
        if (!snap.exists()) {
          if (seen) expire();
          return;
        }
        seen = true;
        setCall((snap.data() as GuestSignal).call ?? null);
      },
      (err) => {
        console.warn("[blink] realtime listener unavailable, polling instead", err.code);
        startPolling();
      },
    );
    return () => {
      unsub();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [phase, session, expire]);

  return { phase, session, call, network, error, start, endSession, startOver, setError };
}
