// Exercise the actual patched release bytes, including recovery/journaling and UI wording.
// node --experimental-vm-modules scripts/smoke-pending-mana.mjs STAGING_DIRECTORY
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import ts from "typescript";
import { Signer } from "../packages/sdk/dist/index.js";
import { fakeProvider, fixtureDeployment } from "../packages/sdk/src/testing/fixtures.ts";

const dist = path.resolve(process.argv[2]);
const assets = fs.readdirSync(path.join(dist, "assets")).filter(n => n.startsWith("mana18-") && n.endsWith(".js"));
const find = term => {
  const matches = assets.filter(n => fs.readFileSync(path.join(dist, "assets", n), "utf8").includes(term));
  assert.equal(matches.length, 1, `Expected one asset with ${term}`);
  return path.join(dist, "assets", matches[0]);
};
const sdkPath = find("async broadcastSelfPay(");
const sessionPath = find("Your account cannot pay for this action");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://opensocial.test/" });
const context = vm.createContext({ console, window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  localStorage: dom.window.localStorage, location: dom.window.location, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer,
  URL, URLSearchParams, AbortController, AbortSignal, Request, Response, Headers, crypto, performance, structuredClone,
  setTimeout, clearTimeout, setInterval, clearInterval, fetch: () => { throw Error("Unexpected network access"); } });
context.window = context.self = context;
const modules = new Map();
function moduleAt(filename) {
  if (!modules.has(filename)) {
    let code = fs.readFileSync(filename, "utf8");
    if (filename === sessionPath) {
      // Export internal functions for assertions without changing their behavior.
      const file = ts.createSourceFile("session.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const functions = file.statements.filter(ts.isFunctionDeclaration);
      const humanize = functions.find(f => f.getText().includes("Your account cannot pay for this action"));
      const unsent = functions.find(f => f.getText().includes("TransactionOutcomeUnknownError|TransactionRevertedError"));
      assert(humanize && unsent);
      code += `\nexport { ${humanize.name.text} as __humanize, ${unsent.name.text} as __unsent };`;
    }
    modules.set(filename, new vm.SourceTextModule(code, { context, identifier: filename }));
  }
  return modules.get(filename);
}
try {
  const sdk = moduleAt(sdkPath);
  await sdk.link((name, parent) => moduleAt(path.resolve(path.dirname(parent.identifier), name)));
  await sdk.evaluate();
  const Client = Object.values(sdk.namespace).find(value => typeof value === "function" && value.prototype?.submit && value.prototype?.simulate && value.prototype?.broadcast);
  assert(Client, "Missing actual shipped ProtocolClient export");
  const RuntimeError = vm.runInContext("Error", context);
  const refusal = () => new RuntimeError('{"error":"insufficient pending account resources","code":104}');
  const signer = Signer.fromSeed("shipping pending mana test");
  for (const mode of ["recover", "timeout", "unknown-receipt", "simulation-timeout", "explicit"]) {
    const provider = fakeProvider({ onSend: (tx, broadcast) => {
      if (broadcast && mode === "timeout") throw new RuntimeError("connection lost after submission");
      if (broadcast && mode === "unknown-receipt") return { rpc_error: "timeout" };
      if (broadcast && tx.header.rc_limit === "500000000") throw refusal();
      if (!broadcast && mode === "simulation-timeout") return { rpc_error: "timeout" };
      return { rc_used: "100000" };
    } });
    const client = new Client({ rpc: provider, deployment: fixtureDeployment() });
    const op = await client.ops.publications.react({ actor: signer.getAddress(), post_id: new Uint8Array(32), reaction: 1 });
    const journal = [];
    const options = { operations: [op], signer, sponsor: null, beforeBroadcast: async tx => { journal.push(tx.id); }, ...(mode === "explicit" && { rcLimit: "500000000" }) };
    const result = await client.submit(options).catch(error => error);
    if (mode === "recover") {
      assert.equal(result.transaction.header.rc_limit, "120000");
      assert.deepEqual(provider.sent.map(s => s.broadcast), [true, false, true]);
      assert.equal(provider.sent[2].transaction.header.nonce, provider.sent[0].transaction.header.nonce);
      assert.notEqual(journal[0], journal[1]);
      assert.equal(journal[1], result.transaction.id);
    } else {
      assert.equal(provider.sent.filter(s => s.broadcast).length, 1, `${mode}: replayed a payment`);
      if (mode === "simulation-timeout") assert.equal(result.message, refusal().message);
    }
  }
  const session = moduleAt(sessionPath);
  await session.link((name, parent) => moduleAt(path.resolve(path.dirname(parent.identifier), name)));
  await session.evaluate();
  assert.match(session.namespace.__humanize(refusal()), /temporarily reserved/);
  assert(session.namespace.__unsent(refusal()) > Date.now());
  const unknown = new RuntimeError(refusal().message); unknown.name = "TransactionOutcomeUnknownError";
  assert.equal(session.namespace.__unsent(unknown), undefined);
  console.log("Shipped Mana recovery passed: measured retry, same nonce, replacement journal, explicit limits, unknown outcomes, simulation timeout and readable queue feedback");
} catch (error) {
  console.error(String(error.stack ?? error).split("\n").filter(line => line.length < 1200).join("\n"));
  process.exitCode = 1;
} finally { dom.window.close(); }
