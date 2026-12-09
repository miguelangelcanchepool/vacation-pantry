// Vacation Pantry · revisión previa a producción.
//
//   npm run check:production
//
// Revisa variables de entorno y el estado de la base (con la llave secreta,
// solo lectura). Nunca imprime valores secretos: solo si existen y su forma.
// Sale con código 1 si hay bloqueos (✖); los avisos (⚠) no bloquean.
import { createClient } from "@supabase/supabase-js";

const env = process.env;
const results = [];
const pass = (text) => results.push(["✔", text]);
const warn = (text) => results.push(["⚠", text]);
const fail = (text) => results.push(["✖", text]);
const check = (ok, good, bad, level = fail) => (ok ? pass(good) : level(bad));
const isDemoCode = (code) => /^DEMO[_-]/i.test(String(code ?? ""));

// ── Variables ──────────────────────────────────────────────────────────────
const siteUrl = env.NEXT_PUBLIC_SITE_URL?.trim() ?? "";
check(/^https:\/\/[^/]+$/.test(siteUrl), "NEXT_PUBLIC_SITE_URL usa https", "NEXT_PUBLIC_SITE_URL debe ser https://dominio (sin barra final)");
const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const publishable = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const secretKey = env.SUPABASE_SECRET_KEY?.trim();
check(Boolean(url && publishable), "Supabase: URL y llave publicable", "Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
check(Boolean(secretKey?.startsWith("sb_secret_")), "SUPABASE_SECRET_KEY presente (formato sb_secret_)", "SUPABASE_SECRET_KEY ausente o con formato inesperado");
check(!secretKey || secretKey !== publishable, "La llave secreta no es la publicable", "SUPABASE_SECRET_KEY es igual a la publicable");
const publicSecret = Object.keys(env).filter((key) => key.startsWith("NEXT_PUBLIC_") && /SECRET|SERVICE|TOKEN/i.test(key));
check(publicSecret.length === 0, "Ningún secreto con prefijo NEXT_PUBLIC_", `Variables públicas con nombre de secreto: ${publicSecret.join(", ")}`);
check(env.ADMIN_DATA_SOURCE?.trim() === "supabase", "ADMIN_DATA_SOURCE=supabase", "ADMIN_DATA_SOURCE debe ser supabase (si no, el portal responde 404)");
check((env.CRON_SECRET?.trim().length ?? 0) >= 32, "CRON_SECRET con al menos 32 caracteres", "CRON_SECRET ausente o corto: las tareas automáticas no corren");
const mp = ["MERCADOPAGO_ACCESS_TOKEN", "MERCADOPAGO_WEBHOOK_SECRET"].filter((key) => env[key]?.trim());
if (mp.length === 0) warn("Mercado Pago sin credenciales: solo transferencia bancaria (ver docs/MERCADO_PAGO.md)");
else check(mp.length === 2, "Mercado Pago: credenciales completas", "Mercado Pago: falta ACCESS_TOKEN o WEBHOOK_SECRET");
if (mp.length === 2 && env.MERCADOPAGO_ENVIRONMENT?.trim() !== "production") warn("MERCADOPAGO_ENVIRONMENT no es production (pagos de prueba)");

// ── Base de datos ──────────────────────────────────────────────────────────
if (url && secretKey) {
  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const read = async (label, query) => {
    const { data, error } = await query;
    if (error) {
      fail(`${label}: no se pudo leer (${error.code ?? "error"})`);
      return null;
    }
    return data;
  };

  // Migración 1900: la función existe si responde con error de validación.
  const probe = await db.rpc("store_log_job_run", { p_job: "X", p_result: {} });
  check(probe.error?.code !== "PGRST202", "Migración 1900 aplicada", "Migración 1900 (MFA en la base, tareas, conciliación) sin aplicar");

  const slots = await read("Horarios", db.from("delivery_slots").select("code, is_active").is("deleted_at", null));
  if (slots) check(slots.some((slot) => slot.is_active), `Horarios activos: ${slots.filter((slot) => slot.is_active).length}`, "No hay horarios de entrega activos");

  const providers = await read("Métodos de pago", db.from("payment_providers").select("code, is_enabled, environment"));
  if (providers) {
    const enabled = providers.filter((row) => row.is_enabled);
    check(enabled.length > 0, `Métodos de pago habilitados: ${enabled.map((row) => row.code).join(", ")}`, "No hay métodos de pago habilitados");
    const mpRow = providers.find((row) => row.code === "mercadopago");
    if (mpRow?.is_enabled && mp.length < 2) fail("Mercado Pago habilitado en la base sin credenciales en el servidor");
    if (mpRow?.is_enabled && mpRow.environment !== (env.MERCADOPAGO_ENVIRONMENT?.trim() || "sandbox")) {
      fail("El entorno de Mercado Pago en la base no coincide con MERCADOPAGO_ENVIRONMENT");
    }
  }

  const settings = await read(
    "Configuración",
    db.from("store_settings").select("bank_transfer_instructions_es, bank_transfer_instructions_en, transfer_whatsapp_number, delivery_fee_tax_profile_id, unpaid_order_expiry_hours, substitution_response_hours").eq("id", 1).maybeSingle(),
  );
  if (settings && providers?.find((row) => row.code === "bank_transfer")?.is_enabled) {
    check(
      Boolean(settings.bank_transfer_instructions_es && settings.bank_transfer_instructions_en && settings.transfer_whatsapp_number),
      "Transferencia: instrucciones ES/EN y WhatsApp configurados",
      "Transferencia habilitada sin instrucciones ES/EN o sin WhatsApp",
    );
  }

  // Migración 2000 (módulo fiscal): tasas con vigencia y revisión por producto.
  const rates = await db.from("tax_profile_current_rates").select("tax_profile_id, ieps_quota_measure");
  const fiscal2000 = !rates.error;
  check(fiscal2000, "Migración 2000 (módulo fiscal) aplicada", "Migración 2000 (módulo fiscal) sin aplicar: el código nuevo la necesita antes del despliegue");
  const currentRate = new Map((rates.data ?? []).map((row) => [row.tax_profile_id, row]));
  const profiles = await read(
    "Perfiles fiscales",
    db.from("tax_profiles").select(fiscal2000 ? "id, code, is_active, validated_at" : "id, code, is_active"),
  );
  const sellableProfile = (profile) =>
    Boolean(profile?.is_active && !isDemoCode(profile.code) && (!fiscal2000 || currentRate.has(profile.id)));
  if (settings && profiles) {
    const feeProfile = profiles.find((row) => row.id === settings.delivery_fee_tax_profile_id);
    check(Boolean(feeProfile), "La tarifa de entrega tiene perfil fiscal", "La tarifa de entrega no tiene perfil fiscal (la base rechaza pedidos con tarifa)");
    if (feeProfile) {
      check(sellableProfile(feeProfile), `Perfil fiscal de la entrega listo (${feeProfile.code})`, `La tarifa de entrega usa ${feeProfile.code}: DEMO, inactivo o sin tasa vigente`);
      if (fiscal2000 && !feeProfile.validated_at) warn(`El perfil de la entrega (${feeProfile.code}) no está marcado como validado por el contador`);
    }
  }
  if (profiles) {
    const real = profiles.filter((row) => sellableProfile(row));
    check(real.length > 0, `Perfiles fiscales reales con tasa vigente: ${real.length}`, "No hay perfiles fiscales reales con tasa vigente (solo DEMO)");
  }

  const products = await read(
    "Productos",
    db
      .from("products")
      .select(`sku, is_active, availability, tax_profile_id, product_images(id)${fiscal2000 ? ", tax_review_status, ieps_measure_per_unit" : ""}`)
      .is("deleted_at", null),
  );
  if (products && profiles) {
    const live = products.filter((row) => row.is_active && row.availability !== "discontinued");
    const profileOf = (row) => profiles.find((profile) => profile.id === row.tax_profile_id);
    const blocked = live.filter((row) => {
      const profile = profileOf(row);
      if (!sellableProfile(profile)) return true;
      return currentRate.get(profile.id)?.ieps_quota_measure === "liter" && row.ieps_measure_per_unit == null;
    });
    check(live.length > 0, `Productos a la venta: ${live.length}`, "No hay productos activos");
    check(blocked.length === 0, "Todos los productos activos tienen un perfil fiscal listo", `${blocked.length} productos activos con perfil DEMO, inactivo, sin tasa vigente o sin litros (no se pueden vender)`);
    if (fiscal2000) {
      const pending = live.filter((row) => row.tax_review_status !== "validated");
      if (pending.length) warn(`${pending.length} productos activos con clasificación fiscal pendiente de validar`);
      const unvalidated = [...new Set(live.map(profileOf).filter((profile) => profile && !profile.validated_at).map((profile) => profile.code))];
      if (unvalidated.length) warn(`Perfiles en uso sin validación del contador: ${unvalidated.join(", ")}`);
    }
    const noPhoto = live.filter((row) => !row.product_images?.length);
    if (noPhoto.length) warn(`${noPhoto.length} productos activos sin fotografía`);
  }

  const villas = await read("Villas", db.from("partner_villas").select("id").eq("is_published", true).is("deleted_at", null));
  if (villas && villas.length === 0) warn("Sin villas publicadas: la sección de villas no aparece en el inicio");

  // Administradores: Owner activo y MFA inscrito.
  const admins = await read("Administradores", db.from("admin_users").select("id, is_active"));
  const roles = await read("Roles", db.from("user_roles").select("user_id, role_code"));
  if (admins && roles) {
    const active = admins.filter((row) => row.is_active);
    const owners = active.filter((row) => roles.some((role) => role.user_id === row.id && role.role_code === "owner"));
    check(owners.length > 0, `Owners activos: ${owners.length}`, "No hay ningún Owner activo");
    let withoutMfa = 0;
    for (const admin of active) {
      const { data, error } = await db.auth.admin.mfa.listFactors({ userId: admin.id });
      if (error) continue;
      if (!data.factors.some((factor) => factor.status === "verified")) withoutMfa += 1;
    }
    if (withoutMfa) warn(`${withoutMfa} administradores activos sin MFA inscrito (no podrán entrar al portal)`);
  }
}

for (const [mark, text] of results) console.log(`${mark} ${text}`);
const blockers = results.filter(([mark]) => mark === "✖").length;
console.log(`\n${blockers ? `${blockers} bloqueos` : "Sin bloqueos"} · ${results.filter(([mark]) => mark === "⚠").length} avisos`);
process.exit(blockers ? 1 : 0);
