/**
 * Capa de servicios del portal administrativo.
 *
 * La interfaz SOLO importa desde aquí. Hoy cada servicio usa la base en
 * memoria de la demostración (`_demo/`); al conectar Supabase se reemplaza la
 * implementación manteniendo estas firmas.
 */
export * as dashboardService from "./dashboard";
export * as ordersService from "./orders";
export * as paymentsService from "./payments";
export * as substitutionsService from "./substitutions";
export * as deliveriesService from "./deliveries";
export * as catalogService from "./catalog";
export * as couponsService from "./coupons";
export * as peopleService from "./people";
export * as settingsService from "./settings";
export * as usersService from "./users";
export * as auditService from "./audit";
export * as reportsService from "./reports";
export type * from "./types";
export { useServiceQuery, useServiceAction, getDemoDbVersion, subscribeDemoDb } from "./hooks";
export type { ActionError } from "./hooks";
export { configureServiceMode, isSupabaseMode } from "./mode";
export type { DashboardAlert, DashboardData, LiveOverview } from "./dashboard";
export type { OrderDetail, OrderSummary } from "./orders";
export type { PaymentRow, PaymentWhatsApp } from "./payments";
export type { SubstitutionRow } from "./substitutions";
export type { DeliveryRow } from "./deliveries";
export type { CatalogOptions, CategoryInput, CategoryRow, ImageUpload, ImportRowResult, ImportSummary, ProductInput, ProductRow } from "./catalog";
export * as catalogImages from "./catalog-images";
export type { CouponRow } from "./coupons";
export type { CustomerRow, DirectoryRow } from "./people";
export type {
  ExchangeRateRow,
  ProductTaxRow,
  ProductTaxUpdate,
  StoreSettingsPatch,
  StoreSettingsView,
  TaxProfileInput,
  TaxProfileRow,
  TaxProfileUpdate,
  TaxRateInput,
  TaxRateRow,
} from "./settings";
export type { AuditRow } from "./audit";
export * as deliverySettingsService from "./delivery-settings";
