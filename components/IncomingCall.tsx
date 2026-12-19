"use client";

import { Phone, PhoneIncoming, PhoneOff } from "lucide-react";
import type { SignalCall } from "@/lib/types";
import { Button } from "./ui";

export function IncomingCall({
  call,
  onAccept,
  onDecline,
  busy,
}: {
  call: SignalCall;
  onAccept: () => void;
  onDecline: () => void;
  busy: "accepting" | "declining" | null;
}) {
  return (
    <div className="incoming flex flex-col gap-4 rounded-md border border-accent/40 bg-accent/[0.06] p-4" role="alertdialog" aria-label={`Incoming call from ${call.peerPublicId}`}>
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-full bg-accent/15 text-accent">
          <PhoneIncoming className="size-4" aria-hidden />
        </span>
        <div className="flex flex-col">
          <span className="text-xs font-medium text-accent">Incoming call</span>
          <span className="font-mono text-2xl font-medium tracking-[0.12em] text-fg tabular-nums">{call.peerPublicId}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          onClick={onDecline}
          loading={busy === "declining"}
          disabled={busy === "accepting"}
          icon={<PhoneOff className="size-4 text-danger" aria-hidden />}
        >
          Decline
        </Button>
        <Button onClick={onAccept} loading={busy === "accepting"} disabled={busy === "declining"} icon={<Phone className="size-4" aria-hidden />}>
          Accept
        </Button>
      </div>
    </div>
  );
}
