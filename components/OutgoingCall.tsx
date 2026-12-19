"use client";

import { PhoneOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { SignalCall } from "@/lib/types";
import { Button } from "./ui";

export function OutgoingCall({ call, onCancel, cancelling }: { call: SignalCall; onCancel: () => void; cancelling: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const remaining = Math.max(0, Math.ceil((call.expiresAtMs - now) / 1000));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Calling</span>
          <span className="font-mono text-2xl font-medium tracking-[0.12em] text-fg tabular-nums">{call.peerPublicId}</span>
        </div>
        <span className="flex items-center gap-2 text-xs text-muted" aria-live="polite">
          <span className="ring-dot" aria-hidden />
          Ringing · {remaining}s
        </span>
      </div>
      <Button variant="secondary" onClick={onCancel} loading={cancelling} icon={<PhoneOff className="size-4 text-danger" aria-hidden />}>
        Cancel call
      </Button>
    </div>
  );
}
