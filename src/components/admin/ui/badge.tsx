import type { ReactNode } from "react";
import type { Tone } from "@/lib/admin/statuses";

const tones: Record<Tone, string> = {
  neutral: "bg-ocean-900/[0.06] text-ocean-900/75",
  info: "bg-ocean-700/10 text-ocean-800",
  accent: "bg-lagoon-100 text-lagoon-600",
  warning: "bg-mango-100 text-mango-700",
  success: "bg-palm-100 text-palm-700",
  danger: "bg-coral-100 text-coral-600",
};

const dots: Record<Tone, string> = {
  neutral: "bg-ocean-900/40",
  info: "bg-ocean-700",
  accent: "bg-lagoon-500",
  warning: "bg-mango-400",
  success: "bg-palm-700",
  danger: "bg-coral-600",
};

/** Etiqueta de estado. El punto de color acompaña al texto; nunca es la única señal. */
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${tones[tone]}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dots[tone]}`} />
      {children}
    </span>
  );
}
