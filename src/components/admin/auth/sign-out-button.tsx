"use client";

import { useLocale, useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";
import { buttonClasses } from "@/components/admin/ui/button";
import { Icon } from "@/components/admin/ui/icon";
import { signOutAction } from "@/lib/admin/auth-actions";

function Submit({ compact, className }: { compact: boolean; className: string }) {
  const t = useTranslations("Admin.auth");
  const { pending } = useFormStatus();
  if (compact) {
    return (
      <button
        type="submit"
        disabled={pending}
        aria-label={t("signOut")}
        title={t("signOut")}
        className="grid size-10 place-items-center rounded-xl text-ocean-900/70 hover:bg-ocean-900/5 hover:text-ocean-950 disabled:opacity-50"
      >
        <Icon name="logout" />
      </button>
    );
  }
  return (
    <button type="submit" disabled={pending} className={buttonClasses("secondary", "md", className)}>
      <Icon name="logout" className="size-4" />
      {t("signOut")}
    </button>
  );
}

/** Cierre de sesión real (Server Action). */
export function SignOutButton({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  const locale = useLocale();
  return (
    <form action={signOutAction}>
      <input type="hidden" name="locale" value={locale} />
      <Submit compact={compact} className={className} />
    </form>
  );
}
