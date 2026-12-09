import Image from "next/image";

/**
 * Foto de producto o categoría. Sin foto se muestra un fondo neutro con la
 * inicial (nunca una foto ajena al producto).
 */
export function ProductPhoto({
  src,
  alt,
  sizes,
  eager = false,
  preload = false,
  className = "object-cover",
  fallbackLabel,
}: {
  src: string | null;
  alt: string;
  sizes: string;
  eager?: boolean;
  preload?: boolean;
  className?: string;
  /** Texto para la inicial cuando no hay foto. */
  fallbackLabel?: string;
}) {
  if (!src) {
    return (
      <span aria-hidden={alt ? undefined : true} role={alt ? "img" : undefined} aria-label={alt || undefined}
        className="absolute inset-0 grid place-items-center bg-gradient-to-br from-shell-100 to-lagoon-100 font-display text-3xl text-ocean-900/40">
        {(fallbackLabel ?? alt).trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  // `preload` ya implica carga inmediata; next/image no acepta ambos.
  if (preload) return <Image src={src} alt={alt} fill sizes={sizes} preload className={className} />;
  return <Image src={src} alt={alt} fill sizes={sizes} loading={eager ? "eager" : "lazy"} className={className} />;
}
