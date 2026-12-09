// Production UI with synthetic account/transports; every external request blocked.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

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
  const context = await browser.newContext({ serviceWorkers: "block", reducedMotion: "no-preference" });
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
    await chooser.setFiles({ name: "second.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64") });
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
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block", reducedMotion: "no-preference" });
  await phone.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  const touchPage = await phone.newPage(); touchPage.on("pageerror", error => errors.push(error.message));
  const touch = await phone.newCDPSession(touchPage);
  const dispatch = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, id) => ({ ...point, id, radiusX: 2, radiusY: 2, force: 1 })) });
  await touchPage.goto(`${base}?view=message`);
  await touchPage.locator(".chat-message-text").waitFor();
  await touchPage.evaluate(() => { document.querySelector(".chat-message-scroll").style.paddingTop = "280px"; });
  const text = await touchPage.locator(".chat-message-text").boundingBox(), press = { x: text.x + text.width / 2, y: text.y + Math.min(20, text.height / 2) };
  const hold = async () => { await dispatch("touchStart", [press]); await touchPage.getByRole("menu", { name: "Message actions" }).locator("button").first().waitFor(); };
  await hold();
  const menu = touchPage.getByRole("menu", { name: "Message actions" });
  const targets = await menu.locator("[data-post-action]").evaluateAll(buttons => buttons.map(button => { const r = button.getBoundingClientRect(); return { id: button.dataset.postAction, x: r.x + r.width / 2, y: r.y + 22, bottom: r.bottom }; }));
  assert(targets.every(target => target.bottom <= press.y - 42));
  for (const target of targets) {
    await dispatch("touchMove", [{ x: target.x, y: target.y }]);
    await touchPage.waitForFunction(id => document.querySelector(".chat-action-orbit .is-target")?.getAttribute("data-post-action") === id, target.id);
    assert.equal(await menu.locator(".is-target").count(), 1);
  }
  await dispatch("touchMove", [{ x: 8, y: press.y }]);
  await touchPage.waitForFunction(() => !document.querySelector(".chat-action-orbit .is-target"));
  await touchPage.waitForTimeout(150);
  assert(await menu.locator(".post-action-disc").evaluateAll(discs => discs.every(disc => { const transform = new DOMMatrixReadOnly(getComputedStyle(disc).transform); return Math.abs(transform.m42) < .1 && Math.abs(transform.m11 - 1) < .01; })));
  await dispatch("touchEnd", []);
  assert.equal(await touchPage.evaluate(() => window.attachmentValidation.sent.length), 0);
  assert.equal(await touchPage.evaluate(() => getSelection().toString()), "");
  console.log("PASS native touch slides across every reaction/command, resets all lifted discs and keeps text unselected; menu clears the thumb");
  await dispatch("touchStart", [{ x: 8, y: press.y }]); await dispatch("touchEnd", []); await menu.waitFor({ state: "detached" });
  for (let i = 0; i < 4; i++) {
    await hold();
    const target = await menu.locator('[data-post-action="reaction-❤️"]').boundingBox();
    await dispatch("touchMove", [{ x: target.x + target.width / 2, y: target.y + 22 }]);
    await dispatch("touchEnd", []); await menu.waitFor({ state: "detached" });
  }
  assert.equal(await touchPage.evaluate(() => window.attachmentValidation.sent.length), 4);
  assert.equal(await touchPage.locator(".chat-reply-preview").count(), 0);
  await hold(); await dispatch("touchCancel", []); await menu.waitFor({ state: "detached" });
  await hold(); await dispatch("touchStart", [press, { x: press.x + 30, y: press.y }]); await dispatch("touchEnd", []); await menu.waitFor({ state: "detached" });
  console.log("PASS repeated holds, lift-to-select, cancellation and second-finger interruption recover without duplicate actions or swipe replies");

  const clip = join(bundle, "thumbnail.mp4");
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x4fbd91:s=160x96:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", clip]);
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64");
  await touchPage.goto(base);
  await touchPage.getByRole("button", { name: "Remove first.png", exact: true }).waitFor();
  await touchPage.locator('.chat-composer input[type="file"]').setInputFiles([
    ...Array.from({ length: 6 }, (_, i) => ({ name: `photo-${i}.png`, mimeType: "image/png", buffer: pixel })),
    { name: "clip.mp4", mimeType: "video/mp4", buffer: await readFile(clip) },
  ]);
  await touchPage.getByRole("button", { name: "Remove clip.mp4", exact: true }).waitFor();
  const rail = touchPage.getByRole("region", { name: "Attachments to send" });
  assert.equal(await rail.locator("figure").count(), 8);
  await touchPage.waitForFunction(() => document.querySelector('.chat-draft-attachment img')?.naturalWidth > 0);
  const r = await rail.boundingBox(), y = r.y + 38;
  await dispatch("touchStart", [{ x: r.x + r.width - 20, y }]);
  for (let x = r.x + r.width - 50; x > r.x + 25; x -= 35) { await dispatch("touchMove", [{ x, y }]); }
  await dispatch("touchEnd", []);
  await touchPage.waitForFunction(() => document.querySelector('.chat-attachment-drafts').scrollLeft > 0);
  await rail.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await touchPage.waitForFunction(() => { const video = document.querySelector('.chat-draft-attachment video'); return video?.readyState >= 2 && video.videoWidth > 0; });
  assert(await rail.locator("video").evaluate(video => video.paused && video.muted && !video.autoplay));
  assert.deepEqual(await touchPage.evaluate(() => window.attachmentValidation.downloads), ["first"]);
  assert(await touchPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await touchPage.getByRole("button", { name: "Remove clip.mp4", exact: true }).click();
  assert.equal(await touchPage.evaluate(() => window.attachmentValidation.sent.length), 0);
  await touchPage.getByRole("button", { name: "Send message", exact: true }).click();
  assert.equal(await touchPage.evaluate(() => window.attachmentValidation.sent[0][2].content.attachments.length), 7);
  console.log("PASS eight square previews stay in one native horizontal rail; real image/video frames load, new uploads avoid redownload, remove does not send");
  assert.deepEqual(errors, []); console.log("PASS no uncaught browser errors");
} finally { await browser?.close(); server.close(); }
