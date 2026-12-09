import type { ReactNode } from "react";
import { getStorePublicSettings } from "@/lib/catalog/repository";
import { isStoreDemo } from "@/lib/store/data-source";
import { StoreProvider } from "./store-context";

/** Provee a la tienda el modo (demo/real) y el tipo de cambio vigente (caché). */
export async function StoreShell({ children }: { children: ReactNode }) {
  const demo = isStoreDemo();
  const settings = demo ? null : await getStorePublicSettings();
  return (
    <StoreProvider demo={demo} mxnPerUsd={settings?.mxnPerUsd ?? null} deliveryFeeCents={settings?.deliveryFeeCents ?? null}>
      {children}
    </StoreProvider>
  );
}
