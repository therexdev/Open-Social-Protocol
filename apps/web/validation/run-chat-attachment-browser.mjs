// Production UI with synthetic account/transports; every external request blocked.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(join(repo, "package.json"));
const { build } = await import(require.resolve("vite")), react = (await import(require.resolve("@vitejs/plugin-react"))).default;
const { chromium } = await import(process.env.OSP_PLAYWRIGHT_MODULE ?? "playwright");
const runtime = process.env.OSP_CHROMIUM_MODULE ? (await import(process.env.OSP_CHROMIUM_MODULE)).default : undefined;
const bundle = await mkdtemp(join(tmpdir(), "osp-attachment-browser-"));
const fixture = { name: "fixture-publishing", transform(_source, id) {
  if (id === join(repo, "apps/web/src/features/composer/PublishingProvider.tsx"))
    return 'export const usePublishing=()=>({progress:{},check:async()=>{},start:async()=>{}});export const PublishingProvider=({children})=>children;';
} };
await build({ configFile: false, root: join(repo, "apps/web"), plugins: [fixture, react()],
  build: { outDir: bundle, rollupOptions: { input: join(repo, "apps/web/validation/chat-attachments.html") } } });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (request, response) => {
  const file = join(bundle, new URL(request.url, "http://localhost").pathname);
  try { const bytes = await readFile(file); response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }); response.end(bytes); }
  catch { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/validation/chat-attachments.html`, errors = [];
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], ...(runtime ? { executablePath: await runtime.executablePath(), args: runtime.args } :
    process.env.OSP_CHROMIUM_EXECUTABLE && { executablePath: process.env.OSP_CHROMIUM_EXECUTABLE }) });
  const context = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce" });
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 }); await page.goto(base);
    await page.getByRole("button", { name: "Remove first.png", exact: true }).waitFor();
    const choosing = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Attach photos, videos or files", exact: true }).click();
    const chooser = await choosing;
    assert.equal(await page.evaluate(() => window.attachmentValidation.sent.length), 0);
    assert.equal(await page.getByRole("textbox", { name: "Message", exact: true }).inputValue(), "A message with two photos");
    assert(await page.getByRole("button", { name: "Remove first.png", exact: true }).isVisible());
    await chooser.setFiles({ name: "second.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await page.getByRole("button", { name: "Remove second.png", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.attachmentValidation.sent.length), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const sent = await page.evaluate(() => window.attachmentValidation.sent);
    assert.equal(sent.length, 1); assert.equal(sent[0][2].content.text, "A message with two photos");
    assert.deepEqual(sent[0][2].content.attachments.map(file => file.name), ["first.png", "second.png"]);
    console.log(`PASS ${width}px: + preserves draft, opens file picker and explicit Send submits both files once`);

    await page.goto(`${base}?view=edit&theme=${width === 390 ? "black" : "white"}`);
    await page.getByText("Edit not saved", { exact: true }).waitFor();
    assert.equal(await page.locator(".pending-edit .post-body").count(), 0);
    assert.equal(await page.getByText("These are the saved unsent changes.", { exact: true }).count(), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: "Discard edit", exact: true }).click();
    await page.locator(".pending-edit").waitFor({ state: "detached" });
    assert(await page.getByText("A single published post stays here.", { exact: true }).isVisible());
    assert.equal(await page.evaluate(() => window.attachmentValidation.drafts.length), 0);
    console.log(`PASS ${width}px: compact edit warning fits; discard removes only the local draft`);
  }
  assert.deepEqual(errors, []); console.log("PASS no uncaught browser errors");
} finally { await browser?.close(); server.close(); }
