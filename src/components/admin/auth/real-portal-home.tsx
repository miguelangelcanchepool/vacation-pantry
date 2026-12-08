"use client";

import { useTranslations } from "next-intl";
import { useAdminRuntime } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Card, Notice, PageHeader } from "@/components/admin/ui/layout";

/**
 * Contenido del portal en modo Supabase durante la Fase 1: confirma la sesión
 * verificada. Los módulos se conectarán a la base en la fase siguiente; hasta
 * entonces NO se muestran datos de demostración en este modo.
 */
export function RealPortalHome() {
  const t = useTranslations("Admin");
  const runtime = useAdminRuntime();
  if (runtime.mode !== "supabase") return null;
  const { account } = runtime;

  return (
    <div className="space-y-6">
      <PageHeader title={t("auth.pending.title")} description={t("auth.pending.text")} />
      <Card>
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
      </Card>
      <Notice tone="warning">{t("auth.pending.rlsNote")}</Notice>
    </div>
  );
}
