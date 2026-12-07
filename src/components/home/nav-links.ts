/** Anclas de la página de inicio (iguales en ambos idiomas). */
export const sectionIds = {
  categories: "categories",
  bestSellers: "best-sellers",
  howItWorks: "how-it-works",
  benefits: "benefits",
} as const;

export const navItems = [
  { key: "categories", href: `#${sectionIds.categories}` },
  { key: "bestSellers", href: `#${sectionIds.bestSellers}` },
  { key: "howItWorks", href: `#${sectionIds.howItWorks}` },
  { key: "benefits", href: `#${sectionIds.benefits}` },
] as const;
