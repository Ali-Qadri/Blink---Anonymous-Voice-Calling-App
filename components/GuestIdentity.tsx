"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import type { NetworkState } from "@/hooks/useGuestSession";
import { ConnectionStatus } from "./ConnectionStatus";

export function GuestIdentity({ publicId, network }: { publicId: string; network: NetworkState }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(publicId);
      setCopied(true);
    } catch {
      // Clipboard can be unavailable on insecure origins; the ID is still selectable.
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">Your temporary ID</span>
        <ConnectionStatus
          state={network}
          label={network === "online" ? "Online" : network === "reconnecting" ? "Reconnecting" : "Offline"}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <output
          className="select-all font-mono text-[40px] font-medium leading-none tracking-[0.12em] text-fg tabular-nums"
          aria-label={`Your temporary ID is ${publicId.split("").join(" ")}`}
        >
          {publicId}
        </output>
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-line px-3 text-sm font-medium text-fg transition-colors hover:border-line-strong hover:bg-surface-2"
        >
          {copied ? <Check className="size-4 text-accent" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-xs text-muted">Share this ID with someone so they can call you. It expires when you close this tab.</p>
    </div>
  );
}
