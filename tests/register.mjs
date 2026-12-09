// Cargador de pruebas: resuelve imports sin extensión, el alias "@/" y
// "server-only" (vacío) para ejecutar TypeScript con `node --test`.
import { register } from "node:module";
register("./resolve-hooks.mjs", import.meta.url);
