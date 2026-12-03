// Run after a production build. These are artifact sizes, not network latency.
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import path from "node:path";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const html = readFileSync(path.join(dist, "index.html"), "utf8");
const initial = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.js)"/g)].map(match => match[1]))];
const javascript = initial.map(file => {
  const bytes = readFileSync(path.join(dist, file.slice(1)));
  return { file, bytes: bytes.length, gzipBytes: gzipSync(bytes).length };
});
const worker = readFileSync(path.join(dist, "sw.js"), "utf8");
const precache = JSON.parse(worker.match(/const PRECACHE = (\[[^;]+\]);/)[1]);
console.log(JSON.stringify({
  initialJavaScript: javascript,
  initialJavaScriptBytes: javascript.reduce((sum, file) => sum + file.bytes, 0),
  initialJavaScriptGzipBytes: javascript.reduce((sum, file) => sum + file.gzipBytes, 0),
  serviceWorkerPrecacheFiles: precache.length,
  serviceWorkerPrecacheBytes: precache.reduce((sum, file) => sum + statSync(path.join(dist, file.slice(1))).size, 0),
}, null, 2));
