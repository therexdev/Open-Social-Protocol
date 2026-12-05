import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

export function hostingBase(value = "/"): string {
  const base = value.trim() || "/";
  if (!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*\/?$/.test(base)) {
    throw Error("VITE_OSP_BASE_PATH must be an absolute folder path, for example /dev/temp/DB568/");
  }
  return base.endsWith("/") ? base : `${base}/`;
}

/** Keep files copied from public/ inside the same folder as the SPA. */
export function hostingBuild(): Plugin {
  let out = "", base = "/";
  return {
    name: "osp-hosting", apply: "build",
    configResolved(config) { out = resolve(config.root, config.build.outDir); base = hostingBase(config.base); },
    writeBundle() {
      if (base === "/") return;
      const manifestPath = resolve(out, "manifest.webmanifest");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      for (const key of ["id", "start_url", "scope"]) manifest[key] = base;
      manifest.icons.forEach((icon: { src: string }) => { icon.src = base + icon.src.replace(/^\//, ""); });
      manifest.shortcuts.forEach((shortcut: { url: string }) => { shortcut.url = base + shortcut.url.replace(/^\//, ""); });
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
      const htaccess = resolve(out, ".htaccess");
      writeFileSync(htaccess, readFileSync(htaccess, "utf8")
        .replace("RewriteBase /", `RewriteBase ${base}`)
        .replaceAll(" /chats", ` ${base}chats`)
        .replaceAll(" /spaces", ` ${base}spaces`)
        .replace("RewriteRule . /index.html", `RewriteRule . ${base}index.html`));
      const privacy = resolve(out, "privacy/index.html");
      writeFileSync(privacy, readFileSync(privacy, "utf8").replace(/href="\/(?!\/)/g, `href="${base}`));
      const releasePath = resolve(out, "release.json");
      const release = JSON.parse(readFileSync(releasePath, "utf8"));
      writeFileSync(releasePath, JSON.stringify({ ...release, basePath: base }, null, 2) + "\n");
    },
  };
}
