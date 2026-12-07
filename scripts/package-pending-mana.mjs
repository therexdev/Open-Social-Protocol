// Patch the shipped 0.15.17 app without rebuilding its independently shipped UI.
// The recovery method and predicates are compiled directly from the tested source.
// node scripts/package-pending-mana.mjs BASE.zip OUTPUT.zip STAGING_DIRECTORY
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [source, destination, staging] = process.argv.slice(2);
assert(source && destination && staging, "Usage: package-pending-mana.mjs BASE.zip OUTPUT.zip STAGING_DIRECTORY");
const encoded = JSON.parse(execFileSync("python3", ["-c", `import sys,zipfile,json,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 print(json.dumps({i.filename:base64.b64encode(z.read(i)).decode() for i in z.infolist() if not i.is_dir()}))`, source], { maxBuffer: 40_000_000 }));
const files = new Map(Object.entries(encoded).map(([name, value]) => [name, Buffer.from(value, "base64")]));
const release = JSON.parse(files.get("release.json"));
assert.equal(release.release, "mobile-notification-details-0.15.17", "Use the verified latest hosting package as the base");
const parse = (name, code) => {
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, name.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  assert.equal(file.parseDiagnostics.length, 0, `Invalid syntax in ${name}`);
  return file;
};
const nodes = (file, test) => {
  const found = [];
  const walk = node => { if (test(node)) found.push(node); ts.forEachChild(node, walk); };
  walk(file); return found;
};
const one = (values, label) => { assert.equal(values.length, 1, `Expected one ${label}, got ${values.length}`); return values[0]; };
const compile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const edit = (code, changes) => changes.sort((a, b) => b.start - a.start).reduce((result, c) => result.slice(0, c.start) + c.text + result.slice(c.end), code);
const namedFunction = (file, name) => one(nodes(file, n => ts.isFunctionDeclaration(n) && n.name?.text === name), name);
const sdkSource = parse("protocolClient.ts", fs.readFileSync(path.join(root, "packages/sdk/src/client/protocolClient.ts"), "utf8"));
const pendingName = "__ospPendingResources18", sponsorName = "__ospPendingSponsor18", messageName = "__ospPendingManaMessage18";
const pending = compile(namedFunction(sdkSource, "isPendingAccountResourcesError").getText()).replace(/export /g, "").replace(/\bisPendingAccountResourcesError\b/g, pendingName);
const sourceClass = one(nodes(sdkSource, n => ts.isClassDeclaration(n) && n.name?.text === "ProtocolClient"), "ProtocolClient source");
const method = one(sourceClass.members.filter(n => n.name?.getText() === "broadcastSelfPay"), "recovery method");
const compiled = parse("method.js", compile(`class Recovery { ${method.getText()} }`));
let recovery = one(nodes(compiled, ts.isMethodDeclaration), "compiled recovery method").getText();
const sdkPath = one([...files.keys()].filter(n => n.endsWith(".js") && files.get(n).includes(Buffer.from("async submit(")) && files.get(n).includes(Buffer.from("selfPayFallback"))), "SDK bundle");
let sdk = files.get(sdkPath).toString();
assert(!sdk.includes(pendingName));
const sdkAst = parse("sdk.js", sdk);
const sdkClass = one(nodes(sdkAst, n => ts.isClassExpression(n) && ["submit", "prepare", "simulate", "broadcast"].every(name => n.members.some(m => m.name?.getText() === name))), "SDK class");
const broadcast = sdkClass.members.find(n => n.name?.getText() === "broadcast");
const checks = nodes(broadcast, n => ts.isCallExpression(n) && ts.isIdentifier(n.expression));
assert.equal(checks.length, 2, "Expected receipt-known and non-reverted checks");
const insufficient = one(nodes(sdkAst, n => ts.isVariableDeclaration(n) && n.initializer && ts.isClassExpression(n.initializer) && n.initializer.members.some(m => m.name?.getText() === "name" && m.initializer?.text === "InsufficientManaError")), "Mana error class").name.getText();
recovery = recovery.replace(/\bisPendingAccountResourcesError\b/g, pendingName).replace(/\bassertNotReverted\b/g, checks[1].expression.getText()).replace(/\bInsufficientManaError\b/g, insufficient);
const submit = sdkClass.members.find(n => n.name?.getText() === "submit");
const call = one(nodes(submit, n => ts.isCallExpression(n) && n.expression.getText() === "this.broadcast"), "self-pay broadcast");
sdk = pending + edit(sdk, [
  { start: submit.getStart(), end: submit.getStart(), text: recovery + "\n" },
  { start: call.getStart(), end: call.getEnd(), text: `this.broadcastSelfPay(${call.arguments[0].getText()},${submit.parameters[0].name.getText()})` },
]);
parse("patched-sdk.js", sdk);

