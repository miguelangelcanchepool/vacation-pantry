"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { payOrderOnline, respondToSubstitution } from "@/lib/checkout/actions";

const primary =
  "rounded-full bg-ocean-900 px-5 py-2.5 text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800 disabled:opacity-50";
const secondary =
  "rounded-full border border-ocean-900/20 px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-shell-100 disabled:opacity-50";

/** Reintentar o iniciar el pago con Mercado Pago. */
export function PayOnlineButton({ orderNumber, token }: { orderNumber: string; token: string }) {
  const t = useTranslations("Tracking");
  const locale = useLocale() as "es" | "en";
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        className={primary}
        onClick={() =>
          startTransition(async () => {
            setFailed(false);
            const result = await payOrderOnline(orderNumber, token, locale);
            if (result.ok && result.redirectUrl) window.location.assign(result.redirectUrl);
            else setFailed(true);
          })
        }
      >
        {pending ? t("redirecting") : t("payNow")}
      </button>
      {failed && <p className="mt-2 text-sm text-coral-600">{t("payFailed")}</p>}
    </div>
  );
}

/** Aprobar o rechazar una sustitución desde el enlace (V2 9). */
export function SubstitutionResponse({ orderNumber, token, requestId }: { orderNumber: string; token: string; requestId: string }) {
  const t = useTranslations("Tracking");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const respond = (approved: boolean) =>
    startTransition(async () => {
      setError(null);
      const result = await respondToSubstitution(orderNumber, token, requestId, approved);
      if (result.ok) router.refresh();
      else setError(result.error === "substitutionExpired" ? t("substitutionExpired") : t("substitutionFailed"));
    });
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={pending} className={primary} onClick={() => respond(true)}>
          {t("approve")}
        </button>
        <button type="button" disabled={pending} className={secondary} onClick={() => respond(false)}>
          {t("reject")}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-coral-600">{error}</p>}
    </div>
  );
}

/** Copiar el enlace privado del pedido. */
export function CopyLinkButton() {
  const t = useTranslations("Tracking");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={secondary}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? t("copied") : t("copyLink")}
    </button>
  );
}
