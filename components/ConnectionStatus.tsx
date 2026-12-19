import type { NetworkState } from "@/hooks/useGuestSession";
import { StatusDot } from "./ui";

const LABELS: Record<NetworkState, { text: string; tone: "online" | "warn" | "offline" }> = {
  online: { text: "Online", tone: "online" },
  reconnecting: { text: "Reconnecting", tone: "warn" },
  offline: { text: "Offline", tone: "offline" },
};

export function ConnectionStatus({ state, label }: { state: NetworkState; label?: string }) {
  const { text, tone } = LABELS[state];
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-muted" role="status" aria-live="polite">
      <StatusDot tone={tone} />
      {label ?? text}
    </span>
  );
}
