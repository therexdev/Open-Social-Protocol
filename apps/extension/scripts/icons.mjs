// Resize the same OpenSocial monogram used by the website and installed PWA.
import sharp from "sharp";
import { mkdirSync } from "node:fs";
const out = new URL("../public/icons/", import.meta.url);
mkdirSync(out, { recursive: true });
const source = new URL("../../web/public/icons/os-icon-512.png", import.meta.url);
for (const size of [16, 32, 48, 128]) {
  await sharp(source.pathname).resize(size, size).png().toFile(new URL(`icon-${size}.png`, out).pathname);
}
console.log("OpenSocial monogram icons generated (16, 32, 48, 128 px)");
