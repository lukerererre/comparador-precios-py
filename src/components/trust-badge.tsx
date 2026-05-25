import { ShieldCheck, ShieldQuestion, ShieldAlert } from "lucide-react";

import { trustLabel } from "@/lib/format";
import type { TrustLevel } from "@/lib/types";

type TrustBadgeProps = {
  level: TrustLevel;
};

export function TrustBadge({ level }: TrustBadgeProps) {
  const styles: Record<TrustLevel, string> = {
    alta: "border-emerald-200 bg-emerald-50 text-emerald-700",
    media: "border-amber-200 bg-amber-50 text-amber-700",
    sin_verificar: "border-stone-200 bg-stone-100 text-stone-600",
  };
  const Icon =
    level === "alta" ? ShieldCheck : level === "media" ? ShieldQuestion : ShieldAlert;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${styles[level]}`}
    >
      <Icon size={13} aria-hidden="true" />
      {trustLabel(level)}
    </span>
  );
}
