/**
 * DATOS DE DEMOSTRACIÓN.
 *
 * Productos y precios ficticios para mostrar la tienda. NO son precios,
 * existencias ni surtido reales. Se sustituirán por las tablas de Supabase
 * (categories, products, product_images…) cuando se construya la parte
 * operativa.
 * Fotografías: Unsplash (licencia de uso libre), provisionales.
 */
import type { Category, Highlight, Localized, Product } from "./types";

type DemoCategoryId = "produce" | "dairy" | "bakery" | "meat" | "snacks" | "beverages" | "pantry" | "cleaning" | "personal";
type DemoCategory = Pick<Category, "name" | "description"> & { id: DemoCategoryId; image: string };

const img = (id: string) => `https://images.unsplash.com/${id}`;

const rawCategories: DemoCategory[] = [
  {
    id: "produce",
    name: { es: "Frutas y verduras", en: "Fruits & Vegetables" },
    description: { es: "Fruta tropical, verduras y básicos frescos.", en: "Tropical fruit, vegetables and fresh basics." },
    image: img("photo-1560761098-21f5722ecb14"),
  },
  {
    id: "dairy",
    name: { es: "Lácteos y huevo", en: "Dairy & Eggs" },
    description: { es: "Leche, yogur, quesos, mantequilla y huevo.", en: "Milk, yogurt, cheese, butter and eggs." },
    image: img("photo-1569287649242-081fa02ce897"),
  },
  {
    id: "bakery",
    name: { es: "Panadería y tortillas", en: "Bakery & Tortillas" },
    description: { es: "Pan artesanal, bolillos y tortillas.", en: "Artisan bread, rolls and tortillas." },
    image: img("photo-1608198093002-ad4e005484ec"),
  },
  {
    id: "meat",
    name: { es: "Carnes y salchichonería", en: "Meat & Deli" },
    description: { es: "Para la parrilla, el desayuno y los sándwiches.", en: "For the grill, breakfast and sandwiches." },
    image: img("photo-1607623814075-e51df1bdc82f"),
  },
  {
    id: "snacks",
    name: { es: "Snacks", en: "Snacks" },
    description: { es: "Para la playa, la alberca o la tarde.", en: "For the beach, the pool or the afternoon." },
    image: img("photo-1764025248642-6b0b403ac004"),
  },
  {
    id: "beverages",
    name: { es: "Bebidas", en: "Beverages" },
    description: { es: "Agua, jugos y bebidas sin alcohol.", en: "Water, juices and soft drinks." },
    image: img("photo-1603569283847-aa295f0d016a"),
  },
  {
    id: "pantry",
    name: { es: "Despensa básica", en: "Pantry Essentials" },
    description: { es: "Café, granos, aceite y básicos para cocinar.", en: "Coffee, grains, oil and cooking basics." },
    image: img("photo-1645567454567-901dc409551b"),
  },
  {
    id: "cleaning",
    name: { es: "Limpieza", en: "Cleaning Supplies" },
    description: { es: "Para la cocina y la casa durante tu estancia.", en: "For the kitchen and home during your stay." },
    image: img("photo-1563453392212-326f5e854473"),
  },
  {
    id: "personal",
    name: { es: "Cuidado personal", en: "Personal Care" },
    description: { es: "Protector solar, higiene y esenciales de baño.", en: "Sunscreen, hygiene and bathroom essentials." },
    image: img("photo-1656214296523-2de8d388c115"),
  },
];

/** En la demostración el id de la categoría también es su slug. */
export const demoCategories: Category[] = rawCategories.map((category, index) => ({
  ...category,
  slug: category.id,
  parentId: null,
  sortOrder: index,
}));

/**
 * Secciones comerciales de DEMOSTRACIÓN (Best Sellers, Recommended…).
 * Selección hecha a mano: no hay datos de ventas reales.
 */
