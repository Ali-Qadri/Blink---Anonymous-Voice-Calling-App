import { Clock, Lock, Mic, UserRoundX } from "lucide-react";
import { Button } from "./ui";

const FACTS = [
  { icon: UserRoundX, text: "No email, phone number or password" },
  { icon: Clock, text: "Your ID lasts only while this tab is open" },
  { icon: Mic, text: "Voice only. Calls are never recorded" },
  { icon: Lock, text: "Each tab is a separate identity" },
];

export function Welcome({ onStart, starting, error }: { onStart: () => void; starting: boolean; error: string | null }) {
  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-fg sm:text-[32px]">
          Talk without leaving a trace.
        </h1>
        <p className="text-base text-muted">Temporary identities. Instant conversations.</p>
      </div>

      <div className="flex flex-col gap-3">
        <Button onClick={onStart} loading={starting} className="h-11 w-full text-[15px]">
          {starting ? "Creating your ID" : "Start as Guest"}
        </Button>
        <p className="text-center text-xs text-muted">No email. No account. Just talk.</p>
        {error && (
          <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-fg">
            {error}
          </p>
        )}
      </div>

      <ul className="grid gap-2.5 border-t border-line pt-6">
        {FACTS.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-center gap-3 text-sm text-muted">
            <Icon className="size-4 shrink-0 text-muted/80" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}
