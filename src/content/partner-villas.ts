/**
 * Villas aliadas ("Our Partner Villas") de la página de inicio.
 *
 * DEMOSTRACIÓN: estas villas son EJEMPLOS ficticios para aprobar el diseño.
 * No representan alianzas comerciales reales. Las fotos son provisionales
 * (Unsplash). Para agregar una villa real basta con sumar un objeto a la
 * lista; `url` es opcional: si existe, la tarjeta muestra el enlace
 * "Conocer la villa". Con `demo: true` la tarjeta lleva la etiqueta de ejemplo.
 */
type Localized = { es: string; en: string };

export type PartnerVilla = {
  id: string;
  name: string;
  location: Localized;
  image: string;
  imageAlt: Localized;
  url?: string;
  demo?: boolean;
};

const unsplash = (id: string) => `https://images.unsplash.com/${id}`;

export const partnerVillas: PartnerVilla[] = [
  {
    id: "villa-brisa",
    name: "Villa Brisa",
    location: { es: "Isla Mujeres · Zona de ejemplo", en: "Isla Mujeres · Sample area" },
    image: unsplash("photo-1596178067639-5c6e68aea6dc"),
    imageAlt: {
      es: "Villa con alberca larga entre palmeras y camastros",
      en: "Villa with a long pool among palm trees and loungers",
    },
    demo: true,
  },
  {
    id: "villa-laguna",
    name: "Villa Laguna",
    location: { es: "Isla Mujeres · Zona de ejemplo", en: "Isla Mujeres · Sample area" },
    image: unsplash("photo-1582610116397-edb318620f90"),
    imageAlt: {
      es: "Casa tropical junto a una alberca rodeada de jardín",
      en: "Tropical house beside a pool surrounded by garden",
    },
    demo: true,
  },
  {
    id: "villa-palmar",
    name: "Villa Palmar",
    location: { es: "Isla Mujeres · Zona de ejemplo", en: "Isla Mujeres · Sample area" },
    image: unsplash("photo-1721989518229-3e84837fc398"),
    imageAlt: {
      es: "Terraza con alberca, sombrillas y camastros frente a la villa",
      en: "Pool terrace with umbrellas and loungers in front of the villa",
    },
    demo: true,
  },
  {
    id: "villa-atardecer",
    name: "Villa Atardecer",
    location: { es: "Isla Mujeres · Zona de ejemplo", en: "Isla Mujeres · Sample area" },
    image: unsplash("photo-1759372945658-1e9f56e751bd"),
    imageAlt: {
      es: "Villa tropical con alberca iluminada al atardecer",
      en: "Tropical villa with a lit pool at dusk",
    },
    demo: true,
  },
  {
    id: "villa-arrecife",
    name: "Villa Arrecife",
    location: { es: "Isla Mujeres · Zona de ejemplo", en: "Isla Mujeres · Sample area" },
    image: unsplash("photo-1673147056688-4df20283643b"),
    imageAlt: {
      es: "Villa moderna blanca con alberca y vegetación",
      en: "Modern white villa with a pool and greenery",
    },
    demo: true,
  },
  {
    id: "villa-caracola",
    name: "Villa Caracola",
    location: { es: "Isla Mujeres · Zona de ejemplo", en: "Isla Mujeres · Sample area" },
    image: unsplash("photo-1758192838598-a1de4da5dcaf"),
    imageAlt: {
      es: "Alberca infinita con vista al mar al atardecer",
      en: "Infinity pool overlooking the sea at sunset",
    },
    demo: true,
  },
];
