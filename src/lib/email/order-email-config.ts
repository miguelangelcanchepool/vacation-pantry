/** Configuración SMTP del correo de confirmación de pedidos (ver .env.example). */

export type SmtpConfig = { host: string; port: number; secure: boolean; user: string; pass: string; from: string };

const DEFAULT_HOST = "smtp.gmail.com";
const DEFAULT_PORT = 465;

/** Configuración desde el entorno, o null si el envío está apagado o incompleto. */
export function readOrderEmailConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  if (env.ORDER_EMAIL_ENABLED?.trim() !== "true") return null;
  const user = env.GMAIL_SMTP_USER?.trim() ?? "";
  // Google muestra la contraseña de aplicación en grupos de 4 con espacios.
  const pass = (env.GMAIL_SMTP_APP_PASSWORD ?? "").replace(/\s+/g, "");
  const from = env.ORDER_EMAIL_FROM?.trim() || (user ? `Vacation Pantry <${user}>` : "");
  if (!user || !pass || !from) return null;
  const port = Number(env.ORDER_SMTP_PORT?.trim() || DEFAULT_PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const host = env.ORDER_SMTP_HOST?.trim() || DEFAULT_HOST;
  return { host, port, secure: port === 465, user, pass, from };
}
