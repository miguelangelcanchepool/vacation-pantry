"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAdminCan, useAdminRuntime } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SelectField, Switch, TextField } from "@/components/admin/ui/form";
import { Card, Notice } from "@/components/admin/ui/layout";
import { formatDateTime } from "@/lib/admin/format";
import { ASSIGNABLE_ROLES, CONFIGURABLE_ADMIN_PERMISSIONS, LOCKED_ADMIN_PERMISSIONS, type Permission } from "@/lib/admin/permissions";
import { usersService, useServiceAction, useServiceQuery, type AccessLink, type AdminUser, type IssuedAccessLink } from "@/services/admin";
import { Loading, ModuleFrame, RuleError } from "./shared";

/**
 * Módulo Usuarios (modo Supabase, solo Owner). La interfaz solo oculta o
 * desactiva controles: cada acción la vuelven a validar el servidor y la base.
 */
export function LiveUsersView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const runtime = useAdminRuntime();
  const isOwner = useAdminCan()("users.manage");
  const selfEmail = runtime.mode === "supabase" ? runtime.account.email.toLowerCase() : "";
  const { data } = useServiceQuery(() => usersService.listUsers());
  const action = useServiceAction();
  const [inviting, setInviting] = useState(false);
  const [issued, setIssued] = useState<IssuedAccessLink | null>(null);

  const manageable = (row: AdminUser) => row.role !== "owner" && row.email.toLowerCase() !== selfEmail;

  const resetAccess = async (row: AdminUser) => {
    if (!window.confirm(t("users.resetConfirm", { name: row.fullName }))) return;
    const result = await action.run(() => usersService.resetUserAccess(row.id, locale));
    if (result.ok) setIssued(result.data);
  };

  const columns: Column<AdminUser>[] = [
    {
      key: "name",
      header: t("users.colName"),
      cell: (row) => (
        <div>
          <p className="font-semibold">
            {row.fullName}
            {row.email.toLowerCase() === selfEmail && <span className="ml-1.5 text-xs font-normal text-ocean-900/55">({t("users.you")})</span>}
          </p>
          <p className="text-xs text-ocean-900/55">{row.email}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: t("users.colRole"),
      cell: (row) =>
        manageable(row) && row.isActive ? (
          <FilterSelect label={t("users.roleLabel", { name: row.fullName })} value={row.role} disabled={action.pending}
            onChange={(event) => action.run(() => usersService.setUserRole(row.id, event.target.value))}>
            {ASSIGNABLE_ROLES.map((role) => <option key={role} value={role}>{t(`roles.${role}`)}</option>)}
          </FilterSelect>
        ) : (
          <Badge tone={row.role === "owner" ? "accent" : "info"}>{t(`roles.${row.role}`)}</Badge>
        ),
    },
    { key: "seen", header: t("users.colLastSeen"), hideBelow: "md", cell: (row) => (row.lastSeenAt ? formatDateTime(row.lastSeenAt, locale) : t("users.never")) },
    {
      key: "active",
      header: t("users.colActive"),
      cell: (row) =>
        manageable(row) ? (
          <Switch hideLabel label={t("users.activeLabel", { name: row.fullName })} checked={row.isActive} disabled={action.pending}
            onChange={(value) => {
              if (!value || window.confirm(t("users.activateConfirm", { name: row.fullName }))) action.run(() => usersService.setUserActive(row.id, value));
            }} />
        ) : (
          <span className="text-xs text-ocean-900/55">{t(row.role === "owner" ? "rules.ownerProtected" : "rules.selfAction")}</span>
        ),
    },
    {
      key: "access",
      header: t("users.colAccess"),
      cell: (row) =>
        manageable(row) && row.isActive ? (
          <Button size="sm" variant="secondary" onClick={() => resetAccess(row)} disabled={action.pending}>{t("users.resetAccess")}</Button>
        ) : null,
    },
  ];

  return (
    <ModuleFrame module="users" notice={<Notice>{t("users.noteLive")}</Notice>}
      actions={isOwner && <Button icon="plus" onClick={() => setInviting(true)}>{t("users.newEmployee")}</Button>}>
      <RuleError error={action.error} />
      <Card padded={false}>
        {!data ? <Loading /> : <DataTable caption={t("modules.users.title")} columns={columns} rows={data} rowKey={(row) => row.id} />}
      </Card>
      <AccessLinksCard />
      <AdminPermissionsCard />
      {inviting && <InviteDrawer onClose={() => setInviting(false)} onIssued={(link) => { setInviting(false); setIssued(link); }} />}
      {issued && <IssuedLinkDrawer link={issued} onClose={() => setIssued(null)} />}
    </ModuleFrame>
  );
}

