import { createHash } from "node:crypto";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/**
 * Host de Supabase Storage para las fotos del catálogo (V2 12.4, cambio de
 * configuración aprobado). Se toma de la URL pública del proyecto.
 */
function supabaseStoragePattern() {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!raw) return [];
  const url = new URL(raw);
  return [
    {
      protocol: url.protocol.replace(":", "") as "https" | "http",
      hostname: url.hostname,
      pathname: "/storage/v1/object/public/catalog/**",
    },
  ];
}

/**
 * Diagnóstico de las variables públicas de Supabase en los builds de Vercel.
 * Solo imprime datos no secretos (la llave publicable ya viaja en el JS del
 * navegador): host de la URL, tipo y longitud de la llave, si trae comillas o
 * espacios, y un resumen SHA-256 corto para compararla sin mostrarla.
 */
function logSupabasePublicEnvFingerprint() {
  if (process.env.VERCEL !== "1") return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const kind = key.trim().startsWith("sb_publishable_")
    ? "sb_publishable_"
    : key.trim().startsWith("sb_secret_")
      ? "sb_secret_ (incorrecta: es la secreta)"
      : key.trim().startsWith("eyJ")
        ? "JWT heredada"
        : key
          ? "formato desconocido"
          : "vacía";
  let host = "inválida";
  try {
    host = new URL(url.trim()).host + new URL(url.trim()).pathname.replace(/^\/$/, "");
  } catch {}
  console.log(
    `[supabase-env] url=${host} llave=${kind} longitud=${key.length} ` +
      `espacios/comillas=${/^\s|\s$|["']/.test(key)} ` +
      `sha256=${createHash("sha256").update(key.trim()).digest("hex").slice(0, 12)}`,
  );
  // Un valor pegado como «NOMBRE=valor» (línea completa de .env) es inválido.
  const pasted = Object.entries(process.env)
    .filter(([name, value]) => value?.trimStart().startsWith(`${name}=`))
    .map(([name]) => name);
  const secret = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";
  console.log(
    `[supabase-env] ADMIN_DATA_SOURCE=${JSON.stringify(process.env.ADMIN_DATA_SOURCE ?? null)} ` +
      `SUPABASE_SECRET_KEY definida=${secret !== ""} empieza_con_sb_secret_=${secret.startsWith("sb_secret_")} ` +
      `valores_con_NOMBRE=: ${pasted.join(",") || "ninguno"}`,
  );
}
logSupabasePublicEnvFingerprint();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      // Fotografías provisionales de Unsplash (ver src/content/images.ts).
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/photo-**",
      },
      ...supabaseStoragePattern(),
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Encabezados de seguridad. La política CSP completa (con nonce para los
  // scripts de Next) queda pendiente: se definirá al activar Mercado Pago.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          // Solo tiene efecto en HTTPS (el navegador lo ignora en localhost).
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      {
        // Portal y enlace privado del pedido: nunca en buscadores.
        source: "/:locale(es|en)/:section(admin|pedido)/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
