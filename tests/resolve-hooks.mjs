import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = new URL("../src/", import.meta.url);

export async function resolve(specifier, context, next) {
  if (specifier === "server-only") return { url: "data:text/javascript,export {}", shortCircuit: true };
  let candidate = null;
  if (specifier.startsWith("@/")) candidate = new URL(specifier.slice(2), SRC);
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    candidate = new URL(specifier, context.parentURL);
  }
  if (candidate && !/\.[cm]?[jt]sx?$/.test(candidate.pathname)) {
    for (const suffix of [".ts", ".tsx", "/index.ts"]) {
      const path = fileURLToPath(candidate) + suffix;
      if (existsSync(path)) return next(pathToFileURL(path).href, context);
    }
  }
  if (candidate) return next(candidate.href, context);
  return next(specifier, context);
}

// Los .ts del proyecto son módulos ES (evita el aviso MODULE_TYPELESS_PACKAGE_JSON).
export async function load(url, context, next) {
  if (url.startsWith("file:") && /\.tsx?$/.test(url)) return next(url, { ...context, format: "module-typescript" });
  return next(url, context);
}
