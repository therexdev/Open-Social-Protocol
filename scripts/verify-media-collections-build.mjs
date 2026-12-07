#!/usr/bin/env node
// Check the built runtime without opening a port, reading credentials or using the network.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";

const root = new URL("../", import.meta.url);
for (const path of [
  "packages/proto/dist/index.js",
  "packages/sdk/dist/index.js",
  "apps/sponsor/dist/main.js",
  "apps/indexer/dist/main.js",
  "apps/chat/dist/main.js",
  "scripts/upgrade-media-collections.ts",
]) {
  assert((await stat(new URL(path, root))).isFile(), `Missing release runtime: ${path}`);
}

const { registerPublicationJobs } = await import("../apps/sponsor/dist/publicationJobs.js");
assert.equal(typeof registerPublicationJobs, "function", "Missing publication job worker");
await import("../apps/sponsor/dist/server.js");
await import("../apps/chat/dist/store.js");
const { IndexerDb } = await import("../apps/indexer/dist/index.js");
const db = IndexerDb.memory();
try {
  assert.equal(db.schemaVersion, 11, "Wrong indexer schema");
} finally {
  db.close();
}

const wasm = await readFile(new URL("packages/contracts/build/release/publications.wasm", root));
assert.deepEqual(wasm.subarray(0, 8), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]), "Invalid Publications WASM");
const abi = JSON.parse(await readFile(new URL("packages/contracts/build/release/publications.abi", root), "utf8"));
assert(abi.methods?.get_library_version, "Missing Publications capability method");
console.log("Media release verified: publication jobs, schema 11, service entrypoints and contract artifacts.");
