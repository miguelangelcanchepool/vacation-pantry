"use client";

/**
 * Hooks de la interfaz para consumir la capa de servicios.
 *
 * `useServiceQuery` vuelve a consultar cuando cambian los datos (una
 * operación temporal en demo o una escritura real en Supabase), el rol
 * simulado o se descartan los cambios. Mantiene el último resultado mientras
 * recarga para que la pantalla no parpadee. Si la consulta falla (sesión
 * vencida, base no disponible, sin permiso), devuelve `error`.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { getDemoDbVersion, subscribeDemoDb } from "./_demo/db";
import { getRemoteVersion, ServiceQueryError, subscribeRemote } from "./mode";
import type { ServiceResult } from "./types";

export { getDemoDbVersion, subscribeDemoDb };

export type ActionError = Extract<ServiceResult, { ok: false }>;

function toActionError(reason: unknown): ActionError {
  return reason instanceof ServiceQueryError ? { ok: false, code: reason.code } : { ok: false, code: "unavailable" };
}

export function useServiceQuery<T>(
  query: () => Promise<T>,
  key = "",
): { data: T | undefined; loading: boolean; error: ActionError | null } {
  const { role, resetVersion } = useDemoSession();
  const version = useSyncExternalStore(subscribeDemoDb, getDemoDbVersion, () => 0);
  const remoteVersion = useSyncExternalStore(subscribeRemote, getRemoteVersion, () => 0);
  const [state, setState] = useState<{ data: T | undefined; error: ActionError | null; stamp: string | null }>({
    data: undefined,
    error: null,
    stamp: null,
  });
  const stamp = `${role}|${resetVersion}|${version}|${remoteVersion}|${key}`;

  useEffect(() => {
    let alive = true;
    query().then(
      (data) => {
        if (alive) setState({ data, error: null, stamp });
      },
      (reason: unknown) => {
        if (alive) setState({ data: undefined, error: toActionError(reason), stamp });
      },
    );
    return () => {
      alive = false;
    };
    // `query` cambia en cada render; la consulta se repite solo cuando cambia `stamp`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);

  return { data: state.data, loading: state.stamp !== stamp, error: state.stamp === stamp ? state.error : null };
}

/** Ejecuta una operación y guarda su error (código de regla) para mostrarlo. */
export function useServiceAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const run = useCallback(async <T,>(action: () => Promise<ServiceResult<T>>): Promise<ServiceResult<T>> => {
    setPending(true);
    setError(null);
    let result: ServiceResult<T>;
    try {
      result = await action();
    } catch {
      // Falla de red o del servidor al llamar a la acción.
      result = { ok: false, code: "unavailable" };
    }
    setPending(false);
    if (!result.ok) setError(result);
    return result;
  }, []);

  return { run, pending, error, clearError: useCallback(() => setError(null), []) };
}
