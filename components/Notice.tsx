import { AlertCircle, Info, X } from "lucide-react";
import type { Notice as NoticeT } from "@/hooks/useCallController";

export function Notice({ notice, onDismiss }: { notice: NoticeT; onDismiss: () => void }) {
  const isError = notice.tone === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-md border px-3 py-2.5 text-sm ${
        isError ? "border-danger/40 bg-danger/10 text-fg" : "border-line bg-surface-2 text-fg"
      }`}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      ) : (
        <Info className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
      )}
      <p className="flex-1 leading-snug">{notice.text}</p>
      <button
        type="button"
        onClick={onDismiss}
        className="-mr-1 rounded p-0.5 text-muted transition-colors hover:text-fg"
        aria-label="Dismiss"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
