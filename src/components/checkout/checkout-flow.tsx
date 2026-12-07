"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { resolveLines, subtotalCents, useCart, type ResolvedLine } from "@/components/cart/use-cart";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { clearCart } from "@/lib/cart/store";
import { formatMoney } from "@/lib/money";

/** Franjas horarias de DEMOSTRACIÓN: los horarios reales están pendientes de definir. */
const DEMO_SLOTS = ["morning", "midday", "afternoon"] as const;

function localToday() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Completed = { lines: ResolvedLine[]; subtotal: number };

/**
 * Checkout de DEMOSTRACIÓN.
 * No procesa pagos, no crea pedidos y no envía ni guarda los datos del
 * formulario: al confirmar solo vacía el carrito local.
 */
export function CheckoutFlow() {
  const t = useTranslations("Checkout");
  const cart = useCart();
  const [completed, setCompleted] = useState<Completed | null>(null);

  if (completed) return <Confirmation completed={completed} />;
  if (!cart) return <div aria-busy="true" className="h-96 animate-pulse rounded-3xl bg-white/70" />;

  const lines = resolveLines(cart.lines);

  if (lines.length === 0) {
    return (
      <Notice title={t("emptyTitle")} text={t("emptyText")}>
        <Link href="/tienda" className="rounded-full bg-ocean-900 px-6 py-3 text-sm font-semibold text-shell-50">
          {t("goShop")}
        </Link>
      </Notice>
    );
  }

  return (
    <CheckoutForm
      lines={lines}
      onComplete={() => {
        setCompleted({ lines, subtotal: subtotalCents(lines) });
        clearCart();
      }}
    />
  );
}

