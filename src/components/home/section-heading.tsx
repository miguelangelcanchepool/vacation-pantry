type SectionHeadingProps = {
  id?: string;
  eyebrow: string;
  title: string;
  intro?: string;
  tone?: "dark" | "light";
  align?: "left" | "center";
};

export function SectionHeading({
  id,
  eyebrow,
  title,
  intro,
  tone = "dark",
  align = "left",
}: SectionHeadingProps) {
  const isDark = tone === "dark";
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      <p
        className={`text-xs font-semibold uppercase tracking-[0.18em] ${
          isDark ? "text-lagoon-600" : "text-lagoon-300"
        }`}
      >
        {eyebrow}
      </p>
      <h2
        id={id}
        className={`mt-3 font-display text-3xl leading-tight font-medium tracking-tight text-balance sm:text-4xl ${
          isDark ? "text-ocean-950" : "text-shell-50"
        }`}
      >
        {title}
      </h2>
      {intro && (
        <p
          className={`mt-4 text-base leading-relaxed text-pretty sm:text-lg ${
            isDark ? "text-ocean-900/70" : "text-shell-50/80"
          }`}
        >
          {intro}
        </p>
      )}
    </div>
  );
}
