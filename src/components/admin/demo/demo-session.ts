"use client";

/**
 * Sesión del portal en MODO DEMOSTRACIÓN (sin Supabase Auth).
 *
 * - `role`: rol simulado (Owner / Admin). Se recuerda solo en esta pestaña
 *   (sessionStorage) para poder alternar y comparar permisos.
 * - `changes`: cambios TEMPORALES hechos en pantalla. Viven solo en memoria:
 *   no se guardan en ninguna base de datos y se pierden al recargar.
 *   `resetVersion` aumenta al descartarlos, para que cada módulo vuelva a sus
 *   datos de demostración originales.
 *
 * Al conectar Supabase Auth, el rol saldrá de la sesión real del servidor y
 * este archivo dejará de usarse.
 */
import { useSyncExternalStore } from "react";
import { isAdminRole, type AdminRole } from "@/lib/admin/permissions";

export type DemoChange = { id: number; label: string; at: number };

type DemoState = {
  role: AdminRole;
  changes: readonly DemoChange[];
  resetVersion: number;
};

const ROLE_KEY = "vp-admin-demo-role";
const DEFAULT_ROLE: AdminRole = "admin";
const SERVER_STATE: DemoState = { role: DEFAULT_ROLE, changes: [], resetVersion: 0 };

let state: DemoState | null = null;
let nextChangeId = 1;
const listeners = new Set<() => void>();

function readInitialRole(): AdminRole {
  try {
    const stored = window.sessionStorage.getItem(ROLE_KEY);
    return isAdminRole(stored) ? stored : DEFAULT_ROLE;
  } catch {
    return DEFAULT_ROLE;
  }
}

function getState(): DemoState {
  if (state === null) state = { ...SERVER_STATE, role: readInitialRole() };
  return state;
}

function setState(next: DemoState) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setDemoRole(role: AdminRole) {
  try {
    window.sessionStorage.setItem(ROLE_KEY, role);
  } catch {
    // sessionStorage no disponible: el rol dura hasta recargar.
  }
  setState({ ...getState(), role });
}

/** Registra un cambio temporal (solo en memoria) para mostrarlo en el aviso. */
export function recordDemoChange(label: string) {
  const current = getState();
  setState({
    ...current,
    changes: [...current.changes, { id: nextChangeId++, label, at: Date.now() }],
  });
}

/** Descarta los cambios temporales y avisa a los módulos que vuelvan a sus datos originales. */
export function discardDemoChanges() {
  const current = getState();
  setState({ ...current, changes: [], resetVersion: current.resetVersion + 1 });
}

export function useDemoSession(): DemoState {
  return useSyncExternalStore(subscribe, getState, () => SERVER_STATE);
}

/** Lectura fuera de React (capa de servicios de demostración). */
export function getDemoSessionSnapshot(): DemoState {
  return typeof window === "undefined" ? SERVER_STATE : getState();
}
