# Vacation Pantry

Supermercado digital de Vacation Pantry: cada huésped arma su propia despensa,
producto por producto, antes de llegar a Isla Mujeres ("Your vacation, your
groceries, your way."). Solo se venden productos individuales: no hay paquetes,
combos ni despensas prediseñadas. Está construida desde cero con Next.js, TypeScript, Supabase,
GitHub y Vercel. No usa WordPress, WooCommerce ni Elementor.

> **Estado: Fase 1 (diseño y experiencia de compra).** Inicio, tienda, ficha de
> producto, despensa (carrito) y checkout en español e inglés, con datos de
> demostración y estado local. Todavía no hay base de datos, backend, pagos,
> pedidos reales, inventario ni panel administrativo. Las decisiones comerciales (precios, tarifas,
> pagos, monedas, comisiones) siguen pendientes.

## Tecnología

| Pieza | Uso |
|---|---|
| Next.js 16 (App Router) + TypeScript | Aplicación web (tienda y, después, panel) |
| Tailwind CSS 4 | Estilos |
| next-intl | Tienda bilingüe: `/es` y `/en` |
| Supabase (`@supabase/ssr`) | Base de datos, autenticación y archivos (se conecta en la Etapa 1) |
| GitHub Actions | CI: lint, tipos y build en cada push o PR |
| Vercel | Despliegue (vistas previas por rama, producción desde `main`) |

## Requisitos

- **Node.js 24** (está fijado en `.nvmrc` y en `package.json` → `engines`)
- npm 11 o superior
- Git

## Instalación y ejecución local

```bash
npm install                 # instala dependencias
cp .env.example .env.local  # en PowerShell: Copy-Item .env.example .env.local
npm run dev                 # servidor de desarrollo en http://localhost:3000
```

La tienda arranca aunque `.env.local` esté vacío: todavía ninguna página usa Supabase.

### Conectar Supabase

En `.env.local` define:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<proyecto>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Luego verifica la conexión (solo lectura, no crea nada):

```bash
npm run supabase:check
```

Reinicia `npm run dev` después de editar `.env.local`: Next.js lee las variables al arrancar.

### Comprobar que funciona

1. Abre <http://localhost:3000>: te redirige a `/es` (o a `/en` si tu navegador está en inglés).
2. Debes ver la página de inicio: encabezado, portada, servicios, categorías, cómo funciona, beneficios y pie de página.
3. Usa el selector **ES / EN**: la URL cambia entre `/es` y `/en` y todo el texto se traduce.
4. Abre <http://localhost:3000/es/no-existe>: debe mostrarse la página 404 traducida.

### Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compilación de producción |
| `npm start` | Ejecuta la compilación de producción |
| `npm run lint` | Revisión de código con ESLint |
| `npm run typecheck` | Genera los tipos de rutas y verifica TypeScript |
| `npm run check` | Lint + tipos + build (lo mismo que la CI) |
| `npm run supabase:check` | Verifica la URL y la llave publicable de Supabase (`.env.local`) |

## Estructura actual

```
src/
├─ app/
│  ├─ [locale]/            # todas las páginas cuelgan de /es o /en
│  │  ├─ layout.tsx        # layout raíz (idioma, fuentes, traducciones)
│  │  ├─ page.tsx          # página de inicio comercial (estática, es/en)
│  │  ├─ not-found.tsx     # 404 traducida
│  │  ├─ [...rest]/        # cualquier ruta desconocida → 404
│  │  └─ (store)/          # tienda de demostración (banner + encabezado de tienda)
│  │     ├─ tienda/        # /tienda (categorías, Best Sellers…, búsqueda) y /tienda/[slug] (ficha)
│  │     ├─ carrito/       # /carrito ("Tu despensa")
│  │     └─ checkout/      # /checkout (datos de estancia y entrega; sin pagos ni pedidos)
│  └─ globals.css          # Tailwind
├─ components/
│  ├─ brand/logo.tsx       # logotipo (isotipo SVG + nombre)
│  ├─ home/                # secciones de la página de inicio
│  ├─ store/               # catálogo, tarjetas, selector de cantidad, encabezado de tienda
│  ├─ cart/                # vista del carrito, indicador, hooks
│  ├─ checkout/            # recorrido de compra de demostración
│  └─ locale-switcher.tsx  # selector ES / EN
├─ content/images.ts       # URLs de las fotografías (provisionales, Unsplash)
├─ i18n/
│  ├─ routing.ts           # idiomas: es (predeterminado), en
│  ├─ request.ts           # carga de mensajes por idioma
│  ├─ navigation.ts        # Link / redirect con idioma
│  └─ messages/            # es.json, en.json
├─ lib/catalog/            # catálogo de DEMOSTRACIÓN (tipos, datos locales, repositorio)
│                          #   repository.ts es la única puerta de acceso: al conectar
│                          #   Supabase se reemplaza su implementación, no las páginas
├─ lib/cart/store.ts       # carrito en localStorage (vp-cart-v2): solo ids y cantidades
├─ lib/money.ts            # importes en centavos → formato MXN según idioma
├─ lib/supabase/           # clientes preparados, sin usar todavía
│  ├─ env.ts  client.ts  server.ts
└─ proxy.ts                # redirección de idioma (en Next 16, "middleware" se llama "proxy")
supabase/                  # migraciones y configuración (desde la Etapa 1)
.github/workflows/ci.yml   # CI
vercel.json                # configuración de despliegue
```

Las carpetas de los módulos del diseño aprobado (`admin/`, `features/`,
`lib/payments/`, etc.) se crearán en la etapa que les corresponda.

## Variables de entorno

Están documentadas en [`.env.example`](.env.example). Reglas:

- Los valores reales van **solo** en `.env.local` (local) y en Vercel (Project Settings → Environment Variables).
- Lo que lleva prefijo `NEXT_PUBLIC_` llega al navegador: **nunca** pongas ahí una llave secreta.
- `SUPABASE_SECRET_KEY` y las llaves de pagos son exclusivas del servidor.

## GitHub

El repositorio local ya está inicializado en la rama `main`. Para publicarlo:

1. Crea en GitHub un repositorio **privado** vacío (sin README ni .gitignore).
2. Conéctalo y súbelo:
   ```bash
   git remote add origin https://github.com/<usuario>/vacation-pantry.git
   git push -u origin main
   ```
3. La CI (`.github/workflows/ci.yml`) correrá en cada push a `main` y en cada pull request.
4. Recomendado: en GitHub → Settings → Branches, proteger `main` y exigir que la CI pase antes de fusionar.

## Vercel

1. En Vercel: **Add New → Project** e importa el repositorio de GitHub.
2. Vercel detecta Next.js. `vercel.json` fija `npm ci` y `npm run build`, y la versión de Node se toma de `engines` (24.x).
3. Agrega las variables de entorno de `.env.example` cuando existan valores reales
   (Etapa 1 en adelante): `Preview` → Supabase de desarrollo; `Production` → Supabase de producción.
4. Cada rama o PR genera una vista previa; `main` despliega a producción.

La región de las funciones y el dominio se decidirán junto con la región de Supabase.

## Plan por etapas

0. **Base** ← *actual*
1. Datos y acceso (Supabase, RLS, roles)
2. Catálogo e inventario
3. Cobertura (regiones, zonas, tarifas, horarios)
4. Tienda bilingüe
5. Checkout y pagos
6. Compras y operación
7. Finanzas y referidores
8. Lanzamiento
