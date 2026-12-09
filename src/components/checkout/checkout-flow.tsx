"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { purchasableLines, subtotalCents, useResolvedCart, type ResolvedLine } from "@/components/cart/use-cart";
import { ProductPhoto } from "@/components/store/product-photo";
import { usePrice, useDisplayCurrency, useStoreContext } from "@/components/store/store-context";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { addDays, cancunDate } from "@/lib/business-rules/time";
import { clearCart } from "@/lib/cart/store";
import { placeOrder } from "@/lib/checkout/actions";
import type { CheckoutOptions, PaymentMethod, ProofChannel } from "@/lib/checkout/types";
import { eligibleSlots } from "@/lib/checkout/validation";

const input =
  "mt-1.5 w-full rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-sm outline-none transition focus:border-lagoon-500 focus:ring-2 focus:ring-lagoon-300/50 disabled:bg-shell-100";
const label = "block text-sm font-medium text-ocean-950";

/** Minuto actual (ISO) solo en el navegador; en el servidor `null`. */
const noopSubscribe = () => () => {};
const currentMinute = () => new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
const useNow = () => useSyncExternalStore(noopSubscribe, currentMinute, () => null);

/**
 * Checkout. Con `options` (tienda real) crea el pedido en el servidor; sin
 * ellas (modo demostración de desarrollo) solo simula el recorrido.
 */
export function CheckoutFlow({ options }: { options: CheckoutOptions | null }) {
  const t = useTranslations("Checkout");
  const cart = useResolvedCart();

  if (!cart || (cart.loading && cart.lines.length === 0)) {
    return <div aria-busy="true" className="h-96 animate-pulse rounded-3xl bg-white/70" />;
  }
  const lines = purchasableLines(cart.lines);
  const blocked = cart.missing.length > 0 || cart.lines.some((line) => line.product.availability !== "available");

  if (lines.length === 0 || blocked) {
    return (
      <Notice title={blocked ? t("reviewTitle") : t("emptyTitle")} text={blocked ? t("reviewText") : t("emptyText")}>
        <Link href={blocked ? "/carrito" : "/tienda"} className="rounded-full bg-ocean-900 px-6 py-3 text-sm font-semibold text-shell-50">
          {blocked ? t("reviewCta") : t("goShop")}
        </Link>
      </Notice>
    );
  }

  return options ? <RealCheckout lines={lines} options={options} /> : <DemoCheckout lines={lines} />;
}

// ---------------------------------------------------------------------------
// Llave de idempotencia y secreto del enlace (V2 7.4): uno por intento,
// guardados en sessionStorage mientras no se complete el checkout.
// ---------------------------------------------------------------------------

const ATTEMPT_KEY = "vp-checkout-attempt";
type Attempt = { signature: string; key: string; token: string };

function base64url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function checkoutAttempt(signature: string): Attempt {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(ATTEMPT_KEY) ?? "null") as Attempt | null;
    if (saved && saved.signature === signature && saved.key && saved.token) return saved;
  } catch {
    // sessionStorage no disponible: se genera un intento nuevo.
  }
  const attempt = { signature, key: crypto.randomUUID(), token: base64url(crypto.getRandomValues(new Uint8Array(32))) };
  try {
    window.sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt));
  } catch {
    // Sin almacenamiento la idempotencia dura solo esta página.
  }
  return attempt;
}

const RECENT_ORDERS_KEY = "vp-recent-orders";
function rememberOrder(orderNumber: string, path: string) {
  try {
    const list = JSON.parse(window.localStorage.getItem(RECENT_ORDERS_KEY) ?? "[]") as Array<{ orderNumber: string; path: string }>;
    const next = [{ orderNumber, path }, ...list.filter((entry) => entry.orderNumber !== orderNumber)].slice(0, 5);
    window.localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Opcional: el enlace también se muestra en la página del pedido.
  }
}

// ---------------------------------------------------------------------------
// Checkout real
// ---------------------------------------------------------------------------

