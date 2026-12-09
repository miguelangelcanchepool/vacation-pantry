/**
 * ¿Es el despliegue de producción? Vercel fija VERCEL_ENV=production solo en
 * el dominio de producción (no en vistas previas). Fuera de Vercel se puede
 * declarar con APP_ENV=production.
 */
export function isProductionDeployment(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.APP_ENV?.trim().toLowerCase() === "production";
}
