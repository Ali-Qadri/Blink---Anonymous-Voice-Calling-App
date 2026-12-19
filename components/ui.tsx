import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-[#06140C] hover:bg-accent-hover disabled:bg-accent/40",
  secondary: "border border-line bg-surface text-fg hover:border-line-strong hover:bg-surface-2",
  danger: "bg-danger text-white hover:bg-danger-hover disabled:bg-danger/40",
  ghost: "text-muted hover:text-fg hover:bg-surface-2",
};

export function Button({
  variant = "primary",
  loading = false,
  icon,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export function StatusDot({ tone }: { tone: "online" | "warn" | "offline" }) {
  const color = tone === "online" ? "bg-accent" : tone === "warn" ? "bg-amber-400" : "bg-muted";
  return <span className={`inline-block size-2 shrink-0 rounded-full ${color}`} aria-hidden />;
}
