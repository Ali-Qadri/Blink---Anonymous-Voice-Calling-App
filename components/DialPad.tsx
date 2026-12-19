"use client";

import { Phone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "./ui";

export function DialPad({ onCall, dialing, disabled }: { onCall: (id: string) => void; dialing: boolean; disabled?: boolean }) {
  const [value, setValue] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onCall(value);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor="dial" className="text-xs font-medium text-muted">
        Call someone
      </label>
      <div className="flex gap-2">
        <input
          id="dial"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]*"
          placeholder="Six-digit ID"
          aria-describedby="dial-hint"
          className="h-11 min-w-0 flex-1 rounded-md border border-line bg-bg px-3 font-mono text-lg tracking-[0.2em] text-fg tabular-nums outline-none transition-colors placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-muted/70 focus:border-accent/70"
        />
        <Button
          type="submit"
          loading={dialing}
          disabled={disabled || value.length !== 6}
          icon={<Phone className="size-4" aria-hidden />}
          className="h-11 px-5"
        >
          Call
        </Button>
      </div>
      <p id="dial-hint" className="text-xs text-muted">
        {value.length > 0 && value.length < 6 ? `${6 - value.length} more digit${value.length === 5 ? "" : "s"}` : "\u00a0"}
      </p>
    </form>
  );
}
