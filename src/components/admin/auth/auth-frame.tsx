"use client";

import type { ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";
import { LocaleSwitcher } from "@/components/locale-switcher";

/** Marco común de las pantallas de acceso (inicio de sesión, MFA, avisos). */
export function AuthFrame({
  title,
  subtitle,
  banner,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  banner?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-shell-100">
      {banner}
      <div className="flex justify-end px-5 pt-5 sm:px-8">
        <LocaleSwitcher />
      </div>

      <main className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex flex-col items-center text-center">
            <LogoMark className="size-12" />
            <h1 className="mt-5 font-display text-3xl font-medium tracking-tight text-ocean-950">{title}</h1>
            {subtitle && <p className="mt-2 text-sm text-ocean-900/65">{subtitle}</p>}
          </div>

          <div className="rounded-2xl border border-ocean-900/10 bg-white p-6 shadow-[0_1px_2px_rgb(4_32_47/0.04)] sm:p-8">
            {children}
          </div>

          {footer}
        </div>
      </main>
    </div>
  );
}

/** Mensaje de error de un formulario de acceso, anunciado por lectores de pantalla. */
export function AuthError({ id, message }: { id: string; message: string | null }) {
  return (
    <p id={id} role="alert" className={message ? "rounded-xl bg-coral-100 px-3.5 py-2.5 text-sm text-coral-600" : "sr-only"}>
      {message ?? ""}
    </p>
  );
}
