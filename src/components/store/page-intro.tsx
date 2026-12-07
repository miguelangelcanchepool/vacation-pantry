type PageIntroProps = {
  eyebrow: string;
  title: string;
  intro?: string;
  children?: React.ReactNode;
};

/** Encabezado de página de la tienda, con la tipografía de la marca. */
export function PageIntro({ eyebrow, title, intro, children }: PageIntroProps) {
  return (
    <div className="border-b border-ocean-900/10 bg-shell-100">
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-600">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl font-display text-3xl leading-tight font-medium tracking-tight text-balance sm:text-5xl">
          {title}
        </h1>
        {intro && (
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-pretty text-ocean-900/70 sm:text-lg">
            {intro}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
