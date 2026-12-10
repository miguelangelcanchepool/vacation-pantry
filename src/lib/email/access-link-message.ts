/**
 * Texto del correo de invitación o restablecimiento (español o inglés).
 * Sin imágenes remotas, píxeles de rastreo ni enlaces de terceros: solo el
 * enlace de acceso, que lleva el token en el fragmento (#).
 */
export type AccessLinkMessageInput = {
  to: string;
  fullName: string;
  url: string;
  expiresAt: string;
  kind: "invitation" | "reset";
  roleLabel: string | null;
  locale: "es" | "en";
};

export type AccessLinkMessage = { subject: string; text: string; html: string };

/** Nombre del rol en el idioma del correo. */
export const EMAIL_ROLE_LABELS = {
  es: { admin: "Administrador", manager: "Encargado", operator: "Operador" },
  en: { admin: "Administrator", manager: "Manager", operator: "Operator" },
} as const;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

function formatExpiry(iso: string, locale: "es" | "en"): string {
  return new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Cancun",
  }).format(new Date(iso));
}

const COPY = {
  es: {
    invitation: {
      subject: "Invitación al portal de Vacation Pantry",
      intro: (role: string | null) => `Te invitaron al portal administrativo de Vacation Pantry${role ? ` con el rol ${role}` : ""}.`,
      action: "Define tu contraseña aquí:",
      button: "Definir mi contraseña",
    },
    reset: {
      subject: "Restablece tu acceso a Vacation Pantry",
      intro: () => "El Owner restableció tu acceso al portal administrativo de Vacation Pantry.",
      action: "Define una contraseña nueva aquí:",
      button: "Definir contraseña nueva",
    },
    greeting: (name: string) => `Hola, ${name}:`,
    rules: (date: string) => `El enlace es personal, de un solo uso y vence el ${date} (hora de Cancún).`,
    mfa: "Después de iniciar sesión registrarás la verificación en dos pasos con una app de autenticación.",
    ignore: "Si no esperabas este correo, ignóralo: sin el enlace nadie puede usar la cuenta.",
  },
  en: {
    invitation: {
      subject: "Invitation to the Vacation Pantry portal",
      intro: (role: string | null) => `You were invited to the Vacation Pantry admin portal${role ? ` as ${role}` : ""}.`,
      action: "Set your password here:",
      button: "Set my password",
    },
    reset: {
      subject: "Reset your Vacation Pantry access",
      intro: () => "The Owner reset your access to the Vacation Pantry admin portal.",
      action: "Set a new password here:",
      button: "Set new password",
    },
    greeting: (name: string) => `Hi ${name},`,
    rules: (date: string) => `The link is personal, single-use and expires on ${date} (Cancún time).`,
    mfa: "After signing in you will set up two-step verification with an authenticator app.",
    ignore: "If you were not expecting this email, ignore it: without the link nobody can use the account.",
  },
} as const;

export function buildAccessLinkMessage(input: AccessLinkMessageInput): AccessLinkMessage {
  const copy = COPY[input.locale];
  const variant = copy[input.kind];
  const date = formatExpiry(input.expiresAt, input.locale);
  const lines = [
    copy.greeting(input.fullName),
    "",
    variant.intro(input.roleLabel),
    variant.action,
    input.url,
    "",
    copy.rules(date),
    copy.mfa,
    "",
    copy.ignore,
    "",
    "Vacation Pantry",
  ];
  const safeUrl = escapeHtml(input.url);
  const html = `<!doctype html><html lang="${input.locale}"><body style="font-family:Arial,Helvetica,sans-serif;color:#04202f;line-height:1.5">
<p>${escapeHtml(copy.greeting(input.fullName))}</p>
<p>${escapeHtml(variant.intro(input.roleLabel))}</p>
<p><a href="${safeUrl}" style="display:inline-block;background:#0e7c86;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none">${escapeHtml(variant.button)}</a></p>
<p style="font-size:13px;color:#4a5a63">${escapeHtml(variant.action)}<br><span style="word-break:break-all">${safeUrl}</span></p>
<p style="font-size:13px;color:#4a5a63">${escapeHtml(copy.rules(date))}<br>${escapeHtml(copy.mfa)}</p>
<p style="font-size:12px;color:#7a8a93">${escapeHtml(copy.ignore)}</p>
<p>Vacation Pantry</p>
</body></html>`;
  return { subject: variant.subject, text: lines.join("\n"), html };
}
