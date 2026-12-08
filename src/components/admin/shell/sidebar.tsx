"use client";

import { useTranslations } from "next-intl";
import { LogoMark } from "@/components/brand/logo";
import { useAdminCan, useAdminRuntime } from "@/components/admin/runtime";
import { Icon } from "@/components/admin/ui/icon";
import { Link, usePathname } from "@/i18n/navigation";
import { ADMIN_HOME, navGroups } from "./nav-config";

/**
 * Navegación lateral. Muestra solo las secciones permitidas: rol simulado en
 * demo, permisos reales de la cuenta en modo Supabase.
 */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("Admin");
  const pathname = usePathname();
  const allows = useAdminCan();
  const isDemo = useAdminRuntime().mode === "demo";

  const isActive = (href: string) =>
    href === ADMIN_HOME ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex h-full flex-col bg-ocean-950 text-shell-50">
      <Link
        href={ADMIN_HOME}
        onClick={onNavigate}
        className="flex items-center gap-3 px-5 pb-5 pt-5"
      >
        <LogoMark className="size-9" />
        <span className="leading-tight">
          <span className="block font-display text-lg font-medium tracking-tight">
            Vacation <span className="italic text-lagoon-300">Pantry</span>
          </span>
          <span className="block text-[11px] font-medium uppercase tracking-[0.14em] text-shell-50/55">
            {t("shell.portal")}
          </span>
        </span>
      </Link>

      <nav
        aria-label={t("shell.nav")}
        className="flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:rgb(255_255_255/0.18)_transparent] [scrollbar-width:thin]"
      >
        {navGroups.map((group) => {
          const items = group.items.filter((item) => allows(item.permission));
          if (items.length === 0) return null;
          return (
            <div key={group.key} className="mt-4 first:mt-0">
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-shell-50/45">
                {t(`nav.groups.${group.key}`)}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                          active
                            ? "bg-white/10 text-white"
                            : "text-shell-50/70 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        <Icon
                          name={item.icon}
                          className={`size-[18px] ${active ? "text-lagoon-300" : "text-shell-50/50"}`}
                        />
                        {t(`nav.${item.key}`)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="space-y-0.5 border-t border-white/10 px-3 py-3">
        {isDemo && (
          <Link
            href="/admin/design-system"
            onClick={onNavigate}
            className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-shell-50/60 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Icon name="layers" className="size-[18px] text-shell-50/45" />
            {t("shell.componentGuide")}
          </Link>
        )}
        <Link
          href="/"
          className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-shell-50/60 transition-colors hover:bg-white/5 hover:text-white"
        >
          <Icon name="external" className="size-[18px] text-shell-50/45" />
          {t("shell.viewStore")}
        </Link>
      </div>
    </div>
  );
}
