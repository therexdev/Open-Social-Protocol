// Exercise the shipped SPA with saved empty overrides, without injecting services or ENV.
// jsdom verifies behavior; this is not a visual/browser-acceptance test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const dist = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL("../dist/", import.meta.url));
const base = JSON.parse(readFileSync(path.join(dist, "manifest.webmanifest"), "utf8")).scope;
const appPath = path => base + path.replace(/^\//, "");
const html = readFileSync(path.join(dist, "index.html"), "utf8");
assert.ok(html.includes("<!--osp-social-start-->") && html.includes("<!--osp-social-end-->"), "Crawler metadata replacement markers are missing");
const previewHandler = readFileSync(path.join(dist, "post-preview.php"), "utf8");
assert.ok(!previewHandler.includes("__OSP_PREVIEW_CONFIG__"), "Crawler handler still has an unresolved build placeholder");
assert.match(readFileSync(path.join(dist, ".htaccess"), "utf8"), /RewriteRule \^post\/.*post-preview\.php/, "Post routing must serve initial HTML metadata");
assert.ok(readFileSync(path.join(dist, ".htaccess"), "utf8").includes(`RewriteRule ^(messages|chats)/legacy(/.*)?$ ${base}chats [R=301,L,NE]`), "Retired chat pages need permanent redirects to Chats");
const socialCard = readFileSync(path.join(dist, "social-card.png"));
assert.equal(socialCard.readUInt32BE(16), 1200); assert.equal(socialCard.readUInt32BE(20), 630);
const dom = new JSDOM(html, { url: `https://opensocial.test${base}people?q=Rex`, pretendToBeVisual: true });
const person = { account: "1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4", profileUri: "data:application/x-osp-profile;base64,CAESA1JleA==" };
const errors = [];
const requests = [];
const timers = new Set();
const pending = [];
const doc = dom.window.document;
dom.window.localStorage.setItem("osp.web.settings", JSON.stringify({ network: process.env.VITE_OSP_NETWORK || "harbinger", indexerUrl: "", sponsorUrls: [], rpcUrls: [], payment: "sponsor-then-self", appearanceColor: "black" }));
const matchMedia = query => ({ media: query, matches: false, addEventListener() {}, removeEventListener() {} });
const fetch = async input => {
  const url = new URL(String(input), dom.window.location.href);
  // Vite may split its runtime into a modulepreload asset. Serve the actual
  // built bytes here just as the static host does, without treating it as an API.
  if (url.origin === dom.window.location.origin && /^assets\/[\w.-]+\.js$/.test(url.pathname.slice(base.length)))
    return new Response(readFileSync(path.join(dist, url.pathname.slice(base.length))), { headers: { "content-type": "text/javascript" } });
  requests.push(url);
  if (url.pathname === "/api/accounts/config") return new Response(JSON.stringify({
    enabled: true, googleClientId: "smoke-test-client", xEnabled: true,
    facebookEnabled: true, metamaskEnabled: true, emailEnabled: true,
  }), { headers: { "content-type": "application/json" } });
  // Hold the response until assertions have observed the actual request destination.
  if (url.pathname === "/v1/people") return new Promise(resolve => pending.push(() => resolve(new Response(JSON.stringify({ items: [person] })))));
  throw new Error(`Unexpected network request: ${url.href}`);
};
const context = vm.createContext({
  window: dom.window, document: doc, navigator: dom.window.navigator, location: dom.window.location,
  localStorage: dom.window.localStorage, history: dom.window.history, matchMedia, scrollTo() {},
  Event: dom.window.Event, CustomEvent: dom.window.CustomEvent, Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement,
  HTMLDialogElement: dom.window.HTMLDialogElement, MutationObserver: dom.window.MutationObserver,
  TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, URL, URLSearchParams, AbortController, AbortSignal,
  Request, Response, Headers, crypto: globalThis.crypto, fetch, structuredClone, performance, queueMicrotask,
  console: { ...console, error: (...args) => errors.push(args.map(String).join(" ")) },
  addEventListener: dom.window.addEventListener.bind(dom.window), removeEventListener: dom.window.removeEventListener.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window), cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  setTimeout(fn, ms) { const id = setTimeout(fn, ms); timers.add(id); return id; }, clearTimeout,
  setInterval(fn, ms) { const id = setInterval(fn, ms); timers.add(id); return id; }, clearInterval,
});
context.window = context.self = context;
const modules = new Map();
function moduleAt(filename) {
  if (!modules.has(filename)) modules.set(filename, new vm.SourceTextModule(readFileSync(filename, "utf8"), { context, identifier: filename }));
  return modules.get(filename);
}
const settle = () => new Promise(resolve => setTimeout(resolve, 30));
try {
  const appearance = doc.head.querySelector('#osp-appearance-init');
  assert.ok(appearance, "The saved appearance must initialize in the document head");
  vm.runInContext(appearance.textContent, context);
  assert.equal(doc.documentElement.dataset.appearance, "black", "Dark mode must restore before React loads");
  assert.equal(doc.querySelector('meta[name="theme-color"]')?.content, "#111315");
  const entry = moduleAt(path.join(dist, doc.querySelector('script[type="module"]').getAttribute("src").slice(base.length)));
  await entry.link((specifier, parent) => moduleAt(path.resolve(path.dirname(parent.identifier), specifier)));
  await entry.evaluate();
  for (let i = 0; i < 35 && !requests.some(url => url.pathname === "/v1/people"); i++) await settle();
  assert.ok(!doc.body.textContent.includes("No indexer is configured"), "Release has no indexer configured");
  const people = requests.find(url => url.pathname === "/v1/people");
  assert.ok(people, "Shipped app never requested the nickname search API");
  assert.equal(people.searchParams.get("query"), "Rex", "Nickname query was not sent to the indexer");
  assert.ok(people.protocol === "https:" || people.hostname === "localhost" || people.hostname === "127.0.0.1", "Invalid indexer endpoint");
  pending.splice(0).forEach(resolve => resolve());
  for (let i = 0; i < 20 && !doc.querySelector(".person-result"); i++) await settle();
  assert.equal(doc.querySelector(".person-result strong")?.textContent, "Rex", "Shipped app could not decode the person's display name");
  assert.equal(doc.querySelector(".person-result a.person-copy")?.getAttribute("href"), appPath(`u/${person.account}`), "Name does not link to the selected account");
  assert.equal(doc.querySelector(`.sidebar a[href="${base}account"]`)?.textContent, "Members");
  doc.querySelector('button[aria-label="Collapse sidebar"]').click(); await settle();
  assert.ok(doc.querySelector('.app.sidebar-collapsed'), "Desktop navigation must collapse");
  assert.equal(JSON.parse(dom.window.localStorage.getItem("osp.web.settings")).sidebarCollapsed, true);
  doc.querySelector('button[aria-label="Expand sidebar"]').click(); await settle();
  assert.ok(doc.querySelector('.app.sidebar-expanded'), "Desktop navigation must expand again");
  // Inspect the effective sponsor through the real Settings UI, not a replacement resolver.
  doc.querySelector(`.sidebar a[href="${base}settings"]`).click();
  for (let i = 0; i < 20 && !doc.body.textContent.includes("Network and endpoints"); i++) await settle();
  const appearanceCategory = [...doc.querySelectorAll('.settings-nav button')].find(button => button.textContent.includes("Appearance"));
  assert.ok(appearanceCategory, "Settings must expose the theme picker");
  appearanceCategory.click(); await settle();
  assert.equal(doc.querySelectorAll('input[name="appearance-theme"]').length, 22);
  assert.equal(doc.querySelector('input[name="appearance-theme"]:checked')?.value, "black");
  assert.ok(!doc.body.textContent.includes("Prism Glass"));
  for (const theme of ["green", "blue", "indigo", "purple", "rose", "coral", "amber", "olive", "slate", "white", "black"]) {
    doc.querySelector(`input[name="appearance-theme"][value="${theme}"]`).click(); await settle();
    assert.equal(doc.documentElement.dataset.appearance, theme);
    assert.equal(doc.documentElement.dataset.glass, "liquid");
    assert.equal(doc.documentElement.style.colorScheme, theme === "black" ? "dark" : "light");
    assert.ok(doc.querySelector('.glass-backdrop'), "Glass themes must mount their background");
    assert.equal(JSON.parse(dom.window.localStorage.getItem("osp.web.settings")).appearanceColor, theme);
  }
  doc.querySelector('input[name="appearance-theme"][value="green"]').click(); await settle();
  assert.equal(doc.documentElement.dataset.appearance, "green");
  assert.equal(doc.documentElement.dataset.glass, "liquid");
  assert.ok(doc.querySelector('.glass-backdrop'), "Green keeps the same Liquid Glass background");
  assert.ok(doc.documentElement.style.getPropertyValue('--palette-surface'), "The default color must also initialize its glass palette");
  const networkCategory = [...doc.querySelectorAll('.settings-nav button')].find(button => button.textContent.includes("Network & endpoints"));
  assert.ok(networkCategory, "Settings navigation has no network category");
  networkCategory.click();
  for (let i = 0; i < 20 && doc.querySelector('section[aria-label="Network settings"]')?.hidden; i++) await settle();
  assert.equal(doc.querySelector('section[aria-label="Network settings"]')?.hidden, false, "Network settings did not open");
  const hint = [...doc.querySelectorAll(".field")].find(field => field.querySelector("label")?.textContent.includes("Sponsors"))?.querySelector(".hint")?.textContent;
  assert.ok(hint && !hint.includes("none") && hint.includes("http"), "Release has no sponsor configured");
  if (process.env.VITE_OSP_NETWORK === "mainnet") {
    assert.equal(doc.querySelector(".header-osat"), null, "Token-free release keeps usage counters out of the header");
    assert.ok(!doc.querySelector(".header-osat")?.textContent.includes("OSAT"), "Token-free release must not display an OSAT balance");
  }
  // Exercise the actual built sign-in screen, including the destination of its
  // configuration request. A missing build variable previously hid every provider.
  dom.window.history.pushState({}, "", appPath("account-access"));
  dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate"));
  for (let i = 0; i < 35 && !doc.querySelector('[aria-label="Sign-in options"]'); i++) await settle();
  const accounts = requests.find(url => url.pathname === "/api/accounts/config");
  assert.ok(accounts, "Shipped sign-in screen never requested the account service");
  const configuredAccounts = (process.env.VITE_OSP_ACCOUNTS_URL || "").trim();
  const expectedAccounts = configuredAccounts || (process.env.VITE_OSP_NETWORK === "mainnet" ? "https://accounts.opensocial.online/api/accounts" : "/api/accounts");
  assert.equal(accounts.origin, new URL(expectedAccounts, dom.window.location.href).origin, "Release requests sign-in configuration from the wrong host");
  const signIn = doc.querySelector('[aria-label="Sign-in options"]');
  assert.ok(signIn, "The release hides online sign-in despite an enabled account service");
  for (const name of ["Google", "X", "Facebook", "MetaMask"]) assert.ok(signIn.textContent.includes(name), `Missing ${name} sign-in option`);
  assert.ok(doc.querySelector('input[type="email"]'), "Email sign-in is missing");
  assert.deepEqual(errors, [], "Shipped app encountered runtime errors");
  console.log(`web dist smoke passed: indexer ${people.origin}, nickname search, sponsor, and online sign-in at ${accounts.origin} with Google, X, Facebook, MetaMask and email`);
} finally {
  pending.splice(0).forEach(resolve => resolve());
  for (const id of timers) { clearTimeout(id); clearInterval(id); }
  dom.window.close();
}