const demoHighlights: Record<Highlight, string[]> = {
  bestSeller: ["agua-natural", "aguacate-hass", "huevo", "cafe-molido", "tortillas-maiz", "limon", "platano", "protector-solar"],
  recommended: ["protector-solar", "gel-aloe", "agua-coco", "totopos", "mango-ataulfo", "pina-miel", "papel-higienico", "lavatrastes"],
  popular: ["croissants", "tocino", "jugo-naranja", "yogur-griego", "pechuga-pollo", "queso-manchego", "galletas", "hogaza-masa-madre"],
  featured: ["rib-eye", "aceite-oliva", "chocolate-amargo", "miel-abeja", "granola", "mezcla-nueces", "jamon-serrano", "papaya-maradol"],
};

function product(
  slug: string,
  categoryId: DemoCategoryId,
  name: Localized,
  description: Localized,
  unit: Localized,
  priceCents: number,
  photo: string,
): Product {
  const highlights = (Object.keys(demoHighlights) as Highlight[]).filter((h) => demoHighlights[h].includes(slug));
  return {
    id: slug,
    slug,
    categoryId,
    brand: null,
    name,
    description,
    unit,
    priceCents,
    compareAtPriceCents: null,
    availability: "available",
    maxPerOrder: null,
    image: img(photo),
    imageAlt: null,
    highlights,
  };
}

const piece = { es: "1 pieza", en: "1 piece" };
const kg = { es: "1 kg", en: "1 kg" };