const sessionPath = one([...files.keys()].filter(n => n.endsWith(".js") && files.get(n).includes(Buffer.from("Your account cannot pay for this action"))), "submission bundle");
let session = files.get(sessionPath).toString();
const sessionAst = parse("session.js", session);
const functions = nodes(sessionAst, ts.isFunctionDeclaration);
const humanize = one(functions.filter(n => n.getText().includes("Your account cannot pay for this action")), "human error formatter");
const sponsorWording = one(functions.filter(n => n.getText().includes("Another transaction is still updating this account")), "sponsor wording");
const unsent = one(functions.filter(n => n.getText().includes("TransactionOutcomeUnknownError|TransactionRevertedError")), "unsent retry classifier");
const sponsorAlias = unsent.getText().match(/instanceof\s+(\w+)&&\w+\.category===/)?.[1];
const actionAlias = unsent.getText().match(/instanceof\s+(\w+)\?\w+\.cause:/)?.[1];
assert(sponsorAlias && actionAlias, "Expected existing SDK error aliases");
const submitSource = parse("submit.ts", fs.readFileSync(path.join(root, "apps/web/src/tx/submit.ts"), "utf8"));
const sourceSponsor = one(nodes(submitSource, n => ts.isVariableDeclaration(n) && n.name.getText() === "pendingSponsorMana"), "sponsor predicate");
const sponsorPredicate = compile(`const ${sourceSponsor.getText()};`).replace(/\bpendingSponsorMana\b/g, sponsorName).replace(/\bSponsorError\b/g, sponsorAlias);
const message = one(nodes(submitSource, n => ts.isVariableDeclaration(n) && n.name.getText() === "PENDING_MANA_MESSAGE"), "pending wording").initializer.text;
const changes = [humanize, sponsorWording].map(n => ({ start: n.body.getStart() + 1, end: n.body.getStart() + 1,
  text: `if(${pendingName}(${n.parameters[0].name.getText()})||${sponsorName}(${n.parameters[0].name.getText()}))return ${messageName};` }));
const input = unsent.parameters[0].name.getText();
changes.push({ start: unsent.body.getStart() + 1, end: unsent.body.getStart() + 1, text: `const __ospCause=${input} instanceof ${actionAlias}?${input}.cause:${input};if(!(__ospCause instanceof Error&&/TransactionOutcomeUnknownError|TransactionRevertedError/.test(__ospCause.name))&&(${pendingName}(__ospCause)||${sponsorName}(__ospCause)))return Date.now()+3000;` });
session = pending + sponsorPredicate + `const ${messageName}=${JSON.stringify(message)};\n` + edit(session, changes);
parse("patched-session.js", session);

const patched = new Map([[sdkPath, Buffer.from(sdk)], [sessionPath, Buffer.from(session)]]);
// Rename every dependent asset. Keep original files for sessions still running the old app.
const renamed = new Map([...patched.keys()].map(n => [n, "assets/mana18-" + path.basename(n)]));
let added;
do {
  added = false;
  for (const [name, bytes] of files) {
    if (!name.startsWith("assets/") || !/\.(js|css)$/.test(name) || renamed.has(name)) continue;
    if ([...renamed.keys()].some(old => bytes.includes(Buffer.from(path.basename(old))))) {
      renamed.set(name, "assets/mana18-" + path.basename(name)); added = true;
    }
  }
} while (added);
const rewrite = code => { for (const [old, next] of renamed) code = code.replaceAll(path.basename(old), path.basename(next)); return code; };
const writes = new Map();
for (const [old, next] of renamed) writes.set(next, Buffer.from(rewrite((patched.get(old) ?? files.get(old)).toString())));
for (const [name, bytes] of files) {
  if (!/\.(html|php)$/.test(name)) continue;
  const updated = rewrite(bytes.toString());
  if (updated !== bytes.toString()) writes.set(name, Buffer.from(updated));
}
let worker = files.get("sw.js").toString();
for (const constant of ["FILES", "PRECACHE"]) {
  const expression = new RegExp(`^const ${constant} = (.+);$`, "m");
  const value = JSON.parse(one([...worker.matchAll(new RegExp(expression.source, "gm"))], `worker ${constant}`)[1]);
  worker = worker.replace(expression, `const ${constant} = ${JSON.stringify(value.map(rewrite))};`);
}
const digest = createHash("sha256").update(worker);
for (const [name, bytes] of [...writes].sort()) digest.update(name).update(bytes);
const cacheExpression = /^const CACHE = PREFIX \+ (.+);$/m;
assert(cacheExpression.test(worker), "Missing worker cache version");
worker = worker.replace(cacheExpression, `const CACHE = PREFIX + ${JSON.stringify(digest.digest("hex").slice(0, 16))};`);
writes.set("sw.js", Buffer.from(worker));
Object.assign(release, { release: "appreciation-pending-mana-0.15.18", measuredSelfPayManaRecovery: 1, pendingManaRetryQueue: 1 });
writes.set("release.json", Buffer.from(JSON.stringify(release, null, 2) + "\n"));
const payload = Object.fromEntries([...writes].map(([name, bytes]) => [name, bytes.toString("base64")]));
execFileSync("python3", ["-c", `import sys,zipfile,json,base64,pathlib
updates={n:base64.b64decode(v) for n,v in json.load(sys.stdin).items()}
stage=pathlib.Path(sys.argv[3]); stage.mkdir(parents=True,exist_ok=False)
with zipfile.ZipFile(sys.argv[1]) as original, zipfile.ZipFile(sys.argv[2],'x',compression=zipfile.ZIP_DEFLATED) as output:
 for entry in original.infolist():
  data=updates.get(entry.filename,original.read(entry))
  output.writestr(entry,data)
 for name,data in updates.items():
  if name not in original.namelist(): output.writestr(name,data)
with zipfile.ZipFile(sys.argv[1]) as original, zipfile.ZipFile(sys.argv[2]) as output:
 assert output.testzip() is None
 for name in original.namelist():
  if name not in updates: assert original.read(name)==output.read(name),name
 for name in output.namelist():
  p=stage/name
  assert p.resolve().is_relative_to(stage.resolve())
  if name.endswith('/'): p.mkdir(parents=True,exist_ok=True)
  else: p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(output.read(name))
`, source, destination, staging], { input: JSON.stringify(payload), maxBuffer: 40_000_000 });
console.log(JSON.stringify({ destination, staging, patched: [sdkPath, sessionPath], newAssets: renamed.size, allOtherAssetsPreserved: true }));
