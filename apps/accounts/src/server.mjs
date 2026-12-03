import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  unlinkSync,
  openSync,
  closeSync,
  fsyncSync,
  appendFileSync,
  chmodSync,
  readdirSync,
} from "node:fs";
import path from "node:path";
import { OAuth2Client } from "google-auth-library";
import nodemailer from "nodemailer";
import { Signer } from "koilib";
import { verifyXCode } from "./x-oauth.mjs";
import { FACEBOOK_GRAPH_VERSION, FacebookOAuthError, verifyFacebookCode, parseFacebookSignedRequest } from "./facebook-oauth.mjs";
import {
  MetaMaskSignInError,
  normalizeMetaMaskAddress,
  normalizeMetaMaskChainId,
  buildMetaMaskMessage,
  verifyMetaMaskSignature,
} from "./metamask-signin.mjs";

const derive = promisify(scrypt);
const sha = (x) => createHash("sha256").update(x).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const DAY = 86400000;
const PREFIX = "/api/accounts";
const ACTIONS = new Set([
  "link-email",
  "link-google",
  "link-x",
  "link-facebook",
  "link-metamask",
  "links",
  "unlink",
  "discovery",
  "lookup",
  "sync",
]);
const genericMail = {
  ok: true,
  message:
    "If this address can be used, a confirmation email will arrive shortly.",
};
class Failure extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code, message) => {
  throw new Failure(status, code, message);
};
export function canonicalJson(value) {
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .filter((k) => value[k] !== undefined)
        .map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
function email(value) {
  if (
    typeof value !== "string" ||
    value.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  )
    fail(400, "invalid_email", "Enter a valid email address.");
  return value.trim().toLowerCase();
}
function password(value) {
  if (
    typeof value !== "string" ||
    value.length < 12 ||
    Buffer.byteLength(value) > 1024
  )
    fail(
      400,
      "invalid_password",
      "Use a password of at least 12 characters (maximum 1,024 bytes)."
    );
  return value;
}
async function passwordHash(value) {
  const salt = randomBytes(16),
    key = await derive(value, salt, 32, {
      N: 32768,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
  return salt.toString("hex") + ":" + key.toString("hex");
}
async function passwordValid(value, encoded) {
  const [salt, expected] = encoded.split(":");
  const key = await derive(value, Buffer.from(salt, "hex"), 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
  return timingSafeEqual(key, Buffer.from(expected, "hex"));
}
function validIdentity(value) {
  if (
    !value ||
    value.version !== 1 ||
    typeof value.seed !== "string" ||
    !/^[a-f\d]{64}$/i.test(value.seed) ||
    !Number.isInteger(value.keyVersion) ||
    value.keyVersion < 1 ||
    value.keyVersion > 2147483647
  )
    fail(400, "invalid_identity", "Invalid OpenSocial recovery data.");
  const seed = value.seed.toLowerCase(),
    account = Signer.fromSeed(seed).getAddress();
  if (value.account !== account)
    fail(400, "invalid_identity", "Recovery data does not match this account.");
  return { version: 1, seed, keyVersion: value.keyVersion, account };
}
function freshIdentity() {
  const seed = randomBytes(32).toString("hex");
  return {
    version: 1,
    seed,
    keyVersion: 1,
    account: Signer.fromSeed(seed).getAddress(),
  };
}
function seal(value, key, aad) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}
function open(value, key, aad) {
  const [iv, tag, encrypted] = value
    .split(".")
    .map((x) => Buffer.from(x, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  cipher.setAuthTag(tag);
  return JSON.parse(
    Buffer.concat([cipher.update(encrypted), cipher.final()]).toString("utf8")
  );
}
function durableWrite(file, value) {
  const fd = openSync(file, "wx", 0o600);
  try {
    writeFileSync(fd, value);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  const parent = openSync(path.dirname(file), "r");
  try {
    fsyncSync(parent);
  } finally {
    closeSync(parent);
  }
}
const cookieMap = (req) =>
  Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((v) => v.trim().split("="))
      .filter((v) => v.length === 2)
  );
function loopback(origin) {
  const u = new URL(origin);
  return (
    u.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)
  );
}

export async function createAccountServer(config, injected = {}) {
  const cfg = {
    host: "127.0.0.1",
    port: 8791,
    secureCookies: true,
    trustProxy: false,
    sessionDays: 7,
    metamaskEnabled: true,
    ...config,
  };
  cfg.webOrigin = new URL(cfg.webOrigin).origin;
  cfg.publicOrigin = new URL(cfg.publicOrigin || cfg.webOrigin).origin;
  if (!/^[a-f\d]{64}$/i.test(cfg.masterKey || ""))
    throw Error("OSP_ACCOUNTS_MASTER_KEY must be 64 hexadecimal characters.");
  if (
    (!cfg.secureCookies ||
      !cfg.webOrigin.startsWith("https:") ||
      !cfg.publicOrigin.startsWith("https:")) &&
    !(
      cfg.secureCookies === false &&
      loopback(cfg.webOrigin) &&
      loopback(cfg.publicOrigin)
    )
  )
    throw Error(
      "HTTPS and secure cookies are required outside loopback development."
    );
  mkdirSync(cfg.dataDir, { recursive: true, mode: 0o700 });
  chmodSync(cfg.dataDir, 0o700);
  const keyDir = path.join(cfg.dataDir, "keys");
  mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  chmodSync(keyDir, 0o700);
  const master = Buffer.from(cfg.masterKey, "hex");
  const marker = path.join(cfg.dataDir, "master-check");
  const existingDatabase = existsSync(
    path.join(cfg.dataDir, "accounts.sqlite")
  );
  if (
    existingDatabase &&
    (!existsSync(marker) ||
      !existsSync(path.join(cfg.dataDir, "revocations.jsonl")))
  )
    throw Error(
      "Existing account database requires its master-check and latest revocation journal; refusing unsafe restore."
    );
  if (existsSync(marker)) {
    if (
      open(readFileSync(marker, "utf8"), master, "osp-master-check") !==
      "OpenSocial"
    )
      throw Error("Incorrect master key");
  } else durableWrite(marker, seal("OpenSocial", master, "osp-master-check"));
  // This append-only journal is deliberately separate from database backups. Never restore it backwards.
  const journalPath = path.join(cfg.dataDir, "revocations.jsonl");
  const revokedLinks = new Set(),
    revokedVaults = new Set(),
    usedTokens = new Set(),
    epochs = new Map(),
    cutoff = new Map();
  function apply(event) {
    if (
      !["link", "vault", "token", "epoch", "cutoff"].includes(event.kind) ||
      typeof event.id !== "string" ||
      (event.kind === "epoch" && typeof event.value !== "string") ||
      (event.kind === "cutoff" && !Number.isFinite(event.value))
    )
      throw Error(
        "Invalid revocation journal; restore its latest intact copy before starting."
      );
    if (event.kind === "link") revokedLinks.add(event.id);
    if (event.kind === "vault") revokedVaults.add(event.id);
    if (event.kind === "token") usedTokens.add(event.id);
    if (event.kind === "epoch") epochs.set(event.id, event.value);
    if (event.kind === "cutoff") cutoff.set(event.id, event.value);
  }
  if (existsSync(journalPath))
    for (const line of readFileSync(journalPath, "utf8")
      .split("\n")
      .filter(Boolean))
      apply(JSON.parse(line));
  if (!existsSync(journalPath)) durableWrite(journalPath, "");
  const journalFd = openSync(journalPath, "a", 0o600);
  function revoke(kind, id, value) {
    const event = { kind, id, ...(value !== undefined ? { value } : {}) };
    appendFileSync(journalFd, JSON.stringify(event) + "\n");
    fsyncSync(journalFd);
    apply(event);
  }
  const db = new DatabaseSync(path.join(cfg.dataDir, "accounts.sqlite"));
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;"
  );
  db.exec(`CREATE TABLE IF NOT EXISTS accounts (address TEXT PRIMARY KEY,vault_id TEXT UNIQUE NOT NULL,cipher TEXT NOT NULL,discoverable INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS identities (id TEXT PRIMARY KEY,account TEXT NOT NULL REFERENCES accounts(address) ON DELETE CASCADE,provider TEXT NOT NULL,subject TEXT NOT NULL,email TEXT NOT NULL,password_hash TEXT,verified_email INTEGER NOT NULL DEFAULT 1,created INTEGER NOT NULL,UNIQUE(provider,subject));
CREATE TABLE IF NOT EXISTS identity_profiles (identity_id TEXT PRIMARY KEY REFERENCES identities(id) ON DELETE CASCADE,username TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY,account TEXT NOT NULL REFERENCES accounts(address) ON DELETE CASCADE,identity_id TEXT NOT NULL,epoch TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY,account TEXT NOT NULL,action TEXT NOT NULL,payload_hash TEXT NOT NULL,message TEXT NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL,expires INTEGER NOT NULL,account TEXT,vault_id TEXT);
CREATE INDEX IF NOT EXISTS identities_email ON identities(email);`);
  const schemaVersion = db.prepare("PRAGMA user_version").get().user_version;
  if (schemaVersion !== 0 && schemaVersion !== 1)
    throw Error("Unsupported account database schema version.");
  db.exec("PRAGMA user_version=1; DELETE FROM challenges;"); // approvals never survive a restart/restore
  chmodSync(path.join(cfg.dataDir, "accounts.sqlite"), 0o600);
  const get = (sql, ...args) => db.prepare(sql).get(...args),
    all = (sql, ...args) => db.prepare(sql).all(...args),
    run = (sql, ...args) => db.prepare(sql).run(...args);
  const now = injected.now || Date.now;
  const transaction = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      db.exec("COMMIT");
      return value;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  function accountRow(account) {
    const row = get("SELECT * FROM accounts WHERE address=?", account);
    return row && !revokedVaults.has(row.vault_id) ? row : null;
  }
  function links(account) {
    return all(
      "SELECT i.id,i.provider,i.subject,i.email,p.username FROM identities i LEFT JOIN identity_profiles p ON p.identity_id=i.id WHERE i.account=? ORDER BY i.created,i.id",
      account
    ).filter((r) => !revokedLinks.has(r.id)).map(({ subject, username, ...row }) => ({
      ...row,
      ...(row.provider === "x" && username && { username }),
      ...(row.provider === "facebook" && username && { displayName: username }),
      ...(row.provider === "metamask" && { address: normalizeMetaMaskAddress(subject) }),
    }));
  }
  function activeIdentity(provider, subject) {
    const row = get(
      "SELECT * FROM identities WHERE provider=? AND subject=?",
      provider,
      subject
    );
    return row && !revokedLinks.has(row.id) && accountRow(row.account)
      ? row
      : null;
  }
  function keyFor(row) {
    return Buffer.from(
      open(
        readFileSync(path.join(keyDir, row.vault_id + ".key"), "utf8"),
        master,
        "osp-wrap:" + row.vault_id
      ),
      "hex"
    );
  }
  function identityFor(account) {
    const row = accountRow(account);
    if (!row)
      fail(401, "account_unavailable", "Hosted account access is unavailable.");
    return validIdentity(
      open(row.cipher, keyFor(row), "osp-identity:" + account)
    );
  }
  function ensureAccount(identity) {
    const existing = accountRow(identity.account);
    if (existing) {
      const stored = identityFor(identity.account);
      if (stored.seed !== identity.seed)
        fail(
          409,
          "identity_conflict",
          "The account recovery data does not match."
        );
      if (identity.keyVersion > stored.keyVersion)
        run(
          "UPDATE accounts SET cipher=? WHERE address=?",
          seal(identity, keyFor(existing), "osp-identity:" + identity.account),
          identity.account
        );
      return existing;
    }
    const stale = get(
      "SELECT * FROM accounts WHERE address=?",
      identity.account
    );
    if (stale) run("DELETE FROM accounts WHERE address=?", identity.account);
    const id = randomUUID(),
      key = randomBytes(32);
    durableWrite(
      path.join(keyDir, id + ".key"),
      seal(key.toString("hex"), master, "osp-wrap:" + id)
    );
    run(
      "INSERT INTO accounts(address,vault_id,cipher,created) VALUES(?,?,?,?)",
      identity.account,
      id,
      seal(identity, key, "osp-identity:" + identity.account),
      now()
    );
    return accountRow(identity.account);
  }
  function assertEmailAvailable(address, account) {
    const rows = all(
      "SELECT * FROM identities WHERE email=? AND verified_email=1",
      address
    ).filter((r) => !revokedLinks.has(r.id) && accountRow(r.account));
    if (rows.some((r) => r.account !== account))
      fail(
        409,
        "identity_in_use",
        "This login is connected to another OpenSocial account. Open that account to manage its links."
      );
  }
  function addIdentity(
    identity,
    provider,
    subject,
    address,
    hash = null,
    verifiedEmail = true
  ) {
    const old = activeIdentity(provider, subject);
    if (old) {
      if (old.account !== identity.account)
        fail(
          409,
          "identity_in_use",
          "This login is connected to another OpenSocial account."
        );
      ensureAccount(identity);
      return old;
    }
    if (verifiedEmail) assertEmailAvailable(address, identity.account);
    ensureAccount(identity);
    run(
      "DELETE FROM identities WHERE provider=? AND subject=?",
      provider,
      subject
    );
    const id = randomUUID();
    run(
      "INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)",
      id,
      identity.account,
      provider,
      subject,
      address,
      hash,
      verifiedEmail ? 1 : 0,
      now()
    );
    return get("SELECT * FROM identities WHERE id=?", id);
  }
  const cookieName = cfg.secureCookies ? "__Host-osp_session" : "osp_session",
    flowName = cfg.secureCookies ? "__Host-osp_google" : "osp_google",
    xFlowName = cfg.secureCookies ? "__Host-osp_x" : "osp_x",
    facebookFlowName = cfg.secureCookies ? "__Host-osp_facebook" : "osp_facebook",
    metamaskFlowName = cfg.secureCookies ? "__Host-osp_metamask" : "osp_metamask";
  function setCookie(res, name, value, maxAge) {
    const c = `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${
      cfg.secureCookies ? "; Secure" : ""
    }`;
    const old = res.getHeader("Set-Cookie") || [];
    res.setHeader("Set-Cookie", [...(Array.isArray(old) ? old : [old]), c]);
  }
  function login(res, row) {
    const raw = token();
    run(
      "INSERT INTO sessions VALUES(?,?,?,?,?)",
      sha(raw),
      row.account,
      row.id,
      epochs.get(row.account) || "initial",
      now() + cfg.sessionDays * DAY
    );
    setCookie(res, cookieName, raw, cfg.sessionDays * 86400);
    return {
      identity: identityFor(row.account),
      account: row.account,
      links: links(row.account),
    };
  }
  function session(req) {
    const raw = cookieMap(req)[cookieName];
    const row = raw && get("SELECT * FROM sessions WHERE id=?", sha(raw));
    if (
      !row ||
      row.expires < now() ||
      row.epoch !== (epochs.get(row.account) || "initial") ||
      revokedLinks.has(row.identity_id) ||
      !accountRow(row.account)
    )
      fail(401, "not_signed_in", "Sign in to continue.");
    return row;
  }
  function revokeSessions(account) {
    revoke("epoch", account, randomUUID());
    run("DELETE FROM sessions WHERE account=?", account);
  }
  function putToken(kind, data, ttl) {
    const raw = token(),
      id = sha(raw),
      account = data.identity?.account || data.account || null;
    // Pending links contain a recovery seed too; give each its own erasable key.
    const vaultId = data.identity ? randomUUID() : null,
      key = vaultId ? randomBytes(32) : master;
    if (vaultId)
      durableWrite(
        path.join(keyDir, vaultId + ".key"),
        seal(key.toString("hex"), master, "osp-wrap:" + vaultId)
      );
    run(
      "INSERT INTO tokens VALUES(?,?,?,?,?,?)",
      id,
      kind,
      seal({ ...data, issuedAt: now() }, key, "osp-token:" + id),
      now() + ttl,
      account,
      vaultId
    );
    return raw;
  }
  function readToken(raw, kind) {
    if (typeof raw !== "string" || raw.length > 128)
      fail(400, "invalid_token", "This link is invalid or expired.");
    const id = sha(raw),
      row = get("SELECT * FROM tokens WHERE id=?", id);
    if (
      !row ||
      row.kind !== kind ||
      row.expires < now() ||
      usedTokens.has(id) ||
      (row.vault_id && revokedVaults.has(row.vault_id))
    )
      fail(400, "invalid_token", "This link is invalid or expired.");
    const data = open(
      row.data,
      row.vault_id ? keyFor(row) : master,
      "osp-token:" + id
    );
    if (row.account && (cutoff.get(row.account) || 0) >= data.issuedAt)
      fail(
        400,
        "invalid_token",
        "This link is no longer valid. Request a new one."
      );
    return { id, data };
  }
  function eraseVault(id) {
    revoke("vault", id);
    const file = path.join(keyDir, id + ".key");
    if (existsSync(file)) unlinkSync(file);
    const fd = openSync(keyDir, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }
  function consume(id) {
    const row = get("SELECT * FROM tokens WHERE id=?", id);
    revoke("token", id);
    if (row?.vault_id) eraseVault(row.vault_id);
    run("DELETE FROM tokens WHERE id=?", id);
  }
  function eraseAccountTokens(account) {
    for (const row of all("SELECT id FROM tokens WHERE account=?", account))
      consume(row.id);
  }
  // A stale DB/key backup must not resurrect revoked links, sessions, or pending seeds.
  for (const row of all("SELECT id,vault_id FROM tokens"))
    if (usedTokens.has(row.id) || revokedVaults.has(row.vault_id))
      run("DELETE FROM tokens WHERE id=?", row.id);
  for (const row of all("SELECT id FROM identities"))
    if (revokedLinks.has(row.id))
      run("DELETE FROM identities WHERE id=?", row.id);
  for (const row of all("SELECT address,vault_id FROM accounts"))
    if (revokedVaults.has(row.vault_id))
      run("DELETE FROM accounts WHERE address=?", row.address);
  for (const name of readdirSync(keyDir))
    if (name.endsWith(".key") && revokedVaults.has(name.slice(0, -4)))
      unlinkSync(path.join(keyDir, name));
  const googleClient = new OAuth2Client(cfg.googleClientId || undefined);
  const verifyGoogle =
    injected.verifyGoogle ||
    (async (credential) =>
      (
        await googleClient.verifyIdToken({
          idToken: credential,
          audience: cfg.googleClientId,
        })
      ).getPayload());
  let transport;
  if (cfg.smtpUrl) {
    const u = new URL(cfg.smtpUrl);
    if (!["smtp:", "smtps:"].includes(u.protocol))
      throw Error("SMTP_URL must use smtp or smtps");
    transport = nodemailer.createTransport({
      host: u.hostname,
      port: Number(u.port || (u.protocol === "smtps:" ? 465 : 587)),
      secure: u.protocol === "smtps:",
      auth: u.username
        ? {
            user: decodeURIComponent(u.username),
            pass: decodeURIComponent(u.password),
          }
        : undefined,
      requireTLS: true,
      tls: { rejectUnauthorized: true },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  const sendMail =
    injected.sendMail ||
    (transport && cfg.mailFrom
      ? async (message) => {
          await transport.sendMail({ ...message, from: cfg.mailFrom });
        }
      : null);
  const emailEnabled = !!sendMail && cfg.emailEnabled !== false;
  async function mail(address, action, raw, account) {
    if (!emailEnabled)
      fail(503, "email_unavailable", "Email sign-in is not configured.");
    const link = new URL("/account-access", cfg.webOrigin);
    link.searchParams.set("action", action);
    link.searchParams.set("token", raw);
    await sendMail({
      to: address,
      subject:
        action === "reset-password"
          ? "Reset your OpenSocial password"
          : "Confirm your OpenSocial email",
      text: `${
        account
          ? "You requested to link this email to OpenSocial account " +
            account +
            "."
          : "You requested an OpenSocial account email action."
      }\nOnly continue if you personally started this request. Never enter a password supplied by someone else.\n${
        link.href
      }\n\nThis link expires in 30 minutes and can be used once. If you did not request it, ignore this email.`,
    });
  }
  const buckets = new Map();
  function rate(key, limit, window = 60000) {
    const t = now();
    let b = buckets.get(key);
    if (!b || b.until < t) {
      if (buckets.size > 20000) {
        for (const [k, v] of buckets) if (v.until < t) buckets.delete(k);
        if (buckets.size > 20000)
          fail(503, "busy", "Please try again shortly.");
      }
      b = { count: 0, until: t + window };
      buckets.set(key, b);
    }
    if (++b.count > limit)
      fail(429, "rate_limited", "Too many attempts. Please try again later.");
  }
  function proof(body, action, account) {
    if (typeof account !== "string" || account.length > 64)
      fail(400, "invalid_account", "Invalid account.");
    const p = body.proof;
    if (
      !p ||
      typeof p.id !== "string" ||
      typeof p.signature !== "string" ||
      p.signature.length > 100
    )
      fail(403, "invalid_proof", "Unlock your account and try again.");
    const c = get("SELECT * FROM challenges WHERE id=?", sha(p.id));
    const { proof: _, ...payload } = body;
    if (
      !c ||
      c.expires < now() ||
      c.account !== account ||
      c.action !== action ||
      c.payload_hash !== sha(canonicalJson(payload)) ||
      c.created <= (cutoff.get(account) || 0)
    )
      fail(
        403,
        "invalid_proof",
        "Account approval expired or does not match this action."
      );
    let recovered;
    try {
      recovered = Signer.recoverAddress(
        Buffer.from(sha(c.message), "hex"),
        Buffer.from(p.signature, "base64url")
      );
    } catch {}
    if (recovered !== account)
      fail(403, "invalid_proof", "Account signature is invalid.");
    run("DELETE FROM challenges WHERE id=?", sha(p.id));
    return c;
  }
  async function googleClaims(req, res, credential) {
    if (!cfg.googleClientId)
      fail(503, "google_unavailable", "Google sign-in is not configured.");
    if (typeof credential !== "string" || credential.length > 20000)
      fail(400, "invalid_google", "Invalid Google credential.");
    const flow = readToken(cookieMap(req)[flowName], "google");
    let claims;
    try {
      claims = await verifyGoogle(credential);
    } catch {
      fail(401, "invalid_google", "Google sign-in could not be verified.");
    }
    if (
      !claims ||
      claims.aud !== cfg.googleClientId ||
      !["accounts.google.com", "https://accounts.google.com"].includes(
        claims.iss
      ) ||
      claims.email_verified !== true ||
      typeof claims.sub !== "string" ||
      !claims.sub ||
      claims.sub.length > 255 ||
      !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= now() ||
      claims.nonce !== flow.data.nonce
    )
      fail(401, "invalid_google", "Google sign-in could not be verified.");
    // Re-read after the async verification to prevent concurrent replay.
    readToken(cookieMap(req)[flowName], "google");
    consume(flow.id);
    setCookie(res, flowName, "", 0);
    const address = email(claims.email);
    return {
      ...claims,
      email: address,
      verifiedEmail:
        address.endsWith("@gmail.com") ||
        (typeof claims.hd === "string" && claims.hd.length > 0),
    };
  }
  const xEnabled = Boolean(cfg.xClientId && cfg.xClientSecret);
  const xRedirectUri = cfg.publicOrigin + PREFIX + "/x/callback";
  const verifyX = injected.verifyX || verifyXCode;
  function xAvailable() {
    if (!xEnabled) fail(503, "x_unavailable", "X sign-in is not configured.");
  }
  function xFlow(req, raw) {
    const flow = readToken(raw, "x"), browser = cookieMap(req)[xFlowName];
    const [boundFlow, secret] = typeof browser === "string" ? browser.split(".") : [];
    if (typeof browser !== "string" || browser.length > 128 || boundFlow !== raw || !secret || sha(secret) !== flow.data.browserHash)
      fail(400, "invalid_x_flow", "X sign-in expired or belongs to another browser. Please try again.");
    return flow;
  }
  function updateXFlow(flow, data, expires) {
    // Keep issuedAt/account/browser binding: an unlink cutoff must invalidate an
    // in-flight callback even if its provider lookup returns afterwards.
    run("UPDATE tokens SET data=?,expires=? WHERE id=?", seal(data, master, "osp-token:" + flow.id), expires, flow.id);
  }
  function xDone(res) {
    // Fixed redirect strips X's temporary code and state from the visible URL.
    res.writeHead(303, { Location: cfg.publicOrigin + PREFIX + "/x/done" });
    res.end();
  }
  async function xCallback(req, res, url) {
    xAvailable();
    const values = name => url.searchParams.getAll(name);
    if (values("state").length !== 1 || values("code").length > 1 || values("error").length > 1 ||
        (values("code").length === 1) === (values("error").length === 1))
      fail(400, "invalid_x_callback", "X sign-in could not be verified. Please try again.");
    const raw = url.searchParams.get("state"), flow = xFlow(req, raw);
    if (flow.data.status !== "pending")
      fail(400, "invalid_x_callback", "This X sign-in response has already been used.");
    const expires = get("SELECT expires FROM tokens WHERE id=?", flow.id).expires;
    if (url.searchParams.has("error")) {
      const { verifier: _, ...data } = flow.data;
      updateXFlow(flow, { ...data, status: "error", error: "X sign-in was cancelled. You can try again." }, now() + 120000);
      setCookie(res, xFlowName, cookieMap(req)[xFlowName], 120);
      xDone(res); return;
    }
    const code = url.searchParams.get("code");
    if (typeof code !== "string" || !code || code.length > 4096)
      fail(400, "invalid_x_callback", "X sign-in could not be verified. Please try again.");
    // Claim synchronously before awaiting X, so simultaneous callbacks cannot
    // exchange the same authorization code twice.
    updateXFlow(flow, { ...flow.data, status: "exchanging" }, expires);
    try {
      const claims = await verifyX({ code, verifier: flow.data.verifier, redirectUri: xRedirectUri,
        clientId: cfg.xClientId, clientSecret: cfg.xClientSecret });
      if (!claims || typeof claims.subject !== "string" || !/^[1-9][0-9]{0,29}$/.test(claims.subject) ||
          typeof claims.username !== "string" || !/^[A-Za-z0-9_]{1,15}$/.test(claims.username))
        throw Error("Invalid X identity");
      const fresh = xFlow(req, raw);
      if (fresh.data.status !== "exchanging") throw Error("X flow no longer active");
      const { verifier: _, ...data } = fresh.data;
      updateXFlow(fresh, { ...data, status: "ready", subject: claims.subject, username: claims.username }, now() + 120000);
      setCookie(res, xFlowName, cookieMap(req)[xFlowName], 120);
    } catch {
      try {
        const fresh = xFlow(req, raw);
        if (fresh.data.status === "exchanging") {
          const { verifier: _, ...data } = fresh.data;
          updateXFlow(fresh, { ...data, status: "error", error: "X sign-in could not be completed. Please try again." }, now() + 120000);
          setCookie(res, xFlowName, cookieMap(req)[xFlowName], 120);
        }
      } catch { /* cancellation, expiry, or unlink already erased this flow */ }
    }
    xDone(res);
  }
  function readyXFlow(req, body) {
    const flow = xFlow(req, body.flowId);
    if (flow.data.status !== "ready")
      fail(400, "x_not_ready", flow.data.status === "error" ? flow.data.error : "Finish signing in with X first.");
    return flow;
  }
  function xProfile(row, username) {
    run("INSERT INTO identity_profiles(identity_id,username) VALUES(?,?) ON CONFLICT(identity_id) DO UPDATE SET username=excluded.username", row.id, username);
  }
  const facebookEnabled = /^[1-9][0-9]{0,29}$/.test(cfg.facebookAppId || "") &&
    typeof cfg.facebookAppSecret === "string" && /^[\x21-\x7e]{1,4096}$/.test(cfg.facebookAppSecret);
  const facebookRedirectUri = cfg.publicOrigin + PREFIX + "/facebook/callback";
  const verifyFacebook = injected.verifyFacebook || verifyFacebookCode;
  const facebookSubject = id => `${cfg.facebookAppId}:${id}`;
  const facebookSubjectKey = subject => "facebook:" + createHmac("sha256", master).update(subject).digest("hex");
  function facebookAvailable() {
    if (!facebookEnabled) fail(503, "facebook_unavailable", "Facebook sign-in is not configured.");
  }
  function facebookFlow(req, raw) {
    const flow = readToken(raw, "facebook"), browser = cookieMap(req)[facebookFlowName];
    const parts = typeof browser === "string" ? browser.split(".") : [];
    if (parts.length !== 2 || browser.length > 128 || parts[0] !== raw || !parts[1] ||
        sha(parts[1]) !== flow.data.browserHash || flow.data.appId !== cfg.facebookAppId ||
        flow.data.webOrigin !== cfg.webOrigin || flow.data.redirectUri !== facebookRedirectUri)
      fail(400, "invalid_facebook_flow", "Facebook sign-in expired or belongs to another browser. Please try again.");
    if (flow.data.subject && (cutoff.get(facebookSubjectKey(flow.data.subject)) || 0) >= flow.data.issuedAt)
      fail(400, "invalid_facebook_flow", "This Facebook connection changed. Start signing in again.");
    return flow;
  }
  function updateFacebookFlow(flow, data, expires) {
    run("UPDATE tokens SET data=?,expires=?,account=? WHERE id=?", seal(data, master, "osp-token:" + flow.id), expires, data.account || null, flow.id);
  }
  function facebookDone(res) {
    res.writeHead(303, { Location: cfg.publicOrigin + PREFIX + "/facebook/done" }); res.end();
  }
  async function facebookCallback(req, res, url) {
    facebookAvailable();
    const values = name => url.searchParams.getAll(name);
    if (values("state").length !== 1 || values("code").length > 1 || values("error").length > 1 ||
        (values("code").length === 1) === (values("error").length === 1))
      fail(400, "invalid_facebook_callback", "Facebook sign-in could not be verified. Please try again.");
    const raw = url.searchParams.get("state"), flow = facebookFlow(req, raw);
    if (flow.data.status !== "pending")
      fail(400, "invalid_facebook_callback", "This Facebook sign-in response has already been used.");
    if (url.searchParams.has("error")) {
      updateFacebookFlow(flow, { ...flow.data, status: "error", error: "Facebook sign-in was cancelled. You can try again." }, now() + 120000);
      setCookie(res, facebookFlowName, cookieMap(req)[facebookFlowName], 120);
      facebookDone(res); return;
    }
    const code = url.searchParams.get("code");
    if (typeof code !== "string" || !code || code.length > 4096)
      fail(400, "invalid_facebook_callback", "Facebook sign-in could not be verified. Please try again.");
    updateFacebookFlow(flow, { ...flow.data, status: "exchanging" }, get("SELECT expires FROM tokens WHERE id=?", flow.id).expires);
    try {
      const claims = await verifyFacebook({ code, redirectUri: facebookRedirectUri,
        appId: cfg.facebookAppId, appSecret: cfg.facebookAppSecret }, undefined, now);
      if (!claims || typeof claims.subject !== "string" || !/^[1-9][0-9]{0,29}$/.test(claims.subject) ||
          (claims.displayName !== undefined && (typeof claims.displayName !== "string" || !claims.displayName.trim() || claims.displayName.length > 200 || /[\x00-\x1f\x7f]/.test(claims.displayName)))) throw Error("Invalid Facebook identity");
      const fresh = facebookFlow(req, raw), subject = facebookSubject(claims.subject);
      if (fresh.data.status !== "exchanging" || (cutoff.get(facebookSubjectKey(subject)) || 0) >= fresh.data.issuedAt)
        throw Error("Facebook flow no longer active");
      const existing = activeIdentity("facebook", subject);
      // A request begun before an unlink/relink cannot authenticate the newer mapping.
      if (existing && existing.created > fresh.data.issuedAt) throw Error("Facebook identity changed");
      updateFacebookFlow(fresh, { ...fresh.data, status: "ready", subject, identityId: existing?.id || null, ...(claims.displayName && { displayName: claims.displayName.trim() }),
        ...(fresh.data.mode !== "link" && existing && { account: existing.account }) }, now() + 120000);
      setCookie(res, facebookFlowName, cookieMap(req)[facebookFlowName], 120);
    } catch {
      try {
        const fresh = facebookFlow(req, raw);
        if (fresh.data.status === "exchanging") {
          updateFacebookFlow(fresh, { ...fresh.data, status: "error", error: "Facebook sign-in could not be completed. Please try again." }, now() + 120000);
          setCookie(res, facebookFlowName, cookieMap(req)[facebookFlowName], 120);
        }
      } catch { /* cancellation, expiry, config change, or unlink erased the flow */ }
    }
    facebookDone(res);
  }
  function readyFacebookFlow(req, body) {
    const flow = facebookFlow(req, body.flowId);
    if (flow.data.status !== "ready")
      fail(400, "facebook_not_ready", flow.data.status === "error" ? flow.data.error : "Finish signing in with Facebook first.");
    if ((activeIdentity("facebook", flow.data.subject)?.id || null) !== flow.data.identityId)
      fail(400, "invalid_facebook_flow", "This Facebook connection changed. Start signing in again.");
    return flow;
  }
  function facebookProfile(row, displayName) {
    if (displayName) run("INSERT INTO identity_profiles(identity_id,username) VALUES(?,?) ON CONFLICT(identity_id) DO UPDATE SET username=excluded.username", row.id, displayName);
  }
  function forgetFacebookSubject(subject, timestamp) {
    const key = facebookSubjectKey(subject);
    if (timestamp > (cutoff.get(key) || 0)) revoke("cutoff", key, timestamp);
    for (const row of all("SELECT id,data FROM tokens WHERE kind='facebook'")) {
      const data = open(row.data, master, "osp-token:" + row.id);
      if (data.subject === subject && data.issuedAt <= timestamp) consume(row.id);
    }
  }
  function removeFacebookData(raw) {
    facebookAvailable();
    const claims = parseFacebookSignedRequest(raw, cfg.facebookAppSecret, now);
    const subject = facebookSubject(claims.subject), eventId = "facebook-event:" + sha(raw);
    // Permanent, opaque event digests make Meta retries idempotent even after a
    // receipt expires or a database is restored. Never store the Facebook ID in the journal.
    if (!usedTokens.has(eventId)) transaction(() => {
      // Meta timestamps have one-second precision. Never erase a mapping
      // created after the signed instant. Ambiguously timed pending sign-ins
      // may retry after that second; this does not delete a newer association.
      const before = Math.min(now(), claims.issuedAt);
      forgetFacebookSubject(subject, Math.min(now(), claims.issuedAt + 999));
      const row = activeIdentity("facebook", subject);
      if (row && row.created <= before) {
        revokeSessions(row.account); revoke("cutoff", row.account, now()); eraseAccountTokens(row.account);
        revoke("link", row.id); run("DELETE FROM identities WHERE id=?", row.id);
        if (!links(row.account).length) {
          const account = get("SELECT * FROM accounts WHERE address=?", row.account);
          if (account) { eraseVault(account.vault_id); run("DELETE FROM accounts WHERE address=?", row.account); }
        }
      }
      revoke("token", eventId);
    });
    const code = createHmac("sha256", master).update("facebook-deletion:" + raw).digest("hex"), id = sha(code);
    // Receipt contains no Facebook identity, token, account address, or copied recovery data.
    run("INSERT INTO tokens(id,kind,data,expires,account,vault_id) VALUES(?,?,?,?,NULL,NULL) ON CONFLICT(id) DO NOTHING",
      id, "facebook-deletion", seal({ completed: true }, master, "osp-token:" + id), now() + 90 * DAY);
    return { url: cfg.publicOrigin + PREFIX + "/facebook/deletion-status?code=" + code, confirmation_code: code };
  }
  const metamaskEnabled = cfg.metamaskEnabled !== false;
  function metamaskAvailable() {
    if (!metamaskEnabled)
      fail(503, "metamask_unavailable", "MetaMask sign-in is unavailable.");
  }
  function metamaskFlow(req, raw) {
    const flow = readToken(raw, "metamask"), browser = cookieMap(req)[metamaskFlowName];
    const parts = typeof browser === "string" ? browser.split(".") : [];
    if (parts.length !== 2 || browser.length > 128 || parts[0] !== raw ||
        !parts[1] || sha(parts[1]) !== flow.data.browserHash ||
        flow.data.webOrigin !== cfg.webOrigin || flow.data.expiresAt <= now())
      fail(400, "invalid_metamask_flow", "MetaMask sign-in expired or belongs to another browser. Please try again.");
    return flow;
  }
  function metamaskSignature(flow, signature) {
    try {
      // Synchronous verification plus consumption below prevents simultaneous
      // requests from using one valid challenge twice. Never trust a message
      // supplied by the browser or fetch a user-selected RPC endpoint.
      return verifyMetaMaskSignature({ message: flow.data.message, address: flow.data.address, signature });
    } catch (error) {
      if (!(error instanceof MetaMaskSignInError)) throw error;
      fail(401, error.code, error.message);
    }
  }
  const dummy = await passwordHash(token());
  let inflightPasswords = 0;
  async function passwordWork(fn) {
    if (inflightPasswords >= 4) fail(503, "busy", "Please try again shortly.");
    inflightPasswords++;
    try {
      const value = await fn();
      await injected.afterPasswordWork?.();
      return value;
    } finally {
      inflightPasswords--;
    }
  }
  async function route(req, res, url, body, ip) {
    const route = url.pathname.slice(PREFIX.length);
    if (req.method === "GET" && route === "/config")
      return {
        enabled: true,
        googleClientId: cfg.googleClientId || "",
        xEnabled,
        facebookEnabled,
        metamaskEnabled,
        emailEnabled,
        custody: "hosted-encrypted",
      };
    if (req.method === "GET" && route === "/session") {
      const s = session(req);
      return {
        identity: identityFor(s.account),
        account: s.account,
        links: links(s.account),
      };
    }
    if (req.method === "GET" && route === "/facebook/callback") return facebookCallback(req, res, url);
    if (req.method === "GET" && route === "/facebook/deletion-status") {
      const codes = url.searchParams.getAll("code"), code = codes[0];
      const receipt = codes.length === 1 && typeof code === "string" && /^[a-f0-9]{64}$/.test(code)
        ? get("SELECT expires FROM tokens WHERE id=? AND kind='facebook-deletion'", sha(code)) : null;
      const found = receipt && receipt.expires >= now();
      res.statusCode = found ? 200 : 404;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      res.end("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Facebook data deletion</title><h1>Facebook data deletion</h1><p>" +
        (found ? "Completed: Facebook sign-in data and linked access authorized at or before the request time have been removed where applicable. A newer authorization made after that time is retained. This does not delete the independent Open Social/Koinos wallet, recovery files held by you, other linked sign-in methods, or public blockchain records." : "This confirmation is unavailable or has expired.") + "</p></html>"); return;
    }
    if (req.method === "GET" && route === "/x/callback") return xCallback(req, res, url);
    if (req.method === "GET" && ["/x/done", "/facebook/done"].includes(route)) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      res.end("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Return to Open Social</title><h1>Return to Open Social</h1><p>You can close this window and return to Open Social to finish signing in.</p></html>");
      return;
    }
    if (req.method !== "POST") fail(404, "not_found", "Not found.");
    if (route.startsWith("/facebook/") || route === "/facebook") facebookAvailable();
    if (route === "/facebook/deauthorize" || route === "/facebook/data-deletion") {
      const receipt = removeFacebookData(body.signed_request);
      return route === "/facebook/data-deletion" ? receipt : { ok: true };
    }
    if (route === "/facebook/start") {
      if (!["login", "create", "link"].includes(body.mode) ||
          (body.mode === "link" && (typeof body.account !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{20,64}$/.test(body.account))) ||
          (body.mode !== "link" && body.account !== undefined))
        fail(400, "invalid_request", "Choose how to connect your Facebook account and try again.");
      const previous = cookieMap(req)[facebookFlowName]?.split(".")[0];
      if (previous) {
        try { consume(facebookFlow(req, previous).id); } catch (error) { if (!(error instanceof Failure)) throw error; }
      }
      const browser = token(), raw = putToken("facebook", { mode: body.mode,
        ...(body.mode === "link" && { account: body.account }), browserHash: sha(browser),
        appId: cfg.facebookAppId, webOrigin: cfg.webOrigin, redirectUri: facebookRedirectUri, status: "pending" }, 600000);
      setCookie(res, facebookFlowName, raw + "." + browser, 600);
      const authorization = new URL(`https://www.facebook.com/${FACEBOOK_GRAPH_VERSION}/dialog/oauth`);
      for (const [key, value] of Object.entries({ response_type: "code", client_id: cfg.facebookAppId,
        redirect_uri: facebookRedirectUri, scope: "public_profile", state: raw })) authorization.searchParams.set(key, value);
      return { authorizationUrl: authorization.href, flowId: raw, expiresAt: get("SELECT expires FROM tokens WHERE id=?", sha(raw)).expires };
    }
    if (route === "/facebook/status" || route === "/facebook/cancel") {
      const flow = facebookFlow(req, body.flowId);
      if (route === "/facebook/cancel") {
        consume(flow.id); setCookie(res, facebookFlowName, "", 0); return { ok: true };
      }
      return { status: ["pending", "exchanging"].includes(flow.data.status) ? "pending" : flow.data.status,
        ...(flow.data.status === "error" && { error: flow.data.error }) };
    }
    if (route === "/facebook" || route === "/facebook/link") {
      const flow = readyFacebookFlow(req, body);
      if (route === "/facebook/link") {
        const identity = validIdentity(body.identity);
        if (flow.data.mode !== "link" || flow.data.account !== identity.account)
          fail(403, "invalid_facebook_intent", "Start linking Facebook from this account's Linked accounts page.");
        proof(body, "link-facebook", identity.account);
        consume(flow.id); setCookie(res, facebookFlowName, "", 0);
        return transaction(() => {
          const row = addIdentity(identity, "facebook", flow.data.subject, "", null, false);
          facebookProfile(row, flow.data.displayName);
          return login(res, row);
        });
      }
      if (!["login", "create"].includes(flow.data.mode) || typeof body.create !== "boolean" || body.create !== (flow.data.mode === "create"))
        fail(403, "invalid_facebook_intent", "Start Facebook sign-in again from the sign-in page.");
      consume(flow.id); setCookie(res, facebookFlowName, "", 0);
      return transaction(() => {
        let row = activeIdentity("facebook", flow.data.subject);
        if (!row) {
          if (!body.create) fail(401, "not_linked", "No OpenSocial account is linked to this Facebook account. Unlock your recovery file to link it.");
          row = addIdentity(freshIdentity(), "facebook", flow.data.subject, "", null, false);
        }
        facebookProfile(row, flow.data.displayName);
        return login(res, row);
      });
    }
    if (route.startsWith("/metamask/") || route === "/metamask") metamaskAvailable();
    if (route === "/metamask/start") {
      const address = normalizeMetaMaskAddress(body.address), chainId = normalizeMetaMaskChainId(body.chainId);
      const issuedAt = now(), expiresAt = issuedAt + 300000, nonce = randomBytes(32).toString("hex");
      // The helper validates mode/account before we revoke any previous request.
      const message = buildMetaMaskMessage({ webOrigin: cfg.webOrigin, address, chainId,
        mode: body.mode, account: body.account, nonce, issuedAt, expiresAt });
      const previous = cookieMap(req)[metamaskFlowName]?.split(".")[0];
      if (previous) {
        try { consume(metamaskFlow(req, previous).id); } catch (error) {
          if (!(error instanceof Failure)) throw error;
        }
      }
      const browser = token(), existing = activeIdentity("metamask", address.toLowerCase());
      const raw = putToken("metamask", {
        mode: body.mode, address, chainId, nonce, message, expiresAt, webOrigin: cfg.webOrigin,
        browserHash: sha(browser), identityId: existing?.id || null,
        // Bound logins must also be erased when that account unlinks. A signed
        // request must never be reusable against a later association.
        ...(body.mode === "link" ? { account: body.account } : existing && { account: existing.account }),
      }, 300000);
      setCookie(res, metamaskFlowName, raw + "." + browser, 300);
      return { flowId: raw, message, address, chainId, expiresAt };
    }
    if (route === "/metamask/cancel") {
      const flow = metamaskFlow(req, body.flowId);
      consume(flow.id); setCookie(res, metamaskFlowName, "", 0);
      return { ok: true };
    }
    if (route === "/metamask" || route === "/metamask/link") {
      const flow = metamaskFlow(req, body.flowId), subject = flow.data.address.toLowerCase();
      if (route === "/metamask/link") {
        const identity = validIdentity(body.identity);
        if (flow.data.mode !== "link" || flow.data.account !== identity.account)
          fail(403, "invalid_metamask_intent", "Start linking MetaMask from this account's Linked accounts page.");
        metamaskSignature(flow, body.signature);
        proof(body, "link-metamask", identity.account);
        consume(flow.id); setCookie(res, metamaskFlowName, "", 0);
        return transaction(() => login(res, addIdentity(identity, "metamask", subject, "", null, false)));
      }
      if (!["login", "create"].includes(flow.data.mode) || typeof body.create !== "boolean" || body.create !== (flow.data.mode === "create"))
        fail(403, "invalid_metamask_intent", "Start MetaMask sign-in again from the sign-in page.");
      metamaskSignature(flow, body.signature);
      let row = activeIdentity("metamask", subject);
      if ((row?.id || null) !== flow.data.identityId)
        fail(400, "invalid_metamask_flow", "This wallet connection changed. Start MetaMask sign-in again.");
      consume(flow.id); setCookie(res, metamaskFlowName, "", 0);
      return transaction(() => {
        if (!row) {
          if (!body.create)
            fail(401, "not_linked", "No OpenSocial account is linked to this MetaMask account. Unlock your recovery file to link it.");
          // The new Koinos wallet uses independent randomness, never the EVM
          // signature or public Ethereum address as key material.
          row = addIdentity(freshIdentity(), "metamask", subject, "", null, false);
        }
        return login(res, row);
      });
    }
    if (route.startsWith("/x/") || route === "/x") xAvailable();
    if (route === "/x/start") {
      if (!["login", "create", "link"].includes(body.mode) ||
          (body.mode === "link" && (typeof body.account !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{20,64}$/.test(body.account))) ||
          (body.mode !== "link" && body.account !== undefined))
        fail(400, "invalid_request", "Choose how to connect your X account and try again.");
      // Starting over must revoke the previous request before issuing a new
      // cookie. Its delayed callback must never overwrite this newer flow.
      const previous = cookieMap(req)[xFlowName]?.split(".")[0];
      if (previous) {
        try { consume(xFlow(req, previous).id); } catch (error) {
          if (!(error instanceof Failure)) throw error;
        }
      }
      const browser = token(), verifier = token();
      const raw = putToken("x", { mode: body.mode, ...(body.mode === "link" && { account: body.account }),
        browserHash: sha(browser), verifier, status: "pending" }, 600000);
      setCookie(res, xFlowName, raw + "." + browser, 600);
      const authorization = new URL("https://x.com/i/oauth2/authorize");
      for (const [key, value] of Object.entries({ response_type: "code", client_id: cfg.xClientId,
        redirect_uri: xRedirectUri, scope: "tweet.read users.read", state: raw,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }))
        authorization.searchParams.set(key, value);
      return { authorizationUrl: authorization.href, flowId: raw, expiresAt: get("SELECT expires FROM tokens WHERE id=?", sha(raw)).expires };
    }
    if (route === "/x/status" || route === "/x/cancel") {
      const flow = xFlow(req, body.flowId);
      if (route === "/x/cancel") {
        consume(flow.id); setCookie(res, xFlowName, "", 0); return { ok: true };
      }
      return { status: ["pending", "exchanging"].includes(flow.data.status) ? "pending" : flow.data.status,
        ...(flow.data.status === "error" && { error: flow.data.error }) };
    }
    if (route === "/x" || route === "/x/link") {
      const flow = readyXFlow(req, body);
      if (route === "/x/link") {
        const identity = validIdentity(body.identity);
        if (flow.data.mode !== "link" || flow.data.account !== identity.account)
          fail(403, "invalid_x_intent", "Start linking X from this account's Linked accounts page.");
        proof(body, "link-x", identity.account);
        consume(flow.id); setCookie(res, xFlowName, "", 0);
        return transaction(() => {
          const row = addIdentity(identity, "x", flow.data.subject, "", null, false);
          xProfile(row, flow.data.username);
          return login(res, row);
        });
      }
      if (!["login", "create"].includes(flow.data.mode) || typeof body.create !== "boolean" || body.create !== (flow.data.mode === "create"))
        fail(403, "invalid_x_intent", "Start X sign-in again from the sign-in page.");
      consume(flow.id); setCookie(res, xFlowName, "", 0);
      return transaction(() => {
        let row = activeIdentity("x", flow.data.subject);
        if (!row) {
          if (!body.create) fail(401, "not_linked", "No OpenSocial account is linked to this X account. Unlock your recovery file to link it.");
          row = addIdentity(freshIdentity(), "x", flow.data.subject, "", null, false);
        }
        xProfile(row, flow.data.username);
        return login(res, row);
      });
    }
    if (route === "/challenge") {
      if (
        !ACTIONS.has(body.action) ||
        typeof body.account !== "string" ||
        !/^[1-9A-HJ-NP-Za-km-z]{20,64}$/.test(body.account) ||
        !body.payload ||
        typeof body.payload !== "object" ||
        Array.isArray(body.payload)
      )
        fail(400, "invalid_request", "Invalid account action.");
      const id = token(),
        expiresAt = now() + 300000,
        hash = sha(canonicalJson(body.payload));
      const message = `OpenSocial account approval\nOrigin: ${cfg.publicOrigin}\nAccount: ${body.account}\nAction: ${body.action}\nPayload: ${hash}\nNonce: ${id}\nExpires: ${expiresAt}`;
      run(
        "INSERT INTO challenges VALUES(?,?,?,?,?,?,?)",
        sha(id),
        body.account,
        body.action,
        hash,
        message,
        expiresAt,
        now()
      );
      return { id, message, expiresAt };
    }
    if (route === "/google/nonce") {
      if (!cfg.googleClientId)
        fail(503, "google_unavailable", "Google sign-in is not configured.");
      const nonce = token(),
        raw = putToken("google", { nonce }, 300000);
      setCookie(res, flowName, raw, 300);
      return { nonce };
    }
    if (route === "/google" || route === "/google/link") {
      const claims = await googleClaims(req, res, body.credential);
      if (route === "/google/link") {
        const identity = validIdentity(body.identity);
        proof(body, "link-google", identity.account);
        return transaction(() => {
          const row = addIdentity(
            identity,
            "google",
            claims.sub,
            claims.email,
            null,
            claims.verifiedEmail
          );
          return login(res, row);
        });
      }
      return transaction(() => {
        let row = activeIdentity("google", claims.sub);
        if (!row) {
          if (body.create === false)
            fail(
              401,
              "not_linked",
              "No OpenSocial account is linked to this Google account. Unlock your recovery file to link it."
            );
          if (claims.verifiedEmail) assertEmailAvailable(claims.email, "");
          row = addIdentity(
            freshIdentity(),
            "google",
            claims.sub,
            claims.email,
            null,
            claims.verifiedEmail
          );
        } else {
          if (claims.verifiedEmail)
            assertEmailAvailable(claims.email, row.account);
          run(
            "UPDATE identities SET email=?,verified_email=? WHERE id=?",
            claims.email,
            claims.verifiedEmail ? 1 : 0,
            row.id
          );
        }
        return login(res, row);
      });
    }
    if (route.startsWith("/email/") && !emailEnabled)
      fail(503, "email_unavailable", "Email sign-in is not configured.");
    if (route === "/email/signup" || route === "/email/link") {
      const address = email(body.email);
      password(body.password);
      rate("mail:" + sha(address), 3, 15 * 60000);
      let identity, approved;
      if (route === "/email/link") {
        identity = validIdentity(body.identity);
        approved = proof(body, "link-email", identity.account);
        // Defer collision checks until mailbox confirmation to avoid an email-enumeration endpoint.
      }
      // Never reveal existing registrations through anonymous signup.
      if (
        route === "/email/signup" &&
        all(
          "SELECT * FROM identities WHERE email=? AND verified_email=1",
          address
        ).some((r) => !revokedLinks.has(r.id) && accountRow(r.account))
      ) {
        await passwordWork(() => passwordHash(body.password));
        return genericMail;
      }
      const hash = await passwordWork(() => passwordHash(body.password));
      if (identity && (cutoff.get(identity.account) || 0) >= approved.created)
        fail(
          403,
          "invalid_proof",
          "This account approval is no longer valid. Request a new one."
        );
      const raw = putToken(
        "verify-email",
        {
          email: address,
          passwordHash: hash,
          ...(identity ? { identity, approvedAt: approved.created } : {}),
        },
        30 * 60000
      );
      try {
        await mail(address, "verify-email", raw, identity?.account);
      } catch {
        consume(sha(raw));
        fail(
          503,
          "mail_failed",
          "Confirmation email could not be sent. Please try again."
        );
      }
      return genericMail;
    }
    if (route === "/email/verify") {
      const pending = readToken(body.token, "verify-email"),
        data = pending.data;
      if (
        typeof body.password !== "string" ||
        Buffer.byteLength(body.password) > 1024
      )
        fail(
          400,
          "confirmation_password_required",
          "Enter the password you chose when requesting this confirmation."
        );
      const matches = await passwordWork(() =>
        passwordValid(body.password, data.passwordHash)
      );
      if (!matches)
        fail(
          401,
          "invalid_confirmation",
          "The confirmation password is incorrect."
        );
      readToken(body.token, "verify-email");
      return transaction(() => {
        const identity = data.identity
          ? validIdentity(data.identity)
          : freshIdentity();
        if (
          data.identity &&
          (cutoff.get(identity.account) || 0) >= data.approvedAt
        )
          fail(
            400,
            "invalid_token",
            "This account approval is no longer valid."
          );
        assertEmailAvailable(data.email, identity.account);
        // Verification must never replace an existing password or create an accidental second wallet.
        if (activeIdentity("email", data.email))
          fail(
            409,
            "identity_in_use",
            "This email is already connected. Sign in with it."
          );
        const row = addIdentity(
          identity,
          "email",
          data.email,
          data.email,
          data.passwordHash
        );
        consume(pending.id);
        return login(res, row);
      });
    }
    if (route === "/email/login") {
      const address = email(body.email);
      if (
        typeof body.password !== "string" ||
        Buffer.byteLength(body.password) > 1024
      )
        fail(401, "invalid_login", "Email or password is incorrect.");
      rate("login:" + sha(address), 10, 15 * 60000);
      const row = activeIdentity("email", address);
      const okay = await passwordWork(() =>
        passwordValid(body.password, row?.password_hash || dummy)
      );
      const current = activeIdentity("email", address);
      if (
        !okay ||
        !row ||
        current?.id !== row.id ||
        current?.password_hash !== row.password_hash
      )
        fail(401, "invalid_login", "Email or password is incorrect.");
      return login(res, row);
    }
    if (route === "/email/forgot") {
      const address = email(body.email);
      rate("mail:" + sha(address), 3, 15 * 60000);
      const row = activeIdentity("email", address);
      if (row) {
        const raw = putToken(
          "reset-password",
          { account: row.account, identityId: row.id },
          30 * 60000
        );
        try {
          await mail(address, "reset-password", raw);
        } catch {
          consume(sha(raw));
        }
      }
      return genericMail;
    }
    if (route === "/email/reset") {
      password(body.password);
      const pending = readToken(body.token, "reset-password");
      const hash = await passwordWork(() => passwordHash(body.password));
      readToken(body.token, "reset-password");
      return transaction(() => {
        const row = get(
          "SELECT * FROM identities WHERE id=?",
          pending.data.identityId
        );
        if (!row || revokedLinks.has(row.id) || !accountRow(row.account))
          fail(400, "invalid_token", "This link is no longer valid.");
        const newId = randomUUID();
        revoke("link", row.id);
        run(
          "UPDATE identities SET id=?,password_hash=? WHERE id=?",
          newId,
          hash,
          row.id
        );
        consume(pending.id);
        revoke("cutoff", row.account, now());
        eraseAccountTokens(row.account);
        revokeSessions(row.account);
        return login(res, { ...row, id: newId, password_hash: hash });
      });
    }
    if (route === "/links") {
      proof(body, "links", body.account);
      return {
        account: body.account,
        links: links(body.account),
        discoverable: !!accountRow(body.account)?.discoverable,
      };
    }
    if (route === "/sync") {
      const identity = validIdentity(body.identity);
      proof(body, "sync", identity.account);
      const row = accountRow(identity.account);
      if (!row) fail(404, "not_linked", "No linked accounts.");
      const current = identityFor(identity.account);
      if (identity.keyVersion < current.keyVersion)
        fail(
          409,
          "stale_identity",
          "A newer recovery version is already stored."
        );
      run(
        "UPDATE accounts SET cipher=? WHERE address=?",
        seal(identity, keyFor(row), "osp-identity:" + identity.account),
        identity.account
      );
      return { ok: true };
    }
    if (route === "/discovery") {
      proof(body, "discovery", body.account);
      if (typeof body.enabled !== "boolean")
        fail(400, "invalid_request", "Invalid setting.");
      if (!accountRow(body.account))
        fail(404, "not_linked", "Connect a sign-in method first.");
      run(
        "UPDATE accounts SET discoverable=? WHERE address=?",
        body.enabled ? 1 : 0,
        body.account
      );
      return { ok: true, discoverable: body.enabled };
    }
    if (route === "/lookup") {
      proof(body, "lookup", body.account);
      rate("lookup:" + body.account, 20, 60000);
      const address = email(body.email);
      const matches = all(
        "SELECT i.id,i.account FROM identities i JOIN accounts a ON a.address=i.account WHERE i.email=? AND i.verified_email=1 AND a.discoverable=1",
        address
      ).filter((r) => !revokedLinks.has(r.id) && accountRow(r.account));
      const addresses = [...new Set(matches.map((r) => r.account))];
      return { address: addresses.length === 1 ? addresses[0] : null };
    }
    if (route === "/unlink") {
      proof(body, "unlink", body.account);
      const current = links(body.account),
        remove =
          body.identityId === "all"
            ? current
            : current.filter((r) => r.id === body.identityId);
      if (!remove.length) fail(404, "not_linked", "That login is not linked.");
      const last = remove.length === current.length;
      if (last && body.backupConfirmed !== true)
        fail(
          400,
          "backup_required",
          "Save and verify your recovery file before removing your last login."
        );
      return transaction(() => {
        revokeSessions(body.account);
        revoke("cutoff", body.account, now());
        eraseAccountTokens(body.account);
        for (const row of remove) {
          if (row.provider === "facebook") {
            const identity = get("SELECT subject FROM identities WHERE id=?", row.id);
            if (identity) forgetFacebookSubject(identity.subject, now());
          }
          revoke("link", row.id);
          run("DELETE FROM identities WHERE id=?", row.id);
        }
        if (last) {
          const row = get(
            "SELECT * FROM accounts WHERE address=?",
            body.account
          );
          if (row) {
            eraseVault(row.vault_id);
            run("DELETE FROM accounts WHERE address=?", body.account);
          }
        }
        setCookie(res, cookieName, "", 0);
        return {
          ok: true,
          links: links(body.account),
          hostedAccessRemoved: last,
        };
      });
    }
    if (route === "/logout") {
      try {
        const s = session(req);
        revokeSessions(s.account);
      } catch {}
      setCookie(res, cookieName, "", 0);
      return { ok: true };
    }
    fail(404, "not_found", "Not found.");
  }
  function cleanup() {
    run("DELETE FROM sessions WHERE expires<?", now());
    for (const row of all("SELECT id FROM tokens WHERE expires<?", now()))
      consume(row.id);
    run("DELETE FROM challenges WHERE expires<?", now());
  }
  cleanup();
  const cleanupTimer = setInterval(() => {
    try {
      cleanup();
    } catch {
      console.error("[accounts] expiration cleanup failed");
    }
  }, 60000);
  cleanupTimer.unref();
  let requests = 0;
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const origin = req.headers.origin;
    if (origin === cfg.webOrigin) {
      res.setHeader("Access-Control-Allow-Origin", cfg.webOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    try {
      const url = new URL(req.url, "http://internal");
      if (url.pathname === "/healthz" && req.method === "GET") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, service: "osp-accounts" }));
        return;
      }
      if (!url.pathname.startsWith(PREFIX + "/"))
        fail(404, "not_found", "Not found.");
      if (req.method === "OPTIONS") {
        if (origin !== cfg.webOrigin)
          fail(403, "origin_denied", "Origin is not allowed.");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.writeHead(204);
        res.end();
        return;
      }
      const providerCallbackRequest = req.method === "GET" && [PREFIX + "/x/callback", PREFIX + "/facebook/callback"].includes(url.pathname);
      const facebookSignedCallback = req.method === "POST" && [PREFIX + "/facebook/deauthorize", PREFIX + "/facebook/data-deletion"].includes(url.pathname);
      if (origin && origin !== cfg.webOrigin && !providerCallbackRequest && !facebookSignedCallback)
        fail(403, "origin_denied", "Origin is not allowed.");
      if (req.method === "POST" && origin !== cfg.webOrigin && !facebookSignedCallback)
        fail(403, "origin_denied", "Origin is required.");
      let ip = req.socket.remoteAddress || "unknown";
      if (cfg.trustProxy) {
        const forwarded = String(req.headers["x-forwarded-for"] || "")
          .split(",")
          .map((x) => x.trim());
        ip = forwarded.at(-1) || ip;
      }
      rate("ip:" + ip, 120);
      if (
        /\/(email|google)\//.test(url.pathname) ||
        url.pathname.endsWith("/google") ||
        (/\/metamask(?:\/|$)/.test(url.pathname) && url.pathname !== PREFIX + "/metamask/cancel") ||
        (/\/x(?:\/|$)/.test(url.pathname) && ![PREFIX + "/x/status", PREFIX + "/x/cancel", PREFIX + "/x/done"].includes(url.pathname)) ||
        (/\/facebook(?:\/|$)/.test(url.pathname) && ![PREFIX + "/facebook/status", PREFIX + "/facebook/cancel", PREFIX + "/facebook/done", PREFIX + "/facebook/deletion-status"].includes(url.pathname))
      )
        rate("authip:" + ip, 30);
      let body = {};
      if (req.method === "POST") {
        const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (contentType !== (facebookSignedCallback ? "application/x-www-form-urlencoded" : "application/json"))
          fail(415, facebookSignedCallback ? "form_required" : "json_required", facebookSignedCallback ? "Form request required." : "JSON request required.");
        let size = 0,
          chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 32768) fail(413, "too_large", "Request is too large.");
          chunks.push(chunk);
        }
        if (facebookSignedCallback) {
          const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
          if (form.getAll("signed_request").length !== 1 || [...form.keys()].some(key => key !== "signed_request"))
            fail(400, "invalid_facebook_request", "Invalid Facebook request.");
          body = { signed_request: form.get("signed_request") };
        } else try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        } catch {
          fail(400, "invalid_json", "Invalid JSON.");
        }
        if (!body || typeof body !== "object" || Array.isArray(body))
          fail(400, "invalid_json", "Invalid JSON object.");
      }
      if (++requests % 100 === 0) cleanup();
      const result = await route(req, res, url, body, ip);
      if (res.writableEnded) return;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
    } catch (error) {
      const known = error instanceof Failure || error instanceof MetaMaskSignInError || error instanceof FacebookOAuthError;
      res.statusCode = known ? error.status || 400 : 500;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: known
            ? error.message
            : "Account service could not complete the request.",
          code: known ? error.code : "internal_error",
        })
      );
      if (!known)
        console.error(
          "[accounts] request failed:",
          error?.code || error?.name || "Error"
        );
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return {
    server,
    db,
    config: cfg,
    close: async () => {
      clearInterval(cleanupTimer);
      await new Promise((resolve) =>
        server.listening ? server.close(resolve) : resolve()
      );
      db.close();
      closeSync(journalFd);
      transport?.close();
    },
  };
}
