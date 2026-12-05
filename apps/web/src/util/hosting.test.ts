import { expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostingBase, hostingBuild } from "../../hosting-build";
it("normalizes a root or nested hosting folder and rejects ambiguous URL syntax", () => {
  expect(hostingBase()).toBe("/");
  expect(hostingBase("/dev/temp/DB568")).toBe("/dev/temp/DB568/");
  expect(hostingBase("/dev/temp/DB568/")).toBe("/dev/temp/DB568/");
  for (const base of ["./", "//host/", "/../", "/folder?query", "/folder#hash", "/folder name/"]) expect(() => hostingBase(base)).toThrow();
});

it.each(["/", "/dev/temp/DB568/"])("ships the permanent Groups redirect before SPA fallback at %s", base => {
  const out = mkdtempSync(join(tmpdir(), "osp-hosting-"));
  try {
    mkdirSync(join(out, "privacy"));
    writeFileSync(join(out, "privacy/index.html"), '<a href="/">Home</a>');
    writeFileSync(join(out, "manifest.webmanifest"), JSON.stringify({ icons: [], shortcuts: [] }));
    writeFileSync(join(out, "release.json"), "{}");
    writeFileSync(join(out, ".htaccess"), readFileSync(join(process.cwd(), "public/.htaccess")));
    const plugin = hostingBuild();
    (plugin.configResolved as Function)({ root: out, build: { outDir: "." }, base });
    (plugin.writeBundle as Function)();
    const rules = readFileSync(join(out, ".htaccess"), "utf8");
    const redirect = `RewriteRule ^groups/?$ ${base}spaces [R=301,L,NE]`;
    expect(rules).toContain(redirect);
    expect(rules.indexOf(redirect)).toBeLessThan(rules.indexOf("RewriteRule ^index"));
    expect(rules).toContain(`RewriteRule . ${base}index.html [L]`);
    expect(rules).not.toContain("QSD");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
