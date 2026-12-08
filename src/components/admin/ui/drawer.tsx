"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./icon";

/**
 * Panel lateral para detalles, formularios largos y el menú móvil. Usa
 * <dialog> nativo con showModal(): bloquea el fondo, atrapa el foco y se
 * cierra con Escape o con un clic fuera del panel.
 *
 * `bare`: sin encabezado ni márgenes (el contenido ocupa todo el panel); el
 * título se usa como nombre accesible y se muestra solo el botón de cerrar.
 */
export function Drawer({
  open,
  onClose,
  title,
  closeLabel,
  children,
  footer,
  side = "right",
  bare = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  side?: "left" | "right";
  bare?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const position = side === "left" ? "left-0 right-auto max-w-72" : "right-0 left-auto max-w-lg";

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      aria-labelledby={bare ? undefined : titleId}
      aria-label={bare ? title : undefined}
      className={`fixed inset-y-0 m-0 h-dvh max-h-none w-full bg-transparent p-0 backdrop:bg-ocean-950/35 ${position}`}
    >
      {bare ? (
        <div className="relative h-full shadow-2xl">
          {children}
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="absolute right-3 top-5 grid size-9 place-items-center rounded-xl text-shell-50/70 hover:bg-white/10 hover:text-white"
          >
            <Icon name="close" className="size-5" />
          </button>
        </div>
      ) : (
        <div className="flex h-full flex-col bg-shell-50 shadow-2xl">
          <header className="flex items-center justify-between gap-4 border-b border-ocean-900/10 px-6 py-4">
            <h2 id={titleId} className="font-display text-xl font-medium text-ocean-950">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="grid size-9 place-items-center rounded-xl text-ocean-900/70 hover:bg-ocean-900/5 hover:text-ocean-950"
            >
              <Icon name="close" className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-ocean-900/10 px-6 py-4">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
