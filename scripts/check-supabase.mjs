/**
 * Verifica la conexión con Supabase usando las variables de .env.local.
 *
 *   npm run supabase:check
 *
 * Solo LEE: consulta la configuración pública de Auth del proyecto
 * (GET /auth/v1/settings), que responde 200 únicamente si la URL y la llave
 * publicable son válidas. No crea tablas, no escribe datos y no imprime la llave.
 */
class CheckError extends Error {}

/** Detiene la verificación con un mensaje claro. */
function fail(message) {
  throw new CheckError(message);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url) fail("Falta NEXT_PUBLIC_SUPABASE_URL en .env.local.");
  if (!key) fail("Falta NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY en .env.local.");

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fail(`NEXT_PUBLIC_SUPABASE_URL no es una URL válida: ${url}`);
  }
  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".supabase.co")) {
    fail(`NEXT_PUBLIC_SUPABASE_URL debe ser https://<proyecto>.supabase.co (recibido: ${url}).`);
  }
  if (parsed.pathname !== "/" || url.endsWith("/")) {
    fail("NEXT_PUBLIC_SUPABASE_URL debe ir sin ruta ni barra final, p. ej. https://<proyecto>.supabase.co");
  }

  if (key.startsWith("sb_secret_")) {
    fail(
      "La llave es SECRETA (sb_secret_…). Nunca la pongas en una variable NEXT_PUBLIC_: " +
        "usa la llave publicable (sb_publishable_…). Revócala en Supabase si ya se expuso.",
    );
  }
  const keyKind = key.startsWith("sb_publishable_")
    ? "publicable (sb_publishable_…)"
    : key.startsWith("eyJ")
      ? "anon heredada (JWT)"
      : null;
  if (!keyKind) fail("La llave no parece una llave publicable de Supabase (debe empezar con sb_publishable_).");

  console.log(`Proyecto: ${parsed.hostname}`);
  console.log(`Llave:    ${keyKind}`);

  let response;
  try {
    response = await fetch(`${parsed.origin}/auth/v1/settings`, { headers: { apikey: key } });
  } catch (error) {
    fail(`No se pudo contactar a Supabase: ${error.message}`);
  }

  const body = await response.text();
  if (!response.ok) fail(`Supabase respondió HTTP ${response.status}: ${body.slice(0, 200)}`);

  console.log(`✓ Conexión verificada (HTTP ${response.status}): la URL y la llave publicable son válidas.`);
}

// Se usa process.exitCode (no process.exit): en Windows, salir de golpe tras un fetch hace fallar a Node.
try {
  await main();
} catch (error) {
  console.error(`✗ ${error instanceof CheckError ? error.message : error}`);
  process.exitCode = 1;
}
