import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

/** Vite writes the entry module, its static imports, and initial CSS into HTML.
 * Deferred editor, messaging, and other feature chunks stay on demand. */
export function shellFiles(html: string, files: readonly string[], base = "/") {
  const paths = new Set(files);
  const initial = new Set([`${base}index.html`, `${base}manifest.webmanifest`, `${base}favicon.svg`]);
  for (const match of html.matchAll(/\b(?:src|href)="([^"?]+)"/g)) {
    if (match[1]!.startsWith(`${base}assets/`) && paths.has(match[1]!)) initial.add(match[1]!);
  }
  return [...initial].filter(path => paths.has(path));
}

export function pwaBuild(): Plugin {
  let root = "";
  let out = "";
  let base = "/";
  return {
    name: "osp-pwa", apply: "build",
    configResolved(config) { root = config.root; out = resolve(root, config.build.outDir); base = config.base; },
    closeBundle() {
      const files = ["index.html", "manifest.webmanifest", "favicon.svg", ...readdirSync(resolve(out, "icons")).filter(name => name.endsWith(".png")).sort().map(name => `icons/${name}`), ...readdirSync(resolve(out, "assets")).sort().filter(name => /\.(?:js|css|woff2|wasm)$/.test(name)).map(name => `assets/${name}`)].map(file => base + file);
      const initial = shellFiles(readFileSync(resolve(out, "index.html"), "utf8"), files, base);
      const template = readFileSync(resolve(root, "scripts/service-worker.js"), "utf8");
      const hash = createHash("sha256");
      hash.update(template);
      hash.update(base);
      for (const file of files) hash.update(readFileSync(resolve(out, file.slice(base.length))));
      const worker = template.replace("__BASE__", JSON.stringify(base)).replace("__VERSION__", JSON.stringify(hash.digest("hex").slice(0, 16))).replace("__FILES__", JSON.stringify(files)).replace("__PRECACHE__", JSON.stringify(initial));
      writeFileSync(resolve(out, "sw.js"), worker);
    },
  };
}
