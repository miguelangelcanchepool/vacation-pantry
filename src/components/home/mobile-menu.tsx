"use client";

import { useState, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";

type MobileMenuProps = {
  menuLabel: string;
  links: { href: string; label: string }[];
  cta: { href: string; label: string };
  /** Contenido extra al final del menú (selector de idioma). */
  children?: ReactNode;
};

/** Menú desplegable para pantallas pequeñas. Se cierra al elegir una sección. */
export function MobileMenu({ menuLabel, links, cta, children }: MobileMenuProps) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={menuLabel}
        onClick={() => setOpen((v) => !v)}
        className="grid size-10 place-items-center rounded-full border border-ocean-900/15 bg-white/60 text-ocean-950"
      >
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          {open ? (
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          ) : (
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          )}
        </svg>
      </button>

      {open && (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-full border-b border-ocean-900/10 bg-shell-50 px-5 pb-6 pt-2 shadow-lg shadow-ocean-950/5"
        >
          <ul className="divide-y divide-ocean-900/10">
            {links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  onClick={close}
                  className="block py-3.5 text-base font-medium text-ocean-950"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <Link
            href={cta.href}
            onClick={close}
            className="mt-4 block rounded-full bg-ocean-900 px-5 py-3 text-center text-sm font-semibold text-shell-50"
          >
            {cta.label}
          </Link>
          {children && <div className="mt-5 flex justify-center">{children}</div>}
        </div>
      )}
    </div>
  );
}
