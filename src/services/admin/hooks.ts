"use client";

/**
 * Hooks de la interfaz para consumir la capa de servicios.
 *
 * `useServiceQuery` vuelve a consultar cuando cambian los datos (una
 * operación temporal), el rol simulado o se descartan los cambios. Mantiene
 * el último resultado mientras recarga para que la pantalla no parpadee.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { getDemoDbVersion, subscribeDemoDb } from "./_demo/db";
import type { ServiceResult } from "./types";

export { getDemoDbVersion, subscribeDemoDb };

export function useServiceQuery<T>(query: () => Promise<T>, key = ""): { data: T | undefined; loading: boolean } {
  const { role, resetVersion } = useDemoSession();
  const version = useSyncExternalStore(subscribeDemoDb, getDemoDbVersion, () => 0);
  const [state, setState] = useState<{ data: T | undefined; stamp: string | null }>({ data: undefined, stamp: null });
  const stamp = `${role}|${resetVersion}|${version}|${key}`;

  useEffect(() => {
    let alive = true;
    query().then((data) => {
      if (alive) setState({ data, stamp });
    });
    return () => {
      alive = false;
    };
    // `query` cambia en cada render; la consulta se repite solo cuando cambia `stamp`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);

  return { data: state.data, loading: state.stamp !== stamp };
}

export type ActionError = Extract<ServiceResult, { ok: false }>;

/** Ejecuta una operación y guarda su error (código de regla) para mostrarlo. */
export function useServiceAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const run = useCallback(async <T,>(action: () => Promise<ServiceResult<T>>): Promise<ServiceResult<T>> => {
    setPending(true);
    setError(null);
    const result = await action();
    setPending(false);
    if (!result.ok) setError(result);
    return result;
  }, []);

  return { run, pending, error, clearError: useCallback(() => setError(null), []) };
}
