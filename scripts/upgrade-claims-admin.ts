/** Operator-run only. App builds and tests never invoke this file. */
if (process.argv.some(arg => /^(--rules-version|--admin-corrections|--result-admin)(=|$)/.test(arg))) throw Error("Use set-claims-result-admin.ts to change the designated admin after upgrading.");
process.argv.push("--rules-version", "2", "--admin-corrections", "--result-admin", "1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4");
await import("./deploy-claims.ts");
export {};
