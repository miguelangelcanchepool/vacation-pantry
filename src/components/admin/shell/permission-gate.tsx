"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useAdminCan, useAdminRole } from "@/components/admin/runtime";
import { Card, EmptyState } from "@/components/admin/ui/layout";
import type { Permission } from "@/lib/admin/permissions";

/**
 * Muestra el contenido solo si el rol (simulado en demo, real en Supabase)
 * tiene el permiso. Es un control de INTERFAZ: la autorización real la hacen
 * el servidor y la base de datos (RLS).
 */
export function PermissionGate({ permission, children }: { permission: Permission; children: ReactNode }) {
  const t = useTranslations("Admin");
  const can = useAdminCan();
  const role = useAdminRole();

  if (can(permission)) return <>{children}</>;

  return (
    <Card>
      <EmptyState
        icon="users"
        title={t("permission.deniedTitle")}
        text={`${t("permission.deniedText", { role: t(`roles.${role}`), permission })} ${t("permission.serverNote")}`}
      />
    </Card>
  );
}
