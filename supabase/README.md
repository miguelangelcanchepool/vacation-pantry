# Supabase

Esta carpeta guardará todo lo relacionado con la base de datos de Vacation Pantry.

**Estado:** el proyecto de Supabase ya existe y los clientes están preparados en `src/lib/supabase/`:

- navegador;
- servidor;
- proxy, que renueva la sesión.

La conexión se comprueba con `npm run supabase:check`.

`migrations/` contiene las cuatro migraciones definitivas de la Etapa A:

- foundation;
- admin_access;
- audit;
- settings_tax.

**Aplicadas el 8 de diciembre de 2026** en el proyecto de desarrollo `mxszfrqowcvfjxiqrrrv` con `npx supabase@3.5.0 db push --remote`, junto con la corrección `20261208000500_public_views_fix` (lectura anónima de `public_store_settings` y vistas públicas de solo lectura) y `20261208000600_owner_guard` (protección del Owner). No se han aplicado en ningún otro proyecto. El procedimiento está en `docs/supabase-fase-1.md`; las pruebas de la corrección, en `docs/sql/verificacion-20261208000500.sql`.

## Pendiente

- `config.toml`: se genera con `npx supabase init` al usar la CLI de Supabase.
- `migrations/`: archivos SQL versionados (tablas, RLS, funciones). **Nunca** se
  cambia el esquema de producción a mano: todo cambio pasa por una migración.
  Las migraciones aplicadas no se editan; los cambios van en una migración nueva.
- `seed.sql`: datos ficticios solo para desarrollo.
- Tipos de TypeScript generados en `src/types/database.ts`.

## Entornos previstos

| Entorno     | Uso                               |
|-------------|-----------------------------------|
| Desarrollo  | Pruebas y vistas previas (Vercel Preview) |
| Producción  | Tienda real                       |
