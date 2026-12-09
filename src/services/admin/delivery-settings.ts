/**
 * Horarios de entrega, días bloqueados y métodos de pago. Solo existen en
 * modo Supabase (la demostración usa horarios fijos de ejemplo).
 */
import { afterWrite, isSupabaseMode, unwrap } from "./mode";
import {
  addBlackoutRemote,
  createSlotRemote,
  getDeliverySettingsRemote,
  removeBlackoutRemote,
  setProviderRemote,
  setSlotActiveRemote,
  type DeliverySettings,
  type SlotInput,
} from "./remote/delivery-settings";
import type { ServiceResult } from "./types";

export type { DeliverySettings, SlotInput } from "./remote/delivery-settings";

const demoOnly: ServiceResult = { ok: false, code: "unavailable" };

export async function getDeliverySettings(): Promise<DeliverySettings | null> {
  return isSupabaseMode() ? unwrap(await getDeliverySettingsRemote()) : null;
}

export async function createSlot(input: SlotInput): Promise<ServiceResult> {
  return isSupabaseMode() ? afterWrite(await createSlotRemote(input)) : demoOnly;
}

export async function setSlotActive(slotId: string, isActive: boolean): Promise<ServiceResult> {
  return isSupabaseMode() ? afterWrite(await setSlotActiveRemote(slotId, isActive)) : demoOnly;
}

export async function addBlackout(date: string, reasonEs: string, reasonEn: string): Promise<ServiceResult> {
  return isSupabaseMode() ? afterWrite(await addBlackoutRemote(date, reasonEs, reasonEn)) : demoOnly;
}

export async function removeBlackout(date: string): Promise<ServiceResult> {
  return isSupabaseMode() ? afterWrite(await removeBlackoutRemote(date)) : demoOnly;
}

export async function setProvider(code: string, isEnabled: boolean, environment: string | null): Promise<ServiceResult> {
  return isSupabaseMode() ? afterWrite(await setProviderRemote(code, isEnabled, environment)) : demoOnly;
}
