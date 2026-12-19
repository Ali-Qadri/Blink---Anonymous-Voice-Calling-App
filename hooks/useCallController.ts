"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, BlinkError } from "@/lib/client/api";
import { terminalMessage } from "@/lib/client/messages";
import { ensureMicrophone } from "@/lib/client/microphone";
import type { StoredSession } from "@/lib/client/session-store";
import type { CallEndReason, CallTokenResponse, SignalCall } from "@/lib/types";

export type CallView =
  | { kind: "idle" }
  | { kind: "outgoing"; call: SignalCall }
  | { kind: "incoming"; call: SignalCall }
  | { kind: "active"; call: SignalCall };

export interface Notice {
  tone: "info" | "error";
  text: string;
}

const TERMINAL = new Set(["rejected", "cancelled", "ended", "expired"]);

function errorText(err: unknown): string {
  return err instanceof BlinkError ? err.message : "Something went wrong. Please try again.";
}

export function useCallController(session: StoredSession | null, call: SignalCall | null) {
  const [busy, setBusy] = useState<null | "dialing" | "accepting" | "declining" | "cancelling" | "ending">(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [token, setToken] = useState<(CallTokenResponse & { callId: string }) | null>(null);
  const [timedOut, setTimedOut] = useState<string | null>(null);
  // Call we've locally hung up on; hidden until the server confirms the end.
  const [leftCall, setLeftCall] = useState<string | null>(null);
  const prevCall = useRef<SignalCall | null>(null);
  const announced = useRef<Set<string>>(new Set());

  const announce = useCallback((key: string, n: Notice | null) => {
    if (!n || announced.current.has(key)) return;
    announced.current.add(key);
    setNotice(n);
  }, []);

  // Announce transitions we observed live (not stale state restored after a refresh).
  useEffect(() => {
    const prev = prevCall.current;
    prevCall.current = call;
    if (call && prev && prev.requestId === call.requestId && !TERMINAL.has(prev.status) && TERMINAL.has(call.status)) {
      announce(call.requestId, terminalMessage(call));
    }
  }, [call, announce]);

  // Ring timeout: both sides report it; the server verifies the expiry time.
  useEffect(() => {
    if (!session || !call || call.status !== "ringing") return;
    const delay = Math.max(0, call.expiresAtMs - Date.now()) + 500;
    const t = setTimeout(() => {
      setTimedOut(call.requestId);
      announce(call.requestId, terminalMessage({ ...call, status: "expired" }));
      void api("/api/call/cancel", { session, body: { requestId: call.requestId, reason: "timeout" } }).catch(() => undefined);
    }, delay);
    return () => clearTimeout(t);
  }, [session, call, announce]);

  // Derive what to show from the server-published call state.
  let view: CallView = { kind: "idle" };
  if (call && call.status === "ringing" && timedOut !== call.requestId) {
    view = call.role === "caller" ? { kind: "outgoing", call } : { kind: "incoming", call };
  } else if (call && call.status === "accepted" && call.activeCallId && call.activeCallId !== leftCall) {
    view = { kind: "active", call };
  }

  const activeCallId = view.kind === "active" ? view.call.activeCallId : null;

  // Fetch a room token once the call is accepted.
  useEffect(() => {
    if (!session || !activeCallId) return;
    if (token?.callId === activeCallId) return;
    let cancelled = false;
    api<CallTokenResponse>("/api/call/token", { session })
      .then((t) => {
        if (!cancelled) setToken({ ...t, callId: activeCallId });
      })
      .catch((err) => {
        if (cancelled) return;
        setNotice({ tone: "error", text: errorText(err) });
        void api("/api/call/end", { session, body: { reason: "livekit_failed" } }).catch(() => undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [session, activeCallId, token?.callId]);

  const roomToken = token && token.callId === activeCallId ? token : null;

  const placeCall = useCallback(
    async (publicId: string) => {
      if (!session) return;
      setNotice(null);
      if (!/^[1-9]\d{5}$/.test(publicId)) {
        setNotice({ tone: "error", text: "Enter a valid six-digit ID." });
        return;
      }
      if (publicId === session.publicId) {
        setNotice({ tone: "error", text: "That's your own ID. Enter the ID of the person you want to call." });
        return;
      }
      setBusy("dialing");
      try {
        await ensureMicrophone();
        await api("/api/call/request", { session, body: { publicId } });
      } catch (err) {
        setNotice({ tone: "error", text: errorText(err) });
      } finally {
        setBusy(null);
      }
    },
    [session],
  );

  const accept = useCallback(async () => {
    if (!session || !call) return;
    setNotice(null);
    setBusy("accepting");
    try {
      await ensureMicrophone();
      await api("/api/call/respond", { session, body: { requestId: call.requestId, accept: true } });
    } catch (err) {
      announced.current.add(call.requestId);
      setNotice({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(null);
    }
  }, [session, call]);

  const decline = useCallback(async () => {
    if (!session || !call) return;
    setBusy("declining");
    announced.current.add(call.requestId);
    try {
      await api("/api/call/respond", { session, body: { requestId: call.requestId, accept: false } });
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(null);
    }
  }, [session, call]);

  const cancel = useCallback(async () => {
    if (!session || !call) return;
    setBusy("cancelling");
    announced.current.add(call.requestId);
    try {
      await api("/api/call/cancel", { session, body: { requestId: call.requestId, reason: "cancel" } });
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(null);
    }
  }, [session, call]);

  const hangup = useCallback(
    async (reason: CallEndReason = "hangup") => {
      if (!session) return;
      if (activeCallId) setLeftCall(activeCallId);
      setBusy("ending");
      try {
        await api("/api/call/end", { session, body: { reason } });
      } catch (err) {
        setNotice({ tone: "error", text: errorText(err) });
      } finally {
        setToken(null);
        setBusy(null);
      }
    },
    [session, activeCallId],
  );

  return {
    view,
    roomToken,
    busy,
    notice,
    setNotice,
    dismissNotice: () => setNotice(null),
    placeCall,
    accept,
    decline,
    cancel,
    hangup,
  };
}
