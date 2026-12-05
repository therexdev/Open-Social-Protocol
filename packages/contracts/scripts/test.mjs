#!/usr/bin/env node
// Run as-pect + Koinos mock VM unit tests for every contract directory.
//
//   node scripts/test.mjs            all contracts
//   node scripts/test.mjs identity   one contract
//
// The as-pect asconfig is generated per contract with absolute paths so it works
// with npm workspace hoisting (no node_modules inside the contract directory).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACTS } from "./build.mjs";
import { contractTestsPassed } from "./test-result.mjs";
import { KOINOS_DISABLED_FEATURES } from "./wasm-compat.mjs";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "..");
const repoRoot = resolve(pkgRoot, "..", "..");

function bin(name) {
  for (const c of [join(pkgRoot, "node_modules", ".bin", name), join(repoRoot, "node_modules", ".bin", name)]) {
    if (existsSync(c)) return c;
  }
  throw new Error(`binary not found: ${name}`);
}

function pkgDir(name) {
  // Packages with strict "exports" cannot be resolved via require.resolve; probe the tree.
  for (const base of [pkgRoot, repoRoot]) {
    const candidate = join(base, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
  }
  throw new Error(`package not found: ${name}`);
}

const aspectAssemblyIndex = join(pkgDir("@as-pect/assembly"), "assembly", "index.ts");
let coversLib = null;
try {
  coversLib = join(pkgDir("@as-covers/assembly"), "index.ts");
} catch {
  coversLib = null;
}

function writeAsconfig(dir) {
  const out = join(dir, "build");
  mkdirSync(out, { recursive: true });
  const config = {
    targets: {
      coverage: {
        ...(coversLib ? { lib: [coversLib] } : {}),
        transform: ["@as-covers/transform", "@as-pect/transform"],
      },
      noCoverage: { transform: ["@as-pect/transform"] },
    },
    options: {
      disable: KOINOS_DISABLED_FEATURES,
      exportMemory: true,
      outFile: "output.wasm",
      textFile: "output.wat",
      bindings: "raw",
      exportStart: "_start",
      exportRuntime: true,
      use: ["RTRACE=1"],
      debug: true,
      // Revert fixtures reuse one VM. Host-thrown reverts retain AS shadow-stack
      // frames; the real chain starts each invocation with a fresh stack.
      stackSize: 128 * 1024,
      exportTable: true,
    },
    extends: "../asconfig.json",
    entries: [aspectAssemblyIndex],
  };
  const file = join(out, "as-pect.asconfig.json");
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return file;
}

const only = process.argv[2];
let failed = false;
// These contracts exercise complete compiled invocations, including signatures
// and transaction rollback, rather than an empty as-pect fixture directory.
const wasmChecks = {
  chat_groups: ["scripts/test-chat-contract.ts"],
  claims: ["scripts/test-claims-contract.ts", "scripts/test-claims-integration.ts"],
};
for (const name of only ? [only] : CONTRACTS) {
  const dir = join(pkgRoot, name);
  if (wasmChecks[name]) {
    console.log(`\n[contracts] testing ${name} compiled WASM`);
    for (const script of wasmChecks[name]) {
      const res = spawnSync(process.execPath, ["--import", "tsx", join(repoRoot, script)], {
        cwd: repoRoot, stdio: "inherit", env: { ...process.env,
          CHAT_GROUPS_WASM_PATH: join(pkgRoot, "build/debug/chat_groups.wasm"),
          CLAIMS_WASM_PATH: join(pkgRoot, "build/debug/claims.wasm"),
          PUBLICATIONS_WASM_PATH: join(pkgRoot, "build/debug/publications.wasm"),
        },
      });
      if (res.status !== 0) failed = true;
    }
    continue;
  }
  if (!existsSync(join(dir, "as-pect.config.js"))) continue;
  if (!existsSync(join(dir, "assembly", "index.ts"))) {
    console.error(`[contracts] ${name}: run scripts/build.mjs first (assembly/index.ts missing)`);
    failed = true;
    continue;
  }
  console.log(`\n[contracts] testing ${name}`);
  const asconfig = writeAsconfig(dir);
  const res = spawnSync(bin("asp"), ["--config", "as-pect.config.js", "--as-config", asconfig], {
    cwd: dir,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, OSP_ASPECT_ASSEMBLY_INDEX: aspectAssemblyIndex },
  });
  process.stdout.write(res.stdout ?? "");
  process.stderr.write(res.stderr ?? "");
  // as-pect 8 can exit zero even when assertions fail. Require its actual summary.
  if (!contractTestsPassed(res.status, res.stdout ?? "")) failed = true;
}
// Allow buffered CI output to finish so failures and summaries remain visible.
process.exitCode = failed ? 1 : 0;
