"use client";

import { useTranslations } from "next-intl";
import { SignOutButton } from "@/components/admin/auth/sign-out-button";
import { setDemoRole, useDemoSession } from "@/components/admin/demo/demo-session";
import { useAdminRuntime, type AdminSessionView } from "@/components/admin/runtime";
import { Icon } from "@/components/admin/ui/icon";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";
import { ADMIN_ROLES } from "@/lib/admin/permissions";

/** Encabezado superior: menú móvil, idioma y usuario (rol simulado en demo, cuenta real en Supabase). */
export function Topbar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const t = useTranslations("Admin");
  const runtime = useAdminRuntime();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ocean-900/10 bg-shell-50/90 px-4 backdrop-blur-md sm:px-8">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label={t("shell.openMenu")}
        className="grid size-10 place-items-center rounded-xl text-ocean-900 hover:bg-ocean-900/5 lg:hidden"
      >
        <Icon name="menu" />
      </button>

      <div className="hidden items-center gap-2 text-sm text-ocean-900/60 md:flex">
        <Icon name="directory" className="size-4 text-lagoon-600" />
        {t("shell.zones")}
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        {runtime.mode === "demo" ? <DemoUser /> : <RealUser account={runtime.account} />}
      </div>
    </header>
  );
}

/** Modo demo: selector de rol simulado y salida a la pantalla de acceso demo. */
function DemoUser() {
  const t = useTranslations("Admin");
  const { role } = useDemoSession();

  return (
    <>
      <fieldset className="flex items-center rounded-full border border-ocean-900/15 bg-white/70 p-0.5">
        <legend className="sr-only">{t("shell.roleSwitcher")}</legend>
        {ADMIN_ROLES.map((option) => {
          const active = option === role;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => setDemoRole(option)}
              title={t(`roles.${option}Description`)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                active ? "bg-ocean-900 text-shell-50" : "text-ocean-900/70 hover:text-ocean-950"
              }`}
            >
              {t(`roles.${option}`)}
            </button>
          );
        })}
      </fieldset>

      <div className="hidden sm:block">
        <LocaleSwitcher />
      </div>

      <div className="hidden items-center gap-3 border-l border-ocean-900/10 pl-3 md:flex">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-full bg-lagoon-100 text-sm font-semibold text-lagoon-600"
        >
          {role === "owner" ? "F" : "O"}
        </span>
        <span className="leading-tight">
          <span className="block text-sm font-semibold text-ocean-950">
            {t(role === "owner" ? "roles.ownerUser" : "roles.adminUser")}
          </span>
          <span className="block text-xs text-ocean-900/55">{t(`roles.${role}Description`)}</span>
        </span>
      </div>

      <Link
        href="/admin/login"
        aria-label={t("shell.signOut")}
        title={t("shell.signOut")}
        className="grid size-10 place-items-center rounded-xl text-ocean-900/70 hover:bg-ocean-900/5 hover:text-ocean-950"
      >
        <Icon name="logout" />
      </Link>
    </>
  );
}

/** Modo Supabase: cuenta verificada en el servidor y cierre de sesión real. */
function RealUser({ account }: { account: AdminSessionView }) {
  const t = useTranslations("Admin");
  const initial = (account.fullName.trim()[0] ?? account.email[0] ?? "?").toUpperCase();

  return (
    <>
      <div className="hidden sm:block">
        <LocaleSwitcher />
      </div>

      <div className="flex items-center gap-3 border-l border-ocean-900/10 pl-3">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-full bg-lagoon-100 text-sm font-semibold text-lagoon-600"
        >
          {initial}
        </span>
        <span className="hidden leading-tight md:block">
          <span className="block text-sm font-semibold text-ocean-950">{account.fullName}</span>
          <span className="block text-xs text-ocean-900/55">{t(`roles.${account.role}`)}</span>
        </span>
      </div>

      <SignOutButton compact />
    </>
  );
}
