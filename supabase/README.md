# Supabase

Esta carpeta guardará todo lo relacionado con la base de datos de Vacation Pantry.

**Estado:** el proyecto de Supabase ya existe y los clientes están preparados en
`src/lib/supabase/` (navegador y servidor). La conexión se comprueba con
`npm run supabase:check`. Todavía no hay tablas ni migraciones.

## Qué se agregará en la Etapa 1

- `config.toml`: se genera con `npx supabase init` cuando se instale la CLI de Supabase.
- `migrations/`: archivos SQL versionados (tablas, RLS, funciones). **Nunca** se
  cambia el esquema de producción a mano: todo cambio pasa por una migración.
- `seed.sql`: datos ficticios solo para desarrollo.
- Tipos de TypeScript generados en `src/types/database.ts`.

## Entornos previstos

| Entorno     | Uso                               |
|-------------|-----------------------------------|
| Desarrollo  | Pruebas y vistas previas (Vercel Preview) |
| Producción  | Tienda real                       |
