"use client";

import { useTranslations } from "next-intl";
import { useAdminRuntime } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Card } from "@/components/admin/ui/layout";

/**
 * Sesión verificada (modo Supabase): cuenta, rol, permisos y MFA, tal como
 * los comprobó el servidor. Se muestra en el dashboard real.
 */
export function AccountSummaryCard() {
  const t = useTranslations("Admin");
  const runtime = useAdminRuntime();
  if (runtime.mode !== "supabase") return null;
  const { account } = runtime;

  return (
    <Card title={t("auth.pending.title")} description={t("live.sessionHint")}>
      <dl className="grid gap-5 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ocean-900/55">{t("auth.pending.account")}</dt>
          <dd className="mt-1 text-sm text-ocean-950">
            <span className="block font-semibold">{account.fullName}</span>
            <span className="block text-ocean-900/65">{account.email}</span>
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ocean-900/55">{t("auth.pending.role")}</dt>
          <dd className="mt-1 text-sm text-ocean-950">
            {t(`roles.${account.role}`)} · {t(`roles.${account.role}Description`)}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ocean-900/55">{t("auth.pending.permissions")}</dt>
          <dd className="mt-1 text-sm text-ocean-950">
            {t("auth.pending.permissionsCount", { count: account.permissions.length })}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ocean-900/55">{t("auth.pending.mfa")}</dt>
          <dd className="mt-1">
            <Badge tone="success">{t("auth.pending.mfaActive")}</Badge>
          </dd>
        </div>
      </dl>
      <p className="mt-5 border-t border-ocean-900/[0.07] pt-4 text-xs text-ocean-900/60">{t("auth.pending.rlsNote")}</p>
    </Card>
  );
}
