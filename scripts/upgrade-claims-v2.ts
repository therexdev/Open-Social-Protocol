/** Operator-run upgrade. Never called by frontend builds or tests. */
if (process.argv.some(arg => arg === "--rules-version" || arg.startsWith("--rules-version="))) throw Error("This entry point only upgrades Claims rules v2.");
process.argv.push("--rules-version", "2");
await import("./deploy-claims.ts");
export {};
