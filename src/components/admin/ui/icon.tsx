/**
 * Íconos lineales propios del portal (sin librerías externas), con el mismo
 * trazo que los íconos de la tienda. Uso: <Icon name="orders" className="size-5" />.
 */
const paths = {
  dashboard: "M4 13h6V4H4v9zM14 20h6v-9h-6v9zM4 20h6v-4H4v4zM14 4v4h6V4h-6z",
  reports: "M4 20h16M7 16v-5M12 16V6M17 16v-8",
  orders: "M6 3h12l1 4v13a1 1 0 01-1 1H6a1 1 0 01-1-1V7l1-4zM5 7h14M9 11h6M9 15h4",
  deliveries: "M3 6h11v10H3zM14 9h4l3 3v4h-7M7.5 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17.5 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  substitutions: "M7 4L4 7l3 3M4 7h12a4 4 0 014 4M17 20l3-3-3-3M20 17H8a4 4 0 01-4-4",
  payments: "M3 6.5h18v11H3zM3 10h18M7 14.5h4",
  products: "M5 8l7-4 7 4v8l-7 4-7-4V8zM5 8l7 4 7-4M12 12v8",
  categories: "M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z",
  coupons: "M4 7a2 2 0 012-2h12a2 2 0 012 2v2.5a2.5 2.5 0 000 5V17a2 2 0 01-2 2H6a2 2 0 01-2-2v-2.5a2.5 2.5 0 000-5V7zM10 9.5l4 5M10 9.5h.01M14 14.5h.01",
  customers: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 010 6.5M18 14.5c1.8.8 3 2.6 3 5.5",
  directory: "M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  villas: "M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5",
  store: "M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 005.3 0 2.7 2.7 0 005.4 0 2.7 2.7 0 005.3 0M5 11v9h14v-9M10 20v-4h4v4",
  tax: "M6 18L18 6M8 9a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM16 18a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  exchange: "M4 9h14l-3-3M20 15H6l3 3",
  users: "M12 3l7 3v5c0 4.4-3 8.3-7 10-4-1.7-7-5.6-7-10V6l7-3zM9.5 12l2 2 3.5-3.5",
  audit: "M12 8v4l2.5 2.5M3.5 12a8.5 8.5 0 102.5-6M3 4v4h4",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6L6 18",
  chevronLeft: "M14.5 5.5L8 12l6.5 6.5",
  chevronRight: "M9.5 5.5L16 12l-6.5 6.5",
  chevronDown: "M5.5 9.5L12 16l6.5-6.5",
  chevronUp: "M5.5 14.5L12 8l6.5 6.5",
  play: "M7 5l12 7-12 7V5z",
  truck: "M3 6h11v10H3zM14 9h4l3 3v4h-7M7.5 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17.5 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  plus: "M12 5v14M5 12h14",
  filter: "M4 6h16M7 12h10M10 18h4",
  logout: "M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01",
  alert: "M12 4l9 16H3l9-16zM12 10v4M12 17h.01",
  check: "M5 12.5l4.5 4.5L19 7.5",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 16M15 9.5h.01",
  calendar: "M4 6.5h16V20H4zM4 10.5h16M8 4v4M16 4v4",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  layers: "M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4",
  globe: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z",
} as const;

export type IconName = keyof typeof paths;

type IconProps = { name: IconName; className?: string; title?: string };

export function Icon({ name, className = "size-5", title }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {title && <title>{title}</title>}
      <path d={paths[name]} />
    </svg>
  );
}
