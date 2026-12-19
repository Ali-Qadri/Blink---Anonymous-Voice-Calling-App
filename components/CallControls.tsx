"use client";

import { Mic, MicOff, PhoneOff } from "lucide-react";
import { Button } from "./ui";

export function CallControls({
  micEnabled,
  onToggleMic,
  onEnd,
  ending,
  micDisabled,
}: {
  micEnabled: boolean;
  onToggleMic: () => void;
  onEnd: () => void;
  ending: boolean;
  micDisabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        variant="secondary"
        onClick={onToggleMic}
        disabled={micDisabled}
        aria-pressed={!micEnabled}
        icon={micEnabled ? <Mic className="size-4" aria-hidden /> : <MicOff className="size-4 text-danger" aria-hidden />}
      >
        {micEnabled ? "Mute" : "Unmute"}
      </Button>
      <Button variant="danger" onClick={onEnd} loading={ending} icon={<PhoneOff className="size-4" aria-hidden />}>
        End call
      </Button>
    </div>
  );
}