function InviteDrawer({ onClose, onIssued }: { onClose: () => void; onIssued: (link: IssuedAccessLink) => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const action = useServiceAction();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("operator");
  const [emailLocale, setEmailLocale] = useState<string>(locale);
  const submit = async () => {
    const result = await action.run(() => usersService.inviteUser({ fullName: name, email, role, locale, emailLocale }));
    if (result.ok) onIssued(result.data);
  };
  return (
    <Drawer open onClose={onClose} title={t("users.newEmployee")} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("users.createLink")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <Notice>{t("users.inviteNoteLive")}</Notice>
        <TextField label={t("users.colName")} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        <TextField label={t("users.email")} type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        <SelectField label={t("users.colRole")} required value={role} onChange={(event) => setRole(event.target.value)} hint={t(`roles.${role}Description`)}>
          {ASSIGNABLE_ROLES.map((option) => <option key={option} value={option}>{t(`roles.${option}`)}</option>)}
        </SelectField>
        <SelectField label={t("users.emailLanguage")} value={emailLocale} onChange={(event) => setEmailLocale(event.target.value)}>
          <option value="es">{t("users.emailLanguageEs")}</option>
          <option value="en">{t("users.emailLanguageEn")}</option>
        </SelectField>
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

/** El enlace con el token solo se muestra aquí, una vez. */
function IssuedLinkDrawer({ link, onClose }: { link: IssuedAccessLink; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Drawer open onClose={onClose} title={t(link.kind === "invitation" ? "users.linkReadyInvite" : "users.linkReadyReset")} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button icon="check" onClick={copy}>{copied ? t("users.copied") : t("users.copyLink")}</Button><Button variant="secondary" onClick={onClose}>{t("common.close")}</Button></div>}>
      <div className="space-y-5">
        <Notice tone={link.emailStatus === "sent" ? "info" : "warning"}>
          {link.emailStatus === "sent" ? t("users.emailSent", { email: link.email }) : t(link.emailStatus === "failed" ? "users.emailFailed" : "users.emailDisabled")}
        </Notice>
        <p className="text-sm text-ocean-900/75">{t("users.linkFor", { email: link.email, date: formatDateTime(link.expiresAt, locale) })}</p>
        <TextField label={t("users.linkLabel")} value={link.url} readOnly onFocus={(event) => event.currentTarget.select()} />
        <Notice tone="warning">{t("users.linkWarning")}</Notice>
      </div>
    </Drawer>
  );
}

function AccessLinksCard() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const { data } = useServiceQuery(() => usersService.listAccessLinks());
  const action = useServiceAction();
  const tone = { pending: "warning", used: "success", revoked: "neutral", expired: "neutral" } as const;
  const columns: Column<AccessLink>[] = [
    {
      key: "who",
      header: t("users.colName"),
      cell: (row) => (
        <div>
          <p className="font-semibold">{row.fullName}</p>
          <p className="text-xs text-ocean-900/55">{row.email}</p>
        </div>
      ),
    },
    { key: "kind", header: t("users.colLinkKind"), cell: (row) => t(row.kind === "invitation" ? "users.kindInvitation" : "users.kindReset") + (row.role ? ` · ${t(`roles.${row.role}`)}` : "") },
    { key: "status", header: t("users.colLinkStatus"), cell: (row) => <Badge tone={tone[row.status]}>{t(`users.linkStatus.${row.status}`)}</Badge> },
    { key: "expires", header: t("users.colExpires"), hideBelow: "md", cell: (row) => formatDateTime(row.expiresAt, locale) },
    {
      key: "email",
      header: t("users.colEmail"),
      hideBelow: "md",
      cell: (row) => <Badge tone={row.emailStatus === "sent" ? "success" : row.emailStatus === "failed" ? "danger" : "neutral"}>{t(`users.emailStatus.${row.emailStatus}`)}</Badge>,
    },
    {
      key: "revoke",
      header: t("users.colActions"),
      cell: (row) =>
        row.status === "pending" ? (
          <Button size="sm" variant="ghost" disabled={action.pending} onClick={() => action.run(() => usersService.revokeAccessLink(row.id))}>{t("users.revoke")}</Button>
        ) : null,
    },
  ];
  return (
    <Card title={t("users.linksTitle")} description={t("users.linksDescription")} padded={false}>
      <RuleError error={action.error} />
      {!data ? <Loading /> : data.length === 0 ? <p className="p-5 text-sm text-ocean-900/60">{t("users.noLinks")}</p> : (
        <DataTable caption={t("users.linksTitle")} columns={columns} rows={data} rowKey={(row) => row.id} />
      )}
    </Card>
  );
}

function AdminPermissionsCard() {
  const t = useTranslations("Admin");
  const { data } = useServiceQuery(() => usersService.getAdminPermissions());
  const action = useServiceAction();
  const granted = new Set<Permission>(data ?? []);
  return (
    <Card title={t("users.adminPermissionsTitle")} description={t("users.adminPermissionsDescription")}>
      <RuleError error={action.error} />
      {!data ? <Loading /> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {[...LOCKED_ADMIN_PERMISSIONS].map((permission) => (
            <li key={permission}>
              <Switch label={t(`users.permissions.${permission.replace(".", "_")}`)} hint={t(permission === "users.manage" ? "users.ownerOnly" : "users.requiredBase")}
                checked={permission !== "users.manage"} disabled onChange={() => undefined} />
            </li>
          ))}
          {CONFIGURABLE_ADMIN_PERMISSIONS.map((permission) => (
            <li key={permission}>
              <Switch label={t(`users.permissions.${permission.replace(".", "_")}`)} hint={permission}
                checked={granted.has(permission)} disabled={action.pending}
                onChange={(value) => action.run(() => usersService.setAdminPermission(permission, value))} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
