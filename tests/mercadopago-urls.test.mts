import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { mercadoPagoNotificationUrl, mercadoPagoReturnUrl, paymentSiteUrl } from "../src/lib/payments/callback-urls";

const BRANCH = "vacation-pantry-git-preview-pruebas-nexumpos.vercel.app";

describe("URLs de Mercado Pago", () => {
  it("usa NEXT_PUBLIC_SITE_URL sin barra final", () => {
    assert.equal(paymentSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://vacation-pantry.vercel.app/" }), "https://vacation-pantry.vercel.app");
  });

  it("en Preview sin NEXT_PUBLIC_SITE_URL usa la URL de la rama, no localhost", () => {
    assert.equal(paymentSiteUrl({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH }), `https://${BRANCH}`);
    assert.equal(paymentSiteUrl({}), "http://localhost:3000");
  });

  it("Production: notificación sin parámetro de bypass aunque exista el secreto", () => {
    const url = mercadoPagoNotificationUrl({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_SITE_URL: "https://vacation-pantry.vercel.app",
      VERCEL_AUTOMATION_BYPASS_SECRET: "s3cret",
    });
    assert.equal(url, "https://vacation-pantry.vercel.app/api/webhooks/mercadopago");
  });

  it("Preview: notificación con bypass de Vercel y regreso a la rama", () => {
    const env = { VERCEL_ENV: "preview", NEXT_PUBLIC_SITE_URL: `https://${BRANCH}`, VERCEL_AUTOMATION_BYPASS_SECRET: "a b&c" };
    const url = new URL(mercadoPagoNotificationUrl(env));
    assert.equal(url.origin + url.pathname, `https://${BRANCH}/api/webhooks/mercadopago`);
    assert.equal(url.searchParams.get("x-vercel-protection-bypass"), "a b&c");
    assert.equal(mercadoPagoReturnUrl("/es/pedido/VP-1?t=x", env), `https://${BRANCH}/es/pedido/VP-1?t=x`);
  });

  it("redirige siempre a init_point", () => {
    const source = readFileSync(new URL("../src/lib/payments/mercadopago.ts", import.meta.url), "utf8");
    assert.match(source, /redirectUrl: preference\.init_point/);
    assert.doesNotMatch(source, /preference\.sandbox_init_point/);
  });
});
