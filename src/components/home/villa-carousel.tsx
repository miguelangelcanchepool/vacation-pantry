"use client";

import Image from "next/image";
import { useRef } from "react";

export type VillaCard = {
  id: string;
  name: string;
  location: string;
  image: string;
  imageAlt: string;
  url?: string;
  badge?: string;
};

type VillaCarouselProps = {
  villas: VillaCard[];
  visitLabel: string;
  previousLabel: string;
  nextLabel: string;
};

/** Carrusel de villas aliadas: se desliza en móvil; flechas en escritorio. */
export function VillaCarousel({ villas, visitLabel, previousLabel, nextLabel }: VillaCarouselProps) {
  const listRef = useRef<HTMLUListElement>(null);

  function scroll(direction: 1 | -1) {
    const list = listRef.current;
    if (!list) return;
    list.scrollBy({ left: direction * list.clientWidth * 0.9, behavior: "smooth" });
  }

  const arrow =
    "grid size-11 place-items-center rounded-full border border-ocean-900/15 bg-white text-ocean-950 transition-colors hover:bg-shell-200";

  return (
    <div>
      <ul
        ref={listRef}
        className="no-scrollbar -mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-5 px-5 pb-2 sm:mx-0 sm:gap-6 sm:scroll-px-0 sm:px-0"
      >
        {villas.map((villa) => (
          <li key={villa.id} className="w-[82%] shrink-0 snap-start sm:w-[46%] lg:w-[31.5%]">
            <article className="group relative aspect-[4/5] overflow-hidden rounded-3xl bg-ocean-900">
              <Image
                src={villa.image}
                alt={villa.imageAlt}
                fill
                sizes="(min-width: 1024px) 400px, (min-width: 640px) 46vw, 82vw"
                className="object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-ocean-950/85 via-ocean-950/15 to-transparent"
              />
              {villa.badge && (
                <span className="absolute left-4 top-4 rounded-full bg-shell-50/90 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ocean-900 backdrop-blur">
                  {villa.badge}
                </span>
              )}
              <div className="absolute inset-x-0 bottom-0 p-6 text-shell-50">
                <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.16em] text-lagoon-300">
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="size-3.5 shrink-0">
                    <path
                      d="M10 18s-5.5-5.2-5.5-9.5a5.5 5.5 0 0111 0C15.5 12.8 10 18 10 18z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                    <circle cx="10" cy="8.5" r="2" fill="currentColor" />
                  </svg>
                  {villa.location}
                </p>
                <h3 className="mt-2 font-display text-2xl font-medium tracking-tight">{villa.name}</h3>
                {villa.url && (
                  <a
                    href={villa.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center gap-2 rounded-full border border-shell-50/40 px-4 py-2 text-sm font-semibold transition-colors hover:bg-shell-50 hover:text-ocean-950"
                  >
                    {visitLabel}
                    <span aria-hidden="true">→</span>
                  </a>
                )}
              </div>
            </article>
          </li>
        ))}
      </ul>

      {villas.length > 1 && (
        <div className="mt-6 hidden justify-end gap-2 sm:flex">
          <button type="button" onClick={() => scroll(-1)} aria-label={previousLabel} className={arrow}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
              <path d="M12.5 4.5L7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" onClick={() => scroll(1)} aria-label={nextLabel} className={arrow}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
              <path d="M7.5 4.5L13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