function RealCheckout({ lines, options }: { lines: ResolvedLine[]; options: CheckoutOptions }) {
  const t = useTranslations("Checkout");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const now = useNow();
  const displayCurrency = useDisplayCurrency();
  const today = now ? cancunDate(now) : "";

  const [arrival, setArrival] = useState("");
  const [departure, setDeparture] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [slotId, setSlotId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">(options.paymentMethods[0] ?? "");
  const [proofChannel, setProofChannel] = useState<ProofChannel>("whatsapp");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ code: string; field?: string } | null>(null);

  const slots = useMemo(
    () =>
      now && arrival && departure && deliveryDate
        ? eligibleSlots({
            slots: options.slots,
            blackoutDates: options.blackoutDates,
            deliveryDate,
            arrivalDate: arrival,
            departureDate: departure,
            minLeadHours: options.minLeadHours,
            now,
          })
        : [],
    [now, arrival, departure, deliveryDate, options],
  );
  const selectedSlot = slots.some((slot) => slot.id === slotId) ? slotId : "";
  const canOrder = options.ordersEnabled && options.paymentMethods.length > 0 && options.slots.length > 0;
  const deliveryMin = arrival ? (addDays(arrival, -1) > today ? addDays(arrival, -1) : today) : today;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !canOrder) return;
    const form = new FormData(event.currentTarget);
    const signature = lines.map((line) => `${line.itemId}:${line.quantity}`).join(",");
    const attempt = checkoutAttempt(signature);
    setSubmitting(true);
    setError(null);
    try {
      const result = await placeOrder({
        idempotencyKey: attempt.key,
        accessToken: attempt.token,
        locale,
        displayCurrency,
        customer: { name: form.get("name"), email: form.get("email"), phone: form.get("phone") },
        stay: {
          propertyName: form.get("property"),
          deliveryAddress: form.get("address"),
          arrivalDate: arrival,
          arrivalTime: form.get("arrivalTime") || null,
          departureDate: departure,
          guests: form.get("guests") ? Number(form.get("guests")) : null,
          instructions: form.get("notes") || null,
        },
        deliveryDate,
        deliverySlotId: selectedSlot,
        couponCode: form.get("coupon") || null,
        paymentMethod,
        proofChannel: paymentMethod === "bank_transfer" ? proofChannel : null,
        privacyAccepted: form.get("privacy") === "on",
        items: lines.map((line) => ({ productId: line.product.id, quantity: line.quantity })),
      });
      if (!result.ok) {
        setError({ code: result.error, field: result.field });
        setSubmitting(false);
        return;
      }
      rememberOrder(result.orderNumber, result.trackingPath);
      window.sessionStorage.removeItem(ATTEMPT_KEY);
      clearCart();
      if (result.redirectUrl) window.location.assign(result.redirectUrl);
      else router.push(result.trackingPath);
    } catch {
      setError({ code: "network" });
      setSubmitting(false);
    }
  }

  const errorText = error
    ? error.code === "invalid" && error.field
      ? t("errors.invalidField", { field: t.has(`fields.${error.field}`) ? t(`fields.${error.field}`) : error.field })
      : t.has(`errors.${error.code}`)
        ? t(`errors.${error.code}`)
        : t("errors.unknown")
    : null;

  return (
    <form onSubmit={handleSubmit} className="grid gap-8 lg:grid-cols-[1fr_380px] lg:gap-12">
      <div className="space-y-6">
        {!canOrder && (
          <p role="alert" className="rounded-2xl bg-mango-400/20 px-5 py-4 text-sm leading-relaxed">
            {t("ordersUnavailable")}
          </p>
        )}

        <Step number={1} title={t("contactTitle")}>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>
              {t("name")}
              <input name="name" required maxLength={120} autoComplete="name" className={input} />
            </label>
            <label className={label}>
              {t("email")}
              <input name="email" type="email" required maxLength={254} autoComplete="email" className={input} />
            </label>
            <label className={label}>
              {t("phone")}
              <input name="phone" type="tel" required minLength={7} maxLength={25} autoComplete="tel" className={input} />
            </label>
          </div>
        </Step>

        <Step number={2} title={t("stayTitle")}>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>
              {t("property")}
              <input name="property" required maxLength={160} placeholder={t("propertyPlaceholder")} className={input}
                list={options.propertySuggestions.length ? "property-suggestions" : undefined} autoComplete="off" />
              {options.propertySuggestions.length > 0 && (
                <datalist id="property-suggestions">
                  {options.propertySuggestions.map((name) => <option key={name} value={name} />)}
                </datalist>
              )}
            </label>
            <label className={`${label} sm:col-span-2`}>
              {t("address")}
              <input name="address" required maxLength={300} autoComplete="street-address" className={input} />
            </label>
            <label className={label}>
              {t("arrivalDate")}
              <input name="arrival" type="date" required min={today} value={arrival} onChange={(e) => setArrival(e.target.value)} className={input} />
            </label>
            <label className={label}>
              {t("arrivalTime")}
              <input name="arrivalTime" type="time" className={input} />
            </label>
            <label className={label}>
              {t("departureDate")}
              <input
                name="departure"
                type="date"
                required
                min={arrival || today}
                value={departure}
                onChange={(e) => setDeparture(e.target.value)}
                className={input}
              />
            </label>
            <label className={label}>
              {t("guests")}
              <input name="guests" type="number" min={1} max={30} defaultValue={2} className={input} />
            </label>
            <label className={`${label} sm:col-span-2`}>
              {t("accessNotes")}
              <textarea name="notes" rows={3} maxLength={1000} placeholder={t("accessPlaceholder")} className={input} />
            </label>
          </div>
        </Step>

        <Step number={3} title={t("scheduleTitle")}>
          <p className="-mt-1 mb-5 text-sm text-ocean-900/65">{t("scheduleRule", { hours: options.minLeadHours })}</p>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className={label}>
              {t("deliveryDate")}
              <input
                name="deliveryDate"
                type="date"
                required
                disabled={!arrival || !departure}
                min={deliveryMin}
                max={departure || undefined}
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className={input}
              />
            </label>
            <fieldset className="sm:col-span-2">
              <legend className={label}>{t("slot")}</legend>
              {deliveryDate && slots.length === 0 ? (
                <p className="mt-2 rounded-xl bg-shell-100 px-4 py-3 text-sm text-ocean-900/70">
                  {options.blackoutDates.includes(deliveryDate) ? t("dateBlocked") : t("noSlots")}
                </p>
              ) : !deliveryDate ? (
                <p className="mt-2 text-sm text-ocean-900/55">{t("pickDatesFirst")}</p>
              ) : (
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {slots.map((slot) => (
                    <label
                      key={slot.id}
                      className="flex cursor-pointer items-center gap-3 rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-sm has-[:checked]:border-lagoon-500 has-[:checked]:bg-lagoon-100/60"
                    >
                      <input
                        type="radio"
                        name="slot"
                        value={slot.id}
                        required
                        checked={selectedSlot === slot.id}
                        onChange={() => setSlotId(slot.id)}
                        className="accent-lagoon-600"
                      />
                      <span>
                        {slot.label[locale]}
                        <span className="block text-xs text-ocean-900/55">
                          {slot.startTime}–{slot.endTime}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          </div>
        </Step>

        <Step number={4} title={t("paymentTitle")}>
          {options.paymentMethods.length === 0 ? (
            <p className="rounded-2xl bg-shell-100 p-5 text-sm text-ocean-900/80">{t("noPaymentMethods")}</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {options.paymentMethods.map((method) => (
                <label
                  key={method}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-sm has-[:checked]:border-lagoon-500 has-[:checked]:bg-lagoon-100/60"
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={method}
                    required
                    checked={paymentMethod === method}
                    onChange={() => setPaymentMethod(method)}
                    className="mt-0.5 accent-lagoon-600"
                  />
                  <span>
                    <span className="font-semibold">{t(`methods.${method}.title`)}</span>
                    <span className="block text-xs text-ocean-900/60">{t(`methods.${method}.text`)}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {paymentMethod === "bank_transfer" && (
            <fieldset className="mt-4">
              <legend className={label}>{t("proofChannel")}</legend>
              <div className="mt-2 flex gap-4 text-sm">
                {(["whatsapp", "email"] as const).map((channel) => (
                  <label key={channel} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="proofChannel"
                      checked={proofChannel === channel}
                      onChange={() => setProofChannel(channel)}
                      className="accent-lagoon-600"
                    />
                    {t(`proofChannels.${channel}`)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="mt-5 block text-sm font-medium text-ocean-950">
            {t("coupon")}
            <input
              name="coupon"
              maxLength={30}
              autoComplete="off"
              placeholder={t("couponPlaceholder")}
              className={`${input} uppercase sm:max-w-xs`}
            />
            <span className="mt-1 block text-xs font-normal text-ocean-900/55">{t("couponNote")}</span>
          </label>
          <label className="mt-5 flex items-start gap-3 text-sm text-ocean-950">
            <input type="checkbox" name="privacy" required className="mt-0.5 size-4 accent-lagoon-600" />
            {t("privacyConsent")}
          </label>
        </Step>
      </div>

      <Summary lines={lines} title={t("summary")}>
        {errorText && (
          <p role="alert" className="mt-5 rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600">
            {errorText}
          </p>
        )}
        <button
          type="submit"
          disabled={!canOrder || submitting}
          className="mt-6 w-full rounded-full bg-ocean-900 px-6 py-3.5 text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? t("submitting") : paymentMethod === "mercadopago" ? t("submitPay") : t("submitReal")}
        </button>
        <p className="mt-3 text-center text-xs text-ocean-900/55">{t("submitRealNote")}</p>
      </Summary>
    </form>
  );
}

function Summary({ lines, title, children }: { lines: ResolvedLine[]; title: string; children: ReactNode }) {
  const t = useTranslations("Checkout");
  const locale = useLocale() as Locale;
  const price = usePrice();
  const { demo, deliveryFeeCents } = useStoreContext();
  const subtotal = subtotalCents(lines);
  const money = (cents: number) => price(cents).text;

  return (
    <aside aria-label={title}>
      <div className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 lg:sticky lg:top-24">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-xl font-medium">{title}</h2>
          <Link href="/carrito" className="text-xs font-semibold text-lagoon-600 hover:underline">
            {t("editPantry")}
          </Link>
        </div>
        <ul className="mt-5 max-h-72 space-y-3 overflow-y-auto pr-1">
          {lines.map((line) => (
            <li key={line.itemId} className="flex items-center gap-3 text-sm">
              <div className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-shell-100">
                <ProductPhoto src={line.product.image} alt="" fallbackLabel={line.product.name[locale]} sizes="48px" />
              </div>
              <span className="min-w-0 flex-1 leading-snug">
                {line.product.name[locale]}
                <span className="block text-xs text-ocean-900/55">× {line.quantity}</span>
              </span>
              <span className="tabular-nums">{money(line.lineTotalCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-5 space-y-2 border-t border-ocean-900/10 pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-ocean-900/70">{t("subtotal")}</dt>
            <dd className="tabular-nums">{money(subtotal)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ocean-900/70">{t("deliveryFee")}</dt>
            <dd className="text-right text-ocean-900/60">{deliveryFeeCents === null ? t("deliveryPending") : money(deliveryFeeCents)}</dd>
          </div>
          <div className="flex justify-between border-t border-ocean-900/10 pt-3 text-base font-semibold">
            <dt>{demo ? t("demoTotal") : t("estimatedTotal")}</dt>
            <dd className="tabular-nums">{money(subtotal + (deliveryFeeCents ?? 0))}</dd>
          </div>
        </dl>
        {!demo && <p className="mt-2 text-xs text-ocean-900/55">{t("totalsNote")}</p>}
        {children}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Demostración (solo desarrollo): no envía ni guarda datos.
// ---------------------------------------------------------------------------

const DEMO_SLOTS = ["morning", "midday", "afternoon"] as const;

function DemoCheckout({ lines }: { lines: ResolvedLine[] }) {
  const t = useTranslations("Checkout");
  const locale = useLocale() as Locale;
  const now = useNow();
  const today = now ? cancunDate(now) : "";
  const [done, setDone] = useState<ResolvedLine[] | null>(null);

  useEffect(() => {
    if (done) window.scrollTo({ top: 0 });
  }, [done]);

  if (done) {
    return (
      <div role="status" className="mx-auto max-w-2xl rounded-3xl bg-white p-8 ring-1 ring-ocean-900/10 sm:p-12">
        <p className="inline-block rounded bg-mango-400/25 px-2 py-1 text-xs font-bold uppercase tracking-wider">{t("doneBadge")}</p>
        <h2 className="mt-3 font-display text-3xl font-medium tracking-tight">{t("doneTitle")}</h2>
        <p className="mt-3 leading-relaxed text-ocean-900/75">{t("doneText")}</p>
        <ul className="mt-6 space-y-1.5 rounded-2xl bg-shell-100 p-5 text-sm">
          {done.map((line) => (
            <li key={line.itemId}>
              {line.quantity} × {line.product.name[locale]}
            </li>
          ))}
        </ul>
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

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault(); // Demostración: no se envía nada.
        setDone(lines);
        clearCart();
      }}
      className="grid gap-8 lg:grid-cols-[1fr_380px] lg:gap-12"
    >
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
        <Step number={2} title={t("scheduleTitle")}>
          <label className={label}>
            {t("deliveryDate")}
            <input name="deliveryDate" type="date" required min={today} className={input} />
          </label>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {DEMO_SLOTS.map((slot, index) => (
              <label key={slot} className="flex items-center gap-3 rounded-xl border border-ocean-900/15 bg-white px-4 py-3 text-sm">
                <input type="radio" name="slot" value={slot} required defaultChecked={index === 0} className="accent-lagoon-600" />
                {t(`slots.${slot}`)}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-ocean-900/55">{t("slotsDemo")}</p>
        </Step>
        <Step number={3} title={t("paymentTitle")}>
          <div className="rounded-2xl border border-dashed border-ocean-900/25 bg-shell-100 p-5 text-sm leading-relaxed text-ocean-900/80">
            {t("paymentDemo")}
          </div>
          <label className="mt-5 flex items-start gap-3 text-sm text-ocean-950">
            <input type="checkbox" required className="mt-0.5 size-4 accent-lagoon-600" />
            {t("acknowledge")}
          </label>
        </Step>
      </div>
      <Summary lines={lines} title={t("summary")}>
        <button
          type="submit"
          className="mt-6 w-full rounded-full bg-ocean-900 px-6 py-3.5 text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800"
        >
          {t("submit")}
        </button>
        <p className="mt-3 text-center text-xs text-ocean-900/55">{t("submitNote")}</p>
      </Summary>
    </form>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 sm:p-8">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true" className="mb-5 flex items-center gap-3">
        <span className="grid size-8 place-items-center rounded-full bg-ocean-900 text-sm font-semibold text-shell-50">{number}</span>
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
