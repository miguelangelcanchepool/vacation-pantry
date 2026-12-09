"use client";

import { Link, usePathname } from "@/i18n/navigation";

type StoreNavProps = {
  links: { href: string; label: string }[];
  label: string;
  className?: string;
};

/** Navegación de la tienda, con la sección activa resaltada. */
export function StoreNav(props: StoreNavProps) {
  return <StoreNavLinks {...props} pathname={usePathname()} />;
}

/**
 * Mismos enlaces sin depender de la URL: sirve de respaldo mientras la ruta
 * se resuelve en páginas dinámicas (p. ej. /pedido/…).
 */
export function StoreNavLinks({ links, label, className = "", pathname = "" }: StoreNavProps & { pathname?: string }) {
  return (
    <nav aria-label={label} className={`gap-1 ${className}`}>
      {links.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              active ? "bg-lagoon-100 text-ocean-950" : "text-ocean-900/75 hover:text-ocean-950"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