function CheckoutForm({ lines, onComplete }: { lines: ResolvedLine[]; onComplete: () => void }) {
  const t = useTranslations("Checkout");
  const locale = useLocale() as Locale;
  const [today] = useState(localToday);
  const [arrival, setArrival] = useState("");
  const subtotal = subtotalCents(lines);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // Demostración: no se envía nada.
    onComplete();
  }

  const input =
    "mt-1.5 w-full rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-sm outline-none transition focus:border-lagoon-500 focus:ring-2 focus:ring-lagoon-300/50";
  const label = "block text-sm font-medium text-ocean-950";

  return (
    <form onSubmit={handleSubmit} className="grid gap-8 lg:grid-cols-[1fr_380px] lg:gap-12">
      <div className="space-y-6">
        <Step number={1} title={t("contactTitle")}>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>
              {t("name")}
              <input name="name" required autoComplete="name" className={input} />
            </label>
            <label className={label}>
              {t("email")}
              <input name="email" type="email" required autoComplete="email" className={input} />
            </label>
            <label className={label}>
              {t("phone")}
              <input name="phone" type="tel" required autoComplete="tel" className={input} />
            </label>
          </div>
        </Step>

        <Step number={2} title={t("stayTitle")}>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>
              {t("property")}
              <input name="property" required placeholder={t("propertyPlaceholder")} className={input} />
            </label>
            <label className={`${label} sm:col-span-2`}>
              {t("address")}
              <input name="address" required autoComplete="street-address" className={input} />
            </label>
            <label className={label}>
              {t("arrivalDate")}
              <input
                name="arrival"
                type="date"
                required
                min={today}
                value={arrival}
                onChange={(e) => setArrival(e.target.value)}
                className={input}
              />
            </label>
            <label className={label}>
              {t("arrivalTime")}
              <input name="arrivalTime" type="time" className={input} />
            </label>
            <label className={label}>
              {t("departureDate")}
              <input name="departure" type="date" required min={arrival || today} className={input} />
            </label>
            <label className={label}>
              {t("guests")}
              <input name="guests" type="number" min={1} max={30} defaultValue={2} className={input} />
            </label>
            <label className={`${label} sm:col-span-2`}>
              {t("accessNotes")}
              <textarea name="notes" rows={3} placeholder={t("accessPlaceholder")} className={input} />
            </label>
          </div>
        </Step>

        <Step number={3} title={t("scheduleTitle")}>
          <p className="-mt-1 mb-5 text-sm text-ocean-900/65">{t("scheduleIntro")}</p>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={label}>
              {t("deliveryDate")}
              <input name="deliveryDate" type="date" required min={today} className={input} />
            </label>
            <fieldset className="sm:col-span-2">
              <legend className={label}>{t("slot")}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {DEMO_SLOTS.map((slot, index) => (
                  <label
                    key={slot}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-sm has-[:checked]:border-lagoon-500 has-[:checked]:bg-lagoon-100/60"
                  >
                    <input type="radio" name="slot" value={slot} required defaultChecked={index === 0} className="accent-lagoon-600" />
                    {t(`slots.${slot}`)}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-ocean-900/55">{t("slotsDemo")}</p>
            </fieldset>
          </div>
        </Step>

        <Step number={4} title={t("paymentTitle")}>
          <div className="rounded-2xl border border-dashed border-ocean-900/25 bg-shell-100 p-5 text-sm leading-relaxed text-ocean-900/80">
            {t("paymentDemo")}
          </div>
          <label className="mt-5 flex items-start gap-3 text-sm text-ocean-950">
            <input type="checkbox" required className="mt-0.5 size-4 accent-lagoon-600" />
            {t("acknowledge")}
          </label>
        </Step>
      </div>

      <aside aria-label={t("summary")}>
        <div className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 lg:sticky lg:top-24">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl font-medium">{t("summary")}</h2>
            <Link href="/carrito" className="text-xs font-semibold text-lagoon-600 hover:underline">
              {t("editPantry")}
            </Link>
          </div>
          <ul className="mt-5 max-h-72 space-y-3 overflow-y-auto pr-1">
            {lines.map((line) => (
              <li key={line.itemId} className="flex items-center gap-3 text-sm">
                <div className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-shell-100">
                  <Image src={line.product.image} alt="" fill sizes="48px" className="object-cover" />
                </div>
                <span className="min-w-0 flex-1 leading-snug">
                  {line.product.name[locale]}
                  <span className="block text-xs text-ocean-900/55">× {line.quantity}</span>
                </span>
                <span className="tabular-nums">{formatMoney(line.lineTotalCents, locale)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-5 space-y-2 border-t border-ocean-900/10 pt-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-ocean-900/70">{t("subtotal")}</dt>
              <dd className="tabular-nums">{formatMoney(subtotal, locale)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ocean-900/70">{t("deliveryFee")}</dt>
              <dd className="text-right text-ocean-900/60">{t("deliveryPending")}</dd>
            </div>
            <div className="flex justify-between border-t border-ocean-900/10 pt-3 text-base font-semibold">
              <dt>{t("demoTotal")}</dt>
              <dd className="tabular-nums">{formatMoney(subtotal, locale)}</dd>
            </div>
          </dl>
          <button
            type="submit"
            className="mt-6 w-full rounded-full bg-ocean-900 px-6 py-3.5 text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800"
          >
            {t("submit")}
          </button>
          <p className="mt-3 text-center text-xs text-ocean-900/55">{t("submitNote")}</p>
        </div>
      </aside>
    </form>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 sm:p-8">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true" className="mb-5 flex items-center gap-3">
        <span className="grid size-8 place-items-center rounded-full bg-ocean-900 text-sm font-semibold text-shell-50">
          {number}
        </span>
        <span className="font-display text-xl font-medium">{title}</span>
      </div>
      {children}
    </fieldset>
  );
}

function Notice({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="rounded-3xl bg-white p-10 text-center ring-1 ring-ocean-900/10 sm:p-16">
      <p className="font-display text-2xl font-medium">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm text-ocean-900/65">{text}</p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">{children}</div>
    </div>
  );
}

function Confirmation({ completed }: { completed: Completed }) {
  const t = useTranslations("Checkout");
  const locale = useLocale() as Locale;

  // Al mostrar la confirmación, llevar la vista al inicio de la página.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <div role="status" className="mx-auto max-w-2xl rounded-3xl bg-white p-8 ring-1 ring-ocean-900/10 sm:p-12">
      <span className="grid size-14 place-items-center rounded-full bg-lagoon-100 text-lagoon-600">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7">
          <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <p className="mt-6 inline-block rounded bg-mango-400/25 px-2 py-1 text-xs font-bold uppercase tracking-wider">
        {t("doneBadge")}
      </p>
      <h2 className="mt-3 font-display text-3xl font-medium tracking-tight">{t("doneTitle")}</h2>
      <p className="mt-3 leading-relaxed text-ocean-900/75">{t("doneText")}</p>

      <div className="mt-8 rounded-2xl bg-shell-100 p-5 text-sm">
        <p className="font-semibold">{t("donePantry")}</p>
        <ul className="mt-3 space-y-1.5">
          {completed.lines.map((line) => (
            <li key={line.itemId} className="flex justify-between gap-4">
              <span>
                {line.quantity} × {line.product.name[locale]}
              </span>
              <span className="tabular-nums">{formatMoney(line.lineTotalCents, locale)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 flex justify-between border-t border-ocean-900/10 pt-3 font-semibold">
          <span>{t("demoTotal")}</span>
          <span className="tabular-nums">{formatMoney(completed.subtotal, locale)}</span>
        </p>
      </div>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href="/tienda" className="rounded-full bg-ocean-900 px-6 py-3 text-center text-sm font-semibold text-shell-50">
          {t("backToShop")}
        </Link>
        <Link href="/" className="rounded-full border border-ocean-900/20 px-6 py-3 text-center text-sm font-semibold">
          {t("backHome")}
        </Link>
      </div>
    </div>
  );
}
