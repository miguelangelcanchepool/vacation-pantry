import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAccessLinkMessage } from "../src/lib/email/access-link-message";

// access-link-email.ts importa "server-only"; sus funciones puras se prueban
// cargando el módulo con ese import neutralizado (ver register.mjs).
const { readSmtpConfig, classifySmtpError } = await import("../src/lib/email/access-link-email");

const BASE = {
  INVITE_EMAIL_ENABLED: "true",
  GMAIL_SMTP_USER: "equipo@example.com",
  GMAIL_SMTP_APP_PASSWORD: "abcd efgh ijkl mnop",
} as unknown as NodeJS.ProcessEnv;

describe("configuración SMTP", () => {
  it("apagado sin INVITE_EMAIL_ENABLED=true", () => {
    assert.equal(readSmtpConfig({ ...BASE, INVITE_EMAIL_ENABLED: "" } as NodeJS.ProcessEnv), null);
    assert.equal(readSmtpConfig({ ...BASE, INVITE_EMAIL_ENABLED: "1" } as NodeJS.ProcessEnv), null);
  });
  it("apagado si falta usuario o contraseña", () => {
    assert.equal(readSmtpConfig({ ...BASE, GMAIL_SMTP_USER: "" } as NodeJS.ProcessEnv), null);
    assert.equal(readSmtpConfig({ ...BASE, GMAIL_SMTP_APP_PASSWORD: " " } as NodeJS.ProcessEnv), null);
  });
  it("Gmail por defecto: 465 con TLS, sin espacios en la contraseña", () => {
    const config = readSmtpConfig(BASE);
    assert.ok(config);
    assert.equal(config.host, "smtp.gmail.com");
    assert.equal(config.port, 465);
    assert.equal(config.secure, true);
    assert.equal(config.pass, "abcdefghijklmnop");
    assert.equal(config.from, "Vacation Pantry <equipo@example.com>");
  });
  it("587 usa STARTTLS; puerto inválido apaga el envío", () => {
    assert.equal(readSmtpConfig({ ...BASE, INVITE_SMTP_PORT: "587" } as NodeJS.ProcessEnv)?.secure, false);
    assert.equal(readSmtpConfig({ ...BASE, INVITE_SMTP_PORT: "abc" } as NodeJS.ProcessEnv), null);
  });
  it("los errores se reducen a códigos sin datos", () => {
    assert.equal(classifySmtpError({ code: "EAUTH", response: "535 secreto" }), "auth_failed");
    assert.equal(classifySmtpError({ code: "ETIMEDOUT" }), "timeout");
    assert.equal(classifySmtpError({ code: "ESOCKET" }), "connection_failed");
    assert.equal(classifySmtpError(new Error("x")), "send_failed");
  });
});

describe("mensaje del correo", () => {
  const input = {
    to: "ana@example.com",
    fullName: "Ana <b>",
    url: "https://tienda.example.com/es/admin/acceso#" + "a".repeat(64),
    expiresAt: "2026-12-11T18:00:00Z",
    kind: "invitation" as const,
    roleLabel: "Operador",
    locale: "es" as const,
  };
  it("incluye enlace, rol, vencimiento y un solo uso", () => {
    const message = buildAccessLinkMessage(input);
    assert.match(message.subject, /Invitación/);
    assert.ok(message.text.includes(input.url));
    assert.match(message.text, /Operador/);
    assert.match(message.text, /un solo uso/);
    assert.match(message.text, /2026/);
  });
  it("escapa HTML y no carga recursos remotos", () => {
    const message = buildAccessLinkMessage(input);
    assert.ok(message.html.includes("Ana &lt;b&gt;"));
    assert.ok(!/<img|<script|src=/i.test(message.html));
  });
  it("restablecimiento en inglés", () => {
    const message = buildAccessLinkMessage({ ...input, kind: "reset", roleLabel: null, locale: "en" });
    assert.match(message.subject, /Reset/);
    assert.match(message.text, /single-use/);
  });
});
