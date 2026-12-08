"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { Card, EmptyState } from "@/components/admin/ui/layout";
import { can, type Permission } from "@/lib/admin/permissions";

/**
 * Muestra el contenido solo si el rol de demostración tiene el permiso.
 * Es un control de INTERFAZ: la autorización real la harán el servidor y RLS.
 */
export function PermissionGate({ permission, children }: { permission: Permission; children: ReactNode }) {
  const t = useTranslations("Admin");
  const { role } = useDemoSession();

  if (can(role, permission)) return <>{children}</>;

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
