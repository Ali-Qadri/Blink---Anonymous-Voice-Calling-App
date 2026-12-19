"use client";

/** Five-bar level meter driven by a 0..1 volume value. */
export function AudioActivity({ level, muted = false, label }: { level: number; muted?: boolean; label: string }) {
  const weights = [0.55, 0.8, 1, 0.8, 0.55];
  const v = muted ? 0 : Math.min(1, level * 3.2);
  return (
    <div className="flex h-8 items-center gap-[3px]" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      {weights.map((w, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-full transition-[height] duration-100 ${v > 0.04 ? "bg-accent" : "bg-line-strong"}`}
          style={{ height: `${Math.max(4, Math.round(32 * w * Math.max(0.12, v)))}px` }}
        />
      ))}
    </div>
  );
}
