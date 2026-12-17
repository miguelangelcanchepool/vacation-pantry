"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SearchInput, Switch, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { formatDateTime } from "@/lib/admin/format";
import { checkUserAction } from "@/lib/business-rules";
import { DEMO_ACTOR_BY_ROLE } from "@/services/admin/_demo/seed";
import { auditService, isSupabaseMode, usersService, useServiceAction, useServiceQuery, type AdminUser, type AuditRow } from "@/services/admin";
import { FilterBar, Loading, ModuleFrame, RuleError, useRuleMessage } from "./shared";
import { LiveUsersView } from "./users-live";

/** Usuarios: módulo real en Supabase; lista en memoria en la demostración. */
export function UsersView() {
  return isSupabaseMode() ? <LiveUsersView /> : <DemoUsersView />;
}

function DemoUsersView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const ruleMessage = useRuleMessage();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => usersService.listUsers());
  const action = useServiceAction();
  const [inviting, setInviting] = useState(false);
  const actorId = DEMO_ACTOR_BY_ROLE[role];

  const columns: Column<AdminUser>[] = [
    {
      key: "name",
      header: t("users.colName"),
      cell: (row) => (
        <div>
          <p className="font-semibold">{row.fullName}{row.id === actorId && <span className="ml-1.5 text-xs font-normal text-ocean-900/55">({t("users.you")})</span>}</p>
          <p className="text-xs text-ocean-900/55">{row.email}</p>
        </div>
      ),
    },
    { key: "role", header: t("users.colRole"), cell: (row) => <Badge tone={row.role === "owner" ? "accent" : "info"}>{t(`roles.${row.role}`)}</Badge> },
    { key: "seen", header: t("users.colLastSeen"), hideBelow: "md", cell: (row) => (row.lastSeenAt ? formatDateTime(row.lastSeenAt, locale) : t("users.never")) },
    {
      key: "active",
      header: t("users.colActive"),
      cell: (row) => {
        const rule = checkUserAction({ actorRole: role, actorId, action: row.isActive ? "deactivate" : "activate", target: row });
        return (
          <div className="flex items-center gap-2">
            <Switch hideLabel label={t("users.activeLabel", { name: row.fullName })} checked={row.isActive} disabled={!rule.ok}
              onChange={(value) => action.run(() => usersService.setUserActive(row.id, value))} />
            {!rule.ok && <span className="text-xs text-ocean-900/55">{ruleMessage({ ok: false, code: rule.code })}</span>}
          </div>
        );
      },
    },
  ];

  return (
    <ModuleFrame module="users" notice={<Notice>{t("users.note")}</Notice>}
      actions={<Button icon="plus" onClick={() => setInviting(true)}>{t("users.invite")}</Button>}>
      <RuleError error={action.error} />
      <Card padded={false}>
        {!data ? <Loading /> : <DataTable caption={t("modules.users.title")} columns={columns} rows={data} rowKey={(row) => row.id} />}
      </Card>
      {inviting && <InviteDrawer onClose={() => setInviting(false)} />}
    </ModuleFrame>
  );
}

function InviteDrawer({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const submit = async () => {
    const result = await action.run(() => usersService.inviteAdmin(name, email));
    if (result.ok) onClose();
  };
  return (
    <Drawer open onClose={onClose} title={t("users.invite")} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("users.sendInvite")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <Notice tone="warning">{t("users.inviteNote")}</Notice>
        <TextField label={t("users.colName")} required value={name} onChange={(event) => setName(event.target.value)} />
        <TextField label={t("users.email")} type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <TextField label={t("users.colRole")} value={t("roles.admin")} disabled hint={t("users.roleHint")} />
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

const SOURCES = ["admin", "system", "webhook"] as const;

export function AuditView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const { data } = useServiceQuery(() => auditService.listAudit());
  const [query, setQuery] = useState("");
  const [table, setTable] = useState("all");
  const [source, setSource] = useState("all");
  const tables = [...new Set((data ?? []).map((row) => row.tableName))].sort();
  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (row) =>
      (table === "all" || row.tableName === table) &&
      (source === "all" || row.actorSource === source) &&
      (!q || [row.recordLabel, row.actorName ?? ""].some((value) => value.toLowerCase().includes(q))),
  );

  const describe = (row: AuditRow) =>
    Object.keys({ ...(row.oldData ?? {}), ...(row.newData ?? {}) })
      .map((key) => {
        const before = row.oldData?.[key];
        const after = row.newData?.[key];
        const show = (value: unknown) => (value === null || value === undefined ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value));
        return row.oldData && key in row.oldData ? `${key}: ${show(before)} → ${show(after)}` : `${key}: ${show(after)}`;
      })
      .join(" · ");

  const columns: Column<AuditRow>[] = [
    { key: "when", header: t("audit.colWhen"), cell: (row) => formatDateTime(row.occurredAt, locale) },
    {
      key: "actor",
      header: t("audit.colActor"),
      cell: (row) => (
        <div>
          <p>{row.actorName ?? t(`ui.actorSource.${row.actorSource}`)}</p>
          {row.temporary && <Badge tone="warning">{t("audit.temporary")}</Badge>}
        </div>
      ),
    },
    { key: "action", header: t("audit.colAction"), hideBelow: "sm", cell: (row) => t(`audit.actions.${row.action}`) },
    { key: "record", header: t("audit.colRecord"), cell: (row) => <div><p className="font-medium">{row.recordLabel}</p><p className="font-mono text-xs text-ocean-900/55">{row.tableName}</p></div> },
    { key: "changes", header: t("audit.colChanges"), hideBelow: "lg", className: "max-w-md whitespace-normal text-xs text-ocean-900/70", cell: describe },
  ];

  return (
    <ModuleFrame module="audit" notice={<Notice>{t("audit.note")}</Notice>}>
      <Card padded={false}>
        <FilterBar>
          <SearchInput label={t("common.search")} placeholder={t("audit.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} className="sm:max-w-sm sm:flex-1" />
          <FilterSelect label={t("audit.colTable")} value={table} onChange={(event) => setTable(event.target.value)} className="sm:w-56">
            <option value="all">{`${t("audit.colTable")}: ${t("common.all")}`}</option>
            {tables.map((value) => <option key={value} value={value}>{value}</option>)}
          </FilterSelect>
          <FilterSelect label={t("audit.colSource")} value={source} onChange={(event) => setSource(event.target.value)} className="sm:w-48">
            <option value="all">{`${t("audit.colSource")}: ${t("common.all")}`}</option>
            {SOURCES.map((value) => <option key={value} value={value}>{t(`ui.actorSource.${value}`)}</option>)}
          </FilterSelect>
        </FilterBar>
        {!data ? <Loading /> : (
          <>
            <DataTable caption={t("modules.audit.title")} columns={columns} rows={rows} rowKey={(row) => row.id}
              empty={<EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />} />
            <p className="border-t border-ocean-900/[0.07] px-5 py-3 text-xs text-ocean-900/60">{t("ui.showing", { shown: rows.length, total: data.length })}</p>
          </>
        )}
      </Card>
    </ModuleFrame>
  );
}
