#!/usr/bin/env node
// The caller must stop database writers before snapshot mode. Never open the
// read-only source with SQLite: WAL recovery can require writable side files.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

function databases(sourceDir, service) {
  assert(["sponsor", "indexer"].includes(service), "Unknown database service");
  const names = fs.readdirSync(sourceDir).filter(name => /\.sqlite(?:\.[A-Za-z]+)?$/.test(name)).sort();
  assert(names.length, `No ${service} SQLite databases found in ${sourceDir}`);
  for (const name of names) {
    assert(fs.lstatSync(path.join(sourceDir, name)).isFile(), `Unexpected database entry: ${name}`);
    const fd = fs.openSync(path.join(sourceDir, name), "r");
    fs.closeSync(fd);
  }
  return names;
}

function syncFile(filename) {
  const fd = fs.openSync(filename, "r");
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

export function preflightDatabaseBackup(sourceDir, backupDir, service) {
  const names = databases(sourceDir, service);
  const probe = fs.mkdtempSync(path.join(backupDir, ".sqlite-probe-"));
  try {
    const db = new DatabaseSync(path.join(probe, "probe.sqlite"));
    try { db.exec("CREATE TABLE probe(value INTEGER); INSERT INTO probe VALUES (1)"); }
    finally { db.close(); }
    syncFile(path.join(probe, "probe.sqlite"));
  } finally { fs.rmSync(probe, { recursive: true, force: true }); }
  return names.length;
}

export function snapshotServiceDatabases(sourceDir, backupDir, service) {
  const names = databases(sourceDir, service);
  const completed = [];
  for (const name of names) {
    const target = path.join(backupDir, `${service}-${name}`);
    assert(!fs.existsSync(target), `Preserve the existing backup: ${target}`);
    const stage = fs.mkdtempSync(path.join(backupDir, ".sqlite-stage-"));
    const copy = path.join(stage, name);
    try {
      // Writers are stopped, so these files form one stable snapshot. SQLite
      // rebuilds its SHM index in this writable directory from the copied WAL.
      for (const suffix of ["", "-wal", "-journal"]) {
        const source = path.join(sourceDir, name + suffix);
        if (!fs.existsSync(source)) continue;
        assert(fs.lstatSync(source).isFile(), `Unexpected journal entry: ${name + suffix}`);
        fs.copyFileSync(source, copy + suffix, fs.constants.COPYFILE_EXCL);
        fs.chmodSync(copy + suffix, 0o600);
      }
      const db = new DatabaseSync(copy);
      try {
        db.exec("PRAGMA synchronous=FULL");
        const checkpoint = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
        assert.equal(checkpoint.busy, 0, `Backup checkpoint is busy: ${name}`);
        const mode = db.prepare("PRAGMA journal_mode=DELETE").get();
        assert.equal(mode.journal_mode, "delete", `Backup needs a journal: ${name}`);
        const checks = db.prepare("PRAGMA quick_check").all();
        assert(checks.length === 1 && checks[0].quick_check === "ok", `Backup validation failed: ${name}`);
      } finally { db.close(); }
      syncFile(copy);
      fs.renameSync(copy, target);
      syncFile(backupDir);
      completed.push(target);
      console.log(`Saved verified ${service} database: ${path.basename(target)}`);
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }
  return completed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const [mode, service, sourceDir, backupDir] = process.argv.slice(2);
  assert(["preflight", "snapshot"].includes(mode) && sourceDir && backupDir,
    "Use: snapshot-service-databases.mjs preflight|snapshot sponsor|indexer SOURCE BACKUP");
  if (mode === "preflight") {
    const count = preflightDatabaseBackup(sourceDir, backupDir, service);
    console.log(`Backup storage ready for ${service}: ${count} databases`);
  } else snapshotServiceDatabases(sourceDir, backupDir, service);
}
