import { describe, expect, it, vi } from "vitest";
import { shellFiles } from "../../pwa-build";
import { schedulePwaRegistration } from "./schedule";

describe("startup download scheduling", () => {
  it("precaches the entry and its static imports, leaving editor and messaging chunks on demand", () => {
    const files = ["/index.html", "/manifest.webmanifest", "/favicon.svg", "/assets/main.js", "/assets/crypto.js", "/assets/app.css", "/assets/editor.js", "/assets/messaging.wasm", "/icons/app.png"];
    const html = '<script type="module" src="/assets/main.js"></script><link rel="modulepreload" href="/assets/crypto.js"><link rel="stylesheet" href="/assets/app.css"><link href="https://elsewhere.test/assets/external.js">';
    expect(shellFiles(html, files)).toEqual(["/index.html", "/manifest.webmanifest", "/favicon.svg", "/assets/main.js", "/assets/crypto.js", "/assets/app.css"]);
  });
  it("waits for load and an idle callback before starting registration", () => {
    const register = vi.fn(), listen = vi.fn(), idle = vi.fn();
    const win = { addEventListener: listen, requestIdleCallback: idle } as unknown as Window;
    schedulePwaRegistration(register, win, { readyState: "loading" } as Document);
    expect(register).not.toHaveBeenCalled();
    expect(idle).not.toHaveBeenCalled();
    expect(listen).toHaveBeenCalledWith("load", expect.any(Function), { once: true });
    listen.mock.calls[0]![1]();
    expect(idle).toHaveBeenCalledWith(register, { timeout: 5000 });
    expect(register).not.toHaveBeenCalled();
    idle.mock.calls[0]![0]();
    expect(register).toHaveBeenCalledOnce();
  });
  it("uses a delayed fallback when idle callbacks are unsupported", () => {
    const register = vi.fn(), timer = vi.fn();
    schedulePwaRegistration(register, { setTimeout: timer } as unknown as Window, { readyState: "complete" } as Document);
    expect(timer).toHaveBeenCalledWith(register, 2000);
    expect(register).not.toHaveBeenCalled();
  });
});

it("precaches the preview shell from its hosting folder", () => {
  const base = "/dev/temp/DB568/";
  const files = ["index.html", "manifest.webmanifest", "favicon.svg", "assets/main.js", "assets/app.css", "assets/games.js"].map(path => base + path);
  const html = `<script src="${base}assets/main.js"></script><link href="${base}assets/app.css"><script src="/assets/main.js"></script>`;
  expect(shellFiles(html, files, base)).toEqual(files.slice(0, 5));
});
