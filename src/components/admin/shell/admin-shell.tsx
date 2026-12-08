"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useAdminRuntime } from "@/components/admin/runtime";
import { Drawer } from "@/components/admin/ui/drawer";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { DemoBanner, UnsavedChangesNotice } from "./demo-indicators";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

/**
 * Marco del portal: navegación lateral fija en escritorio (≥ lg), menú
 * deslizable en tablet y móvil y encabezado superior. Los avisos de
 * demostración (banda y cambios temporales) solo aparecen en modo demo.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations("Admin.shell");
  const [menuOpen, setMenuOpen] = useState(false);
  const isDemo = useAdminRuntime().mode === "demo";

  return (
    <div className="min-h-dvh bg-shell-100">
      <a
        href="#admin-main"
        className="sr-only z-50 rounded-lg bg-ocean-900 px-4 py-2 text-sm text-shell-50 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t("skip")}
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* Tablet y móvil: el mismo menú en un panel modal (foco atrapado, Escape cierra). */}
      {menuOpen && (
        <Drawer open onClose={() => setMenuOpen(false)} title={t("nav")} closeLabel={t("closeMenu")} side="left" bare>
          <div className="flex h-full flex-col bg-ocean-950">
            <div className="min-h-0 flex-1">
              <Sidebar onNavigate={() => setMenuOpen(false)} />
            </div>
            <div className="flex justify-center px-4 pb-5 sm:hidden">
              <LocaleSwitcher tone="light" />
            </div>
          </div>
        </Drawer>
      )}

      <div className="flex min-h-dvh flex-col lg:pl-64">
        {isDemo && <DemoBanner />}
        <Topbar onOpenMenu={() => setMenuOpen(true)} />
        {isDemo && <UnsavedChangesNotice />}
        <main id="admin-main" tabIndex={-1} className="flex-1 px-4 py-6 focus:outline-none sm:px-8 sm:py-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
