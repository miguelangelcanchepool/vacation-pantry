type LogoProps = {
  /** "dark" = texto oscuro sobre fondo claro; "light" = texto claro sobre fondo oscuro */
  tone?: "dark" | "light";
  className?: string;
};

/** Isotipo: sol sobre el horizonte del mar, en un sello redondeado. */
export function LogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={className}>
      <rect width="40" height="40" rx="12" fill="var(--color-ocean-900)" />
      <circle cx="20" cy="18" r="6.5" fill="var(--color-mango-400)" />
      <path
        d="M7 24.5c3.2 0 3.2-2 6.5-2s3.3 2 6.5 2 3.3-2 6.5-2 3.3 2 6.5 2"
        fill="none"
        stroke="var(--color-lagoon-300)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M10 30c2.5 0 2.5-1.6 5-1.6s2.5 1.6 5 1.6 2.5-1.6 5-1.6 2.5 1.6 5 1.6"
        fill="none"
        stroke="var(--color-lagoon-500)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({ tone = "dark", className = "" }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark />
      <span
        className={`font-display text-xl leading-none font-semibold tracking-tight ${
          tone === "dark" ? "text-ocean-950" : "text-shell-50"
        }`}
      >
        Vacation <span className="text-lagoon-600 italic font-normal">Pantry</span>
      </span>
    </span>
  );
}