export const demoProducts: Product[] = [
  // Frutas y verduras
  product("mango-ataulfo", "produce", { es: "Mango ataúlfo", en: "Ataulfo mango" }, { es: "Dulce y aromático, ideal para desayunar.", en: "Sweet and fragrant, perfect for breakfast." }, kg, 6500, "photo-1601493700631-2b16ec4b4716"),
  product("pina-miel", "produce", { es: "Piña miel", en: "Honey pineapple" }, { es: "Jugosa y lista para cortar.", en: "Juicy and ready to slice." }, piece, 4900, "photo-1550258987-190a2d41a8ba"),
  product("papaya-maradol", "produce", { es: "Papaya maradol", en: "Maradol papaya" }, { es: "Fruta tropical clásica del desayuno.", en: "A classic tropical breakfast fruit." }, piece, 5500, "photo-1526318472351-c75fcf070305"),
  product("platano", "produce", { es: "Plátano", en: "Bananas" }, { es: "Para licuados, cereal o como snack.", en: "For smoothies, cereal or a quick snack." }, kg, 3200, "photo-1603833665858-e61d17a86224"),
  product("aguacate-hass", "produce", { es: "Aguacate hass", en: "Hass avocado" }, { es: "Cremoso, para guacamole o tostadas.", en: "Creamy, for guacamole or toast." }, kg, 8900, "photo-1612506266679-606568a33215"),
  product("limon", "produce", { es: "Limón", en: "Limes" }, { es: "Indispensable en la cocina mexicana.", en: "A Mexican kitchen essential." }, kg, 4200, "photo-1578855691621-8a08ea00d1fb"),
  product("jitomate", "produce", { es: "Jitomate", en: "Tomatoes" }, { es: "Para salsas, ensaladas y guisos.", en: "For salsas, salads and cooking." }, kg, 3800, "photo-1582284540020-8acbe03f4924"),
  product("mezcla-lechugas", "produce", { es: "Mezcla de lechugas", en: "Mixed salad greens" }, { es: "Hojas frescas listas para servir.", en: "Fresh leaves, ready to serve." }, { es: "Bolsa 300 g", en: "300 g bag" }, 5900, "photo-1622206151226-18ca2c9ab4a1"),

  // Lácteos y huevo
  product("huevo", "dairy", { es: "Huevo blanco", en: "White eggs" }, { es: "Para el desayuno de todo el grupo.", en: "Breakfast for the whole group." }, { es: "12 piezas", en: "12 eggs" }, 5800, "photo-1498654077810-12c21d4d6dc3"),
  product("leche-entera", "dairy", { es: "Leche entera", en: "Whole milk" }, { es: "Pasteurizada, para café y cereal.", en: "Pasteurized, for coffee and cereal." }, { es: "1 L", en: "1 L" }, 3200, "photo-1634141510639-d691d86f47be"),
  product("yogur-griego", "dairy", { es: "Yogur griego natural", en: "Plain Greek yogurt" }, { es: "Cremoso y sin azúcar añadida.", en: "Creamy, no added sugar." }, { es: "1 kg", en: "1 kg" }, 9800, "photo-1571212515416-fef01fc43637"),
  product("queso-manchego", "dairy", { es: "Queso manchego", en: "Manchego-style cheese" }, { es: "Para quesadillas, sándwiches o botana.", en: "For quesadillas, sandwiches or snacking." }, { es: "400 g", en: "400 g" }, 11500, "photo-1683314573422-649a3c6ad784"),
  product("mantequilla", "dairy", { es: "Mantequilla sin sal", en: "Unsalted butter" }, { es: "Para pan tostado y cocina.", en: "For toast and cooking." }, { es: "225 g", en: "225 g" }, 6900, "photo-1589985270826-4b7bb135bc9d"),

  // Panadería y tortillas
  product("hogaza-masa-madre", "bakery", { es: "Hogaza de masa madre", en: "Sourdough loaf" }, { es: "Pan artesanal de corteza crujiente.", en: "Artisan bread with a crisp crust." }, piece, 9500, "photo-1590301157172-7ba48dd1c2b2"),
  product("croissants", "bakery", { es: "Croissants de mantequilla", en: "Butter croissants" }, { es: "Hojaldrados, para un desayuno sin prisa.", en: "Flaky, for a slow breakfast." }, { es: "4 piezas", en: "4 pieces" }, 11000, "photo-1623334044303-241021148842"),
  product("bolillos", "bakery", { es: "Bolillos", en: "Bolillo rolls" }, { es: "Pan blanco crujiente para tortas y sándwiches.", en: "Crusty white rolls for tortas and sandwiches." }, { es: "6 piezas", en: "6 rolls" }, 3600, "photo-1776099536340-780ba11e159d"),
  product("tortillas-maiz", "bakery", { es: "Tortillas de maíz", en: "Corn tortillas" }, { es: "Para tacos, quesadillas y chilaquiles.", en: "For tacos, quesadillas and chilaquiles." }, kg, 2800, "photo-1693193433392-da83457dff20"),
  product("tortillas-harina", "bakery", { es: "Tortillas de harina", en: "Flour tortillas" }, { es: "Suaves, para burritos y quesadillas.", en: "Soft, for burritos and quesadillas." }, { es: "10 piezas", en: "10 tortillas" }, 4500, "photo-1591266123515-46149ea0b0a9"),

  // Carnes y salchichonería
  product("pechuga-pollo", "meat", { es: "Pechuga de pollo", en: "Chicken breast" }, { es: "Sin hueso, para la parrilla o la sartén.", en: "Boneless, for the grill or the pan." }, kg, 16900, "photo-1682991136736-a2b44623eeba"),
  product("rib-eye", "meat", { es: "Rib eye de res", en: "Rib eye steak" }, { es: "Corte marmoleado para una cena especial.", en: "A marbled cut for a special dinner." }, { es: "2 piezas · 600 g", en: "2 steaks · 600 g" }, 39500, "photo-1772285466464-8ccda2c3be92"),
  product("carne-hamburguesa", "meat", { es: "Carne para hamburguesa", en: "Burger patties" }, { es: "Res molida en porciones, lista para asar.", en: "Ground beef patties, ready to grill." }, { es: "4 piezas", en: "4 patties" }, 15800, "photo-1612078894671-f11ba41d713e"),
  product("salchichas", "meat", { es: "Salchichas para asar", en: "Grilling sausages" }, { es: "Para la parrilla o un desayuno rápido.", en: "For the grill or a quick breakfast." }, { es: "500 g", en: "500 g" }, 10900, "photo-1770222341238-15b5665fa1ce"),
  product("tocino", "meat", { es: "Tocino ahumado", en: "Smoked bacon" }, { es: "En rebanadas, para el desayuno.", en: "Sliced, for breakfast." }, { es: "250 g", en: "250 g" }, 8900, "photo-1694983361629-0363ab0d1b49"),
  product("jamon-serrano", "meat", { es: "Jamón serrano rebanado", en: "Sliced serrano ham" }, { es: "Para tablas, sándwiches o botana.", en: "For boards, sandwiches or snacking." }, { es: "100 g", en: "100 g" }, 12500, "photo-1609518317991-10acee259279"),

  // Snacks
  product("totopos", "snacks", { es: "Totopos de maíz", en: "Tortilla chips" }, { es: "Para guacamole y salsa.", en: "For guacamole and salsa." }, { es: "Bolsa 400 g", en: "400 g bag" }, 5200, "photo-1764025248642-6b0b403ac004"),
  product("mezcla-nueces", "snacks", { es: "Mezcla de nueces", en: "Mixed nuts" }, { es: "Almendra, nuez y arándano.", en: "Almonds, pecans and cranberries." }, { es: "300 g", en: "300 g" }, 13000, "photo-1543158181-1274e5362710"),
  product("chocolate-amargo", "snacks", { es: "Chocolate amargo 70 %", en: "70% dark chocolate" }, { es: "Cacao mexicano en tableta.", en: "Mexican cacao bar." }, { es: "100 g", en: "100 g" }, 7200, "photo-1575377427642-087cf684f29d"),
  product("galletas", "snacks", { es: "Galletas con chispas", en: "Chocolate chip cookies" }, { es: "Horneadas, para la tarde.", en: "Baked, for the afternoon." }, { es: "Caja 250 g", en: "250 g box" }, 6400, "photo-1558961363-fa8fdf82db35"),

  // Bebidas (sin alcohol)
  product("agua-natural", "beverages", { es: "Agua natural", en: "Still water" }, { es: "Para tener agua toda la estancia.", en: "Enough water for your stay." }, { es: "6 × 1.5 L", en: "6 × 1.5 L" }, 9900, "photo-1616118132534-381148898bb4"),
  product("agua-mineral", "beverages", { es: "Agua mineral", en: "Sparkling water" }, { es: "Refrescante, sola o con limón.", en: "Refreshing, on its own or with lime." }, { es: "6 × 355 ml", en: "6 × 355 ml" }, 8500, "photo-1548839140-29a749e1cf4d"),
  product("jugo-naranja", "beverages", { es: "Jugo de naranja natural", en: "Fresh orange juice" }, { es: "Exprimido, sin azúcar añadida.", en: "Freshly squeezed, no added sugar." }, { es: "1 L", en: "1 L" }, 7500, "photo-1600271886742-f049cd451bba"),
  product("agua-coco", "beverages", { es: "Agua de coco", en: "Coconut water" }, { es: "Hidratación tropical después del sol.", en: "Tropical hydration after the sun." }, { es: "1 L", en: "1 L" }, 6800, "photo-1588413336019-dd5d3beddf55"),

  // Despensa básica
  product("cafe-molido", "pantry", { es: "Café de Chiapas molido", en: "Chiapas ground coffee" }, { es: "Tueste medio, para cafetera o prensa.", en: "Medium roast, for drip or French press." }, { es: "Bolsa 400 g", en: "400 g bag" }, 16500, "photo-1524350876685-274059332603"),
  product("granola", "pantry", { es: "Granola artesanal", en: "Artisan granola" }, { es: "Avena, nueces y miel, horneada en casa.", en: "Oats, nuts and honey, house-baked." }, { es: "Frasco 450 g", en: "450 g jar" }, 13500, "photo-1668723968333-28fff638eecd"),
  product("miel-abeja", "pantry", { es: "Miel de abeja", en: "Honey" }, { es: "Miel de la península, para pan o yogur.", en: "Peninsula honey, for toast or yogurt." }, { es: "Frasco 500 g", en: "500 g jar" }, 12000, "photo-1587049352851-8d4e89133924"),
  product("arroz", "pantry", { es: "Arroz blanco", en: "White rice" }, { es: "Grano largo, rinde para todo el grupo.", en: "Long grain, enough for the whole group." }, kg, 3600, "photo-1686820740687-426a7b9b2043"),
  product("pasta", "pantry", { es: "Pasta fusilli", en: "Fusilli pasta" }, { es: "Cena rápida después de la playa.", en: "A quick dinner after the beach." }, { es: "500 g", en: "500 g" }, 3400, "photo-1598720290281-9f26ae6d6f81"),
  product("aceite-oliva", "pantry", { es: "Aceite de oliva extra virgen", en: "Extra virgin olive oil" }, { es: "Para ensaladas y cocinar.", en: "For salads and cooking." }, { es: "500 ml", en: "500 ml" }, 15500, "photo-1474979266404-7eaacbcd87c5"),
  product("frijol-negro", "pantry", { es: "Frijol negro", en: "Black beans" }, { es: "Básico de la cocina yucateca.", en: "A Yucatecan kitchen staple." }, kg, 4500, "photo-1647545401750-6dd5539879ac"),

  // Limpieza
  product("lavatrastes", "cleaning", { es: "Jabón lavatrastes", en: "Dish soap" }, { es: "Para la cocina de tu alojamiento.", en: "For your rental's kitchen." }, { es: "750 ml", en: "750 ml" }, 4900, "photo-1590610994353-7b0e7546e681"),
  product("limpiador-multiusos", "cleaning", { es: "Limpiador multiusos", en: "All-purpose cleaner" }, { es: "En atomizador, para cocina y superficies.", en: "Spray bottle, for kitchen and surfaces." }, { es: "650 ml", en: "650 ml" }, 5900, "photo-1550963295-019d8a8a61c5"),
  product("detergente-ropa", "cleaning", { es: "Detergente líquido para ropa", en: "Liquid laundry detergent" }, { es: "Para trajes de baño y toallas de playa.", en: "For swimsuits and beach towels." }, { es: "1 L", en: "1 L" }, 8900, "photo-1624372635310-01d078c05dd9"),
  product("guantes-limpieza", "cleaning", { es: "Guantes de limpieza", en: "Cleaning gloves" }, { es: "De látex, talla mediana.", en: "Latex, medium size." }, { es: "1 par", en: "1 pair" }, 3900, "photo-1585421514284-efb74c2b69ba"),

  // Cuidado personal
  product("protector-solar", "personal", { es: "Protector solar biodegradable", en: "Biodegradable sunscreen" }, { es: "FPS 50, amigable con el arrecife.", en: "SPF 50, reef-friendly." }, { es: "120 ml", en: "120 ml" }, 28500, "photo-1594332322527-08753d4473c1"),
  product("gel-aloe", "personal", { es: "Gel de aloe vera", en: "Aloe vera gel" }, { es: "Alivio fresco después de un día de sol.", en: "Cooling relief after a day in the sun." }, { es: "250 ml", en: "250 ml" }, 11500, "photo-1613372978247-de50228e8033"),
  product("shampoo", "personal", { es: "Shampoo hidratante", en: "Moisturizing shampoo" }, { es: "Para después del mar y la alberca.", en: "For after the sea and the pool." }, { es: "400 ml", en: "400 ml" }, 9500, "photo-1747858989102-cca0f4dc4a11"),
  product("pasta-dental", "personal", { es: "Pasta dental", en: "Toothpaste" }, { es: "Con flúor, sabor menta.", en: "Fluoride, mint flavor." }, { es: "100 ml", en: "100 ml" }, 4500, "photo-1763048819607-ea55217cff34"),
  product("jabon-manos", "personal", { es: "Jabón líquido para manos", en: "Liquid hand soap" }, { es: "Aroma suave, con dosificador.", en: "Mild scent, pump bottle." }, { es: "500 ml", en: "500 ml" }, 6500, "photo-1642505172378-a6f5e5b15580"),
  product("jabon-tocador", "personal", { es: "Jabón de tocador", en: "Bar soap" }, { es: "Barra suave para todo el grupo.", en: "A gentle bar for the whole group." }, { es: "3 piezas", en: "3 bars" }, 5400, "photo-1691057183900-0a0f9ddbf6e4"),
  product("papel-higienico", "personal", { es: "Papel higiénico", en: "Toilet paper" }, { es: "Doble hoja.", en: "Two-ply." }, { es: "12 rollos", en: "12 rolls" }, 11900, "photo-1583496597549-0fd8b25e34e2"),
];
