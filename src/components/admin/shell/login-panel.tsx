"use client";

import { useTranslations } from "next-intl";
import { LogoMark } from "@/components/brand/logo";
import { setDemoRole } from "@/components/admin/demo/demo-session";
import { buttonClasses } from "@/components/admin/ui/button";
import { Icon } from "@/components/admin/ui/icon";
import { Notice } from "@/components/admin/ui/layout";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/i18n/navigation";
import { ADMIN_ROLES } from "@/lib/admin/permissions";

/**
 * Pantalla de acceso. El formulario real (Supabase Auth + MFA) aún no está
 * conectado: los campos están deshabilitados y no se envía nada. Solo permite
 * entrar en modo demostración eligiendo un rol.
 */
export function LoginPanel() {
  const t = useTranslations("Admin");

  return (
    <div className="flex min-h-dvh flex-col bg-shell-100">
      <div className="flex items-center justify-center gap-2 bg-mango-100 px-4 py-1.5 text-center text-xs font-medium text-mango-700">
        <Icon name="info" className="size-3.5" />
        {t("demo.banner")}
      </div>
      <div className="flex justify-end px-5 pt-5 sm:px-8">
        <LocaleSwitcher />
      </div>

      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex flex-col items-center text-center">
            <LogoMark className="size-12" />
            <h1 className="mt-5 font-display text-3xl font-medium tracking-tight text-ocean-950">{t("login.title")}</h1>
            <p className="mt-2 text-sm text-ocean-900/65">{t("login.subtitle")}</p>
          </div>

          <div className="rounded-2xl border border-ocean-900/10 bg-white p-6 shadow-[0_1px_2px_rgb(4_32_47/0.04)] sm:p-8">
            <form aria-describedby="login-not-connected" onSubmit={(event) => event.preventDefault()} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-ocean-950">
                  {t("login.email")}
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  disabled
                  className="h-10 w-full rounded-xl border border-ocean-900/15 bg-shell-100 px-3.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-ocean-950">
                  {t("login.password")}
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  disabled
                  className="h-10 w-full rounded-xl border border-ocean-900/15 bg-shell-100 px-3.5 text-sm"
                />
              </div>
              <button type="submit" disabled className={buttonClasses("primary", "md", "w-full")}>
                {t("login.submit")}
              </button>
            </form>
            <div id="login-not-connected" className="mt-5">
              <Notice>{t("login.notConnected")}</Notice>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-dashed border-ocean-900/20 p-5">
            <p className="text-center text-sm font-semibold text-ocean-950">{t("login.demoTitle")}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {ADMIN_ROLES.map((role) => (
                <Link
                  key={role}
                  href="/admin"
                  onClick={() => setDemoRole(role)}
                  className="rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-left transition-colors hover:border-lagoon-500 hover:bg-lagoon-100/40"
                >
                  <span className="block text-sm font-semibold text-ocean-950">
                    {t(role === "owner" ? "login.demoOwner" : "login.demoAdmin")}
                  </span>
                  <span className="mt-0.5 block text-xs text-ocean-900/60">{t(`roles.${role}Description`)}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
