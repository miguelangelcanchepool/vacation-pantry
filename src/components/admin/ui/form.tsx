"use client";

import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Icon } from "./icon";

const control =
  "w-full rounded-xl border border-ocean-900/15 bg-white px-3.5 text-sm text-ocean-950 placeholder:text-ocean-900/40 transition-colors hover:border-ocean-900/25 focus:border-lagoon-500 focus:outline-none focus:ring-3 focus:ring-lagoon-500/15 disabled:bg-shell-100 disabled:text-ocean-900/50 aria-invalid:border-coral-600 aria-invalid:focus:ring-coral-600/15";

type FieldMeta = {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Texto "Obligatorio"/"Opcional" ya traducido, si se quiere mostrar. */
  requirementLabel?: string;
};

/** Etiqueta, ayuda y error accesibles alrededor de cualquier control. */
function Field({
  id,
  meta,
  children,
}: {
  id: string;
  meta: FieldMeta;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-ocean-950">
          {meta.label}
          {meta.required && <span aria-hidden="true" className="text-coral-600"> *</span>}
        </label>
        {meta.requirementLabel && <span className="text-xs text-ocean-900/50">{meta.requirementLabel}</span>}
      </div>
      {children}
      {meta.error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-coral-600">
          {meta.error}
        </p>
      ) : (
        meta.hint && (
          <p id={`${id}-hint`} className="mt-1.5 text-xs text-ocean-900/55">
            {meta.hint}
          </p>
        )
      )}
    </div>
  );
}

function describedBy(id: string, meta: FieldMeta) {
  if (meta.error) return `${id}-error`;
  if (meta.hint) return `${id}-hint`;
  return undefined;
}

export function TextField({
  label,
  hint,
  error,
  requirementLabel,
  className = "",
  ...props
}: FieldMeta & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const meta = { label, hint, error, required: props.required, requirementLabel };
  return (
    <Field id={id} meta={meta}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, meta)}
        className={`${control} h-10 ${className}`}
        {...props}
      />
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  requirementLabel,
  children,
  className = "",
  ...props
}: FieldMeta & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  const meta = { label, hint, error, required: props.required, requirementLabel };
  return (
    <Field id={id} meta={meta}>
      <div className="relative">
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, meta)}
          className={`${control} h-10 appearance-none pr-9 ${className}`}
          {...props}
        >
          {children}
        </select>
        <Icon
          name="chevronDown"
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ocean-900/50"
        />
      </div>
    </Field>
  );
}

export function TextareaField({
  label,
  hint,
  error,
  requirementLabel,
  className = "",
  ...props
}: FieldMeta & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const meta = { label, hint, error, required: props.required, requirementLabel };
  return (
    <Field id={id} meta={meta}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, meta)}
        className={`${control} min-h-24 py-2.5 ${className}`}
        {...props}
      />
    </Field>
  );
}

/** Interruptor (activo/inactivo). Controlado: `checked` + `onChange`. */
export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled,
  hideLabel = false,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Solo el interruptor (en tablas): la etiqueta queda para lectores de pantalla. */
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className={hideLabel ? "inline-flex" : "flex items-start justify-between gap-4"}>
      <div className={hideLabel ? "sr-only" : undefined}>
        <p id={`${id}-label`} className="text-sm font-medium text-ocean-950">
          {label}
        </p>
        {hint && (
          <p id={`${id}-hint`} className="mt-0.5 text-xs text-ocean-900/55">
            {hint}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lagoon-500 disabled:opacity-50 ${
          checked ? "bg-lagoon-600" : "bg-ocean-900/20"
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
    </div>
  );
}

/** Campo de búsqueda con ícono, para barras de filtros. */
export function SearchInput({
  label,
  className = "",
  ...props
}: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={`relative ${className}`}>
      <Icon
        name="search"
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ocean-900/45"
      />
      <input type="search" aria-label={label} className={`${control} h-10 pl-9`} {...props} />
    </div>
  );
}

/** Selector compacto para barras de filtros (sin etiqueta visible). */
export function FilterSelect({
  label,
  children,
  className = "",
  ...props
}: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={`relative ${className}`}>
      <select aria-label={label} className={`${control} h-10 appearance-none pr-9`} {...props}>
        {children}
      </select>
      <Icon
        name="chevronDown"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ocean-900/50"
      />
    </div>
  );
}
