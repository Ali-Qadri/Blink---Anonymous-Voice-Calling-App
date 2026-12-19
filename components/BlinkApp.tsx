"use client";

import { Loader2, LogOut, RotateCcw } from "lucide-react";
import { useCallController } from "@/hooks/useCallController";
import { useGuestSession } from "@/hooks/useGuestSession";
import { useRingtone } from "@/hooks/useRingtone";
import { ActiveCall } from "./ActiveCall";
import { DialPad } from "./DialPad";
import { GuestIdentity } from "./GuestIdentity";
import { IncomingCall } from "./IncomingCall";
import { Notice } from "./Notice";
import { OutgoingCall } from "./OutgoingCall";
import { Button } from "./ui";
import { Welcome } from "./Welcome";

export function BlinkApp() {
  const guest = useGuestSession();
  const calls = useCallController(guest.phase === "ready" ? guest.session : null, guest.call);
  const { view } = calls;

  useRingtone(view.kind === "incoming" ? "incoming" : view.kind === "outgoing" ? "outgoing" : null);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-[440px] items-center justify-between px-5 pt-6 sm:pt-10">
        <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-fg">
          <span className="size-2 rounded-full bg-accent" aria-hidden />
          Blink
        </span>
        {guest.phase === "ready" && view.kind === "idle" && (
          <Button variant="ghost" className="h-8 px-2.5 text-xs" onClick={() => void guest.endSession()} icon={<LogOut className="size-3.5" aria-hidden />}>
            End session
          </Button>
        )}
      </header>

      <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-5 py-10">
        {guest.phase === "booting" && (
          <div className="flex items-center justify-center gap-2 text-sm text-muted" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Restoring your session
          </div>
        )}

        {(guest.phase === "welcome" || guest.phase === "starting") && (
          <Welcome onStart={() => void guest.start()} starting={guest.phase === "starting"} error={guest.error} />
        )}

        {guest.phase === "expired" && (
          <section className="flex flex-col gap-4">
            <h1 className="text-xl font-semibold text-fg">Your session expired</h1>
            <p className="text-sm text-muted">
              Temporary IDs are removed when a tab closes or stays disconnected. Start again to get a new ID.
            </p>
            <Button onClick={guest.startOver} icon={<RotateCcw className="size-4" aria-hidden />}>
              Start again
            </Button>
          </section>
        )}

        {guest.phase === "ready" && guest.session && (
          <section className="flex flex-col gap-4">
            <div className="rounded-lg border border-line bg-surface p-5">
              <GuestIdentity publicId={guest.session.publicId} network={guest.network} />
            </div>

            {calls.notice && <Notice notice={calls.notice} onDismiss={calls.dismissNotice} />}

            <div className="rounded-lg border border-line bg-surface p-5">
              {view.kind === "idle" && (
                <DialPad onCall={(id) => void calls.placeCall(id)} dialing={calls.busy === "dialing"} disabled={guest.network === "offline"} />
              )}
              {view.kind === "outgoing" && (
                <OutgoingCall call={view.call} onCancel={() => void calls.cancel()} cancelling={calls.busy === "cancelling"} />
              )}
              {view.kind === "incoming" && (
                <IncomingCall
                  call={view.call}
                  onAccept={() => void calls.accept()}
                  onDecline={() => void calls.decline()}
                  busy={calls.busy === "accepting" || calls.busy === "declining" ? calls.busy : null}
                />
              )}
              {view.kind === "active" && (
                <ActiveCall
                  key={view.call.activeCallId}
                  token={calls.roomToken}
                  peerPublicId={view.call.peerPublicId}
                  ending={calls.busy === "ending"}
                  onEnd={(reason) => void calls.hangup(reason)}
                  onNotice={calls.setNotice}
                />
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="mx-auto w-full max-w-[440px] px-5 pb-6 text-xs text-muted/70">
        Voice is encrypted in transit and never recorded. Nothing about you is kept after you leave.
      </footer>
    </div>
  );
}
