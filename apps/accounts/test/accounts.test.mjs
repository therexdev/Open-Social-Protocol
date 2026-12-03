import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Signer } from "koilib";
import { createAccountServer } from "../src/server.mjs";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";
function identity() {
  const seed = randomBytes(32).toString("hex");
  return {
    version: 1,
    seed,
    keyVersion: 1,
    account: Signer.fromSeed(seed).getAddress(),
  };
}
async function fixture(t, overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "osp-accounts-test-")),
    mail = [];
  let clock = Date.now();
  const hooks = {};
  const cfg = {
    dataDir: dir,
    masterKey: "ab".repeat(32),
    webOrigin: ORIGIN,
    publicOrigin: "http://localhost:8791",
    secureCookies: false,
    googleClientId: "test-client",
    ...overrides,
  };
  const deps = {
    now: () => ++clock,
    sendMail: async (message) => {
      if (hooks.sendMail) await hooks.sendMail(message);
      else mail.push(message);
    },
    verifyGoogle: async (credential) => JSON.parse(credential),
    verifyX: async (request) => hooks.verifyX ? hooks.verifyX(request) : JSON.parse(request.code),
    afterPasswordWork: async () => hooks.afterPasswordWork?.(),
  };
  let service = await createAccountServer(cfg, deps);
  await new Promise((resolve) =>
    service.server.listen(0, "127.0.0.1", resolve)
  );
  let base = `http://127.0.0.1:${service.server.address().port}/api/accounts`;
  function client() {
    const cookies = new Map();
    return {
      cookies,
      async request(route, body, options = {}) {
        const res = await fetch(base + route, {
          redirect: "manual",
          method: body === undefined ? "GET" : "POST",
          headers: {
            Origin: ORIGIN,
            ...(body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
            Cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
            ...options.headers,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        for (const c of res.headers.getSetCookie()) {
          const [first] = c.split(";"),
            [k, v] = first.split("=");
          if (v) cookies.set(k, v);
          else cookies.delete(k);
        }
        return {
          status: res.status,
          body: res.headers.get("content-type")?.includes("application/json") ? await res.json() : await res.text(),
          headers: res.headers,
        };
      },
    };
  }
  const api = client();
  async function proof(signerIdentity, action, payload, c = api) {
    const cRes = await c.request("/challenge", {
      account: signerIdentity.account,
      action,
      payload,
    });
    assert.equal(cRes.status, 200, JSON.stringify(cRes.body));
    return {
      id: cRes.body.id,
      signature: Buffer.from(
        await Signer.fromSeed(signerIdentity.seed).signMessage(
          cRes.body.message
        )
      ).toString("base64url"),
    };
  }
  async function signed(id, action, route, payload, c = api) {
    return c.request(route, {
      ...payload,
      proof: await proof(id, action, payload, c),
    });
  }
  function emailToken(index = -1) {
    const text = mail.at(index)?.text;
    assert.ok(text, "Expected sent email");
    return new URL(text.match(/http:\/\/[^\s]+/)[0]).searchParams.get("token");
  }
  async function signup(address = "one@example.com", c = api) {
    const r = await c.request("/email/signup", {
      email: address,
      password: PASSWORD,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v = await c.request("/email/verify", {
      password: PASSWORD,
      token: emailToken(),
    });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    return v.body.identity;
  }
  async function google(c = api, claims = {}, options = {}) {
    const n = await c.request("/google/nonce", {});
    assert.equal(n.status, 200);
    const credential = JSON.stringify({
      iss: "https://accounts.google.com",
      aud: "test-client",
      sub: "google-1",
      email: "one@gmail.com",
      email_verified: true,
      exp: Math.floor((clock + 3600000) / 1000),
      nonce: n.body.nonce,
      ...claims,
    });
    return {
      credential,
      result: await c.request("/google", { credential, ...options }),
    };
  }
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    api,
    client,
    proof,
    signed,
    mail,
    emailToken,
    signup,
    google,
    hooks,
    advance: (ms) => (clock += ms),
    get db() {
      return service.db;
    },
    async restart(restore) {
      await service.close();
      restore?.();
      service = await createAccountServer(cfg, deps);
      await new Promise((resolve) =>
        service.server.listen(0, "127.0.0.1", resolve)
      );
      base = `http://127.0.0.1:${service.server.address().port}/api/accounts`;
    },
  };
}

test("verified email signup, cross-device login and portable full identity", async (t) => {
  const f = await fixture(t);
  const pending = await f.api.request("/email/signup", {
    email: "Alice@Example.com",
    password: PASSWORD,
  });
  assert.equal(pending.status, 200);
  assert.equal(pending.body.identity, undefined);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 0);
  const raw = f.emailToken(),
    verified = await f.api.request("/email/verify", {
      password: PASSWORD,
      token: raw,
    });
  assert.equal(verified.status, 200);
  const id = verified.body.identity;
  assert.deepEqual(id, {
    version: 1,
    seed: id.seed,
    keyVersion: 1,
    account: Signer.fromSeed(id.seed).getAddress(),
  });
  assert.equal(
    (await f.api.request("/email/verify", { password: PASSWORD, token: raw }))
      .status,
    400
  );
  const other = f.client(),
    login = await other.request("/email/login", {
      email: "alice@example.com",
      password: PASSWORD,
    });
  assert.deepEqual(login.body.identity, id);
  assert.deepEqual((await other.request("/session")).body.identity, id);
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  const files = readFileSync(path.join(f.dir, "accounts.sqlite")).toString(
    "hex"
  );
  assert.ok(!files.includes(Buffer.from(id.seed).toString("hex")));
  const stored = f.db
    .prepare("SELECT password_hash FROM identities")
    .get().password_hash;
  assert.notEqual(stored, PASSWORD);
  assert.match(stored, /^[a-f0-9]{32}:[a-f0-9]{64}$/);
});

test("anonymous signup and reset do not enumerate registered emails", async (t) => {
  const f = await fixture(t);
  await f.signup();
  const a = await f.api.request("/email/signup", {
      email: "one@example.com",
      password: PASSWORD,
    }),
    b = await f.api.request("/email/signup", {
      email: "other@example.com",
      password: PASSWORD,
    });
  assert.deepEqual(a.body, b.body);
  assert.equal(a.status, b.status);
  const x = await f.api.request("/email/forgot", { email: "one@example.com" }),
    y = await f.api.request("/email/forgot", { email: "absent@example.com" });
  assert.deepEqual(x.body, y.body);
  const bad = await f.api.request("/email/login", {
      email: "one@example.com",
      password: "incorrect",
    }),
    missing = await f.api.request("/email/login", {
      email: "absent@example.com",
      password: "incorrect",
    });
  assert.equal(bad.status, 401);
  assert.deepEqual(bad.body, missing.body);
});

test("origin, JSON, bounded challenges, expired proof and invalid signature fail closed", async (t) => {
  const f = await fixture(t);
  const id = identity(),
    payload = { account: id.account };
  assert.equal(
    (
      await f.api.request(
        "/challenge",
        { account: id.account, action: "links", payload },
        { headers: { Origin: "https://evil.test" } }
      )
    ).status,
    403
  );
  assert.equal(
    (
      await f.api.request(
        "/challenge",
        { account: id.account, action: "links", payload },
        { headers: { Origin: "" } }
      )
    ).status,
    403
  );
  assert.equal(
    (
      await f.api.request(
        "/challenge",
        { account: id.account, action: "links", payload },
        { headers: { "Content-Type": "text/plain" } }
      )
    ).status,
    415
  );
  const p = await f.proof(id, "links", payload);
  const wrong = identity();
  p.signature = Buffer.from(
    await Signer.fromSeed(wrong.seed).signMessage("wrong")
  ).toString("base64url");
  assert.equal(
    (await f.api.request("/links", { ...payload, proof: p })).status,
    403
  );
  const good = await f.proof(id, "links", payload);
  assert.equal(
    (await f.api.request("/links", { ...payload, extra: true, proof: good }))
      .status,
    403
  );
  assert.equal(
    (await f.api.request("/links", { ...payload, proof: good })).status,
    200
  );
  assert.equal(
    (await f.api.request("/links", { ...payload, proof: good })).status,
    403
  );
  const expired = await f.proof(id, "links", payload);
  f.advance(300001);
  assert.equal(
    (await f.api.request("/links", { ...payload, proof: expired })).status,
    403
  );
});

test("parallel email verification produces one account and one valid one-use session", async (t) => {
  const f = await fixture(t);
  await f.api.request("/email/signup", {
    email: "race@example.com",
    password: PASSWORD,
  });
  const raw = f.emailToken();
  const results = await Promise.all([
    f.client().request("/email/verify", { password: PASSWORD, token: raw }),
    f.client().request("/email/verify", { password: PASSWORD, token: raw }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 1);
});

test("Google nonce, claims and create:false; same sub restores identical wallet", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.google(f.api, {}, { create: false })).result.status,
    401
  );
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 0);
  const first = await f.google();
  assert.equal(first.result.status, 200);
  const id = first.result.body.identity;
  const next = await f.google(f.client());
  assert.deepEqual(next.result.body.identity, id);
  assert.equal(
    (await f.api.request("/google", { credential: first.credential })).status,
    400
  );
  for (const claims of [
    { nonce: "wrong" },
    { aud: "evil-client" },
    { iss: "https://evil.test" },
    { email_verified: false },
    { exp: 0 },
    { exp: null },
  ])
    assert.equal((await f.google(f.client(), claims)).result.status, 401);
});

test("wallet proof links Google to an existing recovery identity; prevents duplicate cross-account links", async (t) => {
  const f = await fixture(t),
    id = identity();
  const n = await f.api.request("/google/nonce", {}),
    credential = JSON.stringify({
      iss: "accounts.google.com",
      aud: "test-client",
      sub: "linked-1",
      email: "linked@gmail.com",
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: n.body.nonce,
    });
  const linked = await f.signed(id, "link-google", "/google/link", {
    credential,
    identity: id,
  });
  assert.equal(linked.status, 200, JSON.stringify(linked.body));
  assert.deepEqual(linked.body.identity, id);
  const restored = await f.google(f.client(), {
    sub: "linked-1",
    email: "linked@gmail.com",
  });
  assert.deepEqual(restored.result.body.identity, id);
  const other = identity(),
    c = f.client(),
    n2 = await c.request("/google/nonce", {}),
    credential2 = JSON.stringify({
      ...JSON.parse(credential),
      nonce: n2.body.nonce,
    });
  const duplicate = await f.signed(
    other,
    "link-google",
    "/google/link",
    { credential: credential2, identity: other },
    c
  );
  assert.equal(duplicate.status, 409);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 1);
});

test("email linking requires confirmation and preserves key version on newer backup", async (t) => {
  const f = await fixture(t),
    id = identity();
  id.keyVersion = 3;
  const linked = await f.signed(id, "link-email", "/email/link", {
    email: "link@example.com",
    password: PASSWORD,
    identity: id,
  });
  assert.equal(linked.status, 200);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM identities").get().n, 0);
  assert.equal(readdirSync(path.join(f.dir, "keys")).length, 1);
  const verified = await f.api.request("/email/verify", {
    password: PASSWORD,
    token: f.emailToken(),
  });
  assert.deepEqual(verified.body.identity, id);
  assert.equal(readdirSync(path.join(f.dir, "keys")).length, 1);
  const updated = { ...id, keyVersion: 5 };
  const next = await f.signed(updated, "link-email", "/email/link", {
    email: "new@example.com",
    password: PASSWORD,
    identity: updated,
  });
  assert.equal(next.status, 200);
  assert.equal(
    (
      await f.api.request("/email/verify", {
        password: PASSWORD,
        token: f.emailToken(),
      })
    ).body.identity.keyVersion,
    5
  );
  const old = await f.signed(id, "link-email", "/email/link", {
    email: "older@example.com",
    password: PASSWORD,
    identity: id,
  });
  assert.equal(old.status, 200);
  assert.equal(
    (
      await f.api.request("/email/verify", {
        password: PASSWORD,
        token: f.emailToken(),
      })
    ).body.identity.keyVersion,
    5
  );
});

test("password reset revokes every session and prior reset token", async (t) => {
  const f = await fixture(t),
    id = await f.signup(),
    other = f.client();
  await other.request("/email/login", {
    email: "one@example.com",
    password: PASSWORD,
  });
  await f.api.request("/email/forgot", { email: "one@example.com" });
  const old = f.emailToken();
  await f.api.request("/email/forgot", { email: "one@example.com" });
  const fresh = f.emailToken();
  const reset = await f.api.request("/email/reset", {
    token: fresh,
    password: "a different strong password",
  });
  assert.equal(reset.status, 200);
  assert.deepEqual(reset.body.identity, id);
  assert.equal((await other.request("/session")).status, 401);
  assert.equal(
    (await f.api.request("/email/reset", { token: old, password: PASSWORD }))
      .status,
    400
  );
  assert.equal(
    (
      await other.request("/email/login", {
        email: "one@example.com",
        password: PASSWORD,
      })
    ).status,
    401
  );
  assert.equal(
    (
      await other.request("/email/login", {
        email: "one@example.com",
        password: "a different strong password",
      })
    ).status,
    200
  );
});

test("last unlink erases envelopes, pending seeds and sessions; fresh relink succeeds", async (t) => {
  const f = await fixture(t),
    id = await f.signup(),
    other = f.client();
  await other.request("/email/login", {
    email: "one@example.com",
    password: PASSWORD,
  });
  await f.signed(id, "link-email", "/email/link", {
    email: "pending@example.com",
    password: PASSWORD,
    identity: id,
  });
  const pending = f.emailToken();
  const unconfirmed = await f.signed(id, "unlink", "/unlink", {
    account: id.account,
    identityId: "all",
  });
  assert.equal(unconfirmed.status, 400);
  const removed = await f.signed(id, "unlink", "/unlink", {
    account: id.account,
    identityId: "all",
    backupConfirmed: true,
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.hostedAccessRemoved, true);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 0);
  assert.equal(
    f.db
      .prepare("SELECT COUNT(*) n FROM tokens WHERE account=?")
      .get(id.account).n,
    0
  );
  assert.deepEqual(readdirSync(path.join(f.dir, "keys")), []);
  assert.equal((await other.request("/session")).status, 401);
  assert.equal(
    (
      await f.api.request("/email/verify", {
        password: PASSWORD,
        token: pending,
      })
    ).status,
    400
  );
  const relink = await f.signed(id, "link-email", "/email/link", {
    email: "again@example.com",
    password: PASSWORD,
    identity: id,
  });
  assert.equal(relink.status, 200, JSON.stringify(relink.body));
  assert.deepEqual(
    (
      await f.api.request("/email/verify", {
        password: PASSWORD,
        token: f.emailToken(),
      })
    ).body.identity,
    id
  );
});

test("removing one login revokes all sessions while another login and seed remain", async (t) => {
  const f = await fixture(t),
    id = await f.signup();
  await f.signed(id, "link-email", "/email/link", {
    email: "second@example.com",
    password: PASSWORD,
    identity: id,
  });
  await f.api.request("/email/verify", {
    password: PASSWORD,
    token: f.emailToken(),
  });
  const original = f.db
    .prepare("SELECT id FROM identities WHERE email='one@example.com'")
    .get().id;
  const removed = await f.signed(id, "unlink", "/unlink", {
    account: id.account,
    identityId: original,
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.hostedAccessRemoved, false);
  assert.equal(removed.body.links.length, 1);
  assert.equal(
    (
      await f.client().request("/email/login", {
        email: "one@example.com",
        password: PASSWORD,
      })
    ).status,
    401
  );
  assert.deepEqual(
    (
      await f.client().request("/email/login", {
        email: "second@example.com",
        password: PASSWORD,
      })
    ).body.identity,
    id
  );
});

test("recipient lookup is exact, opt-in and ignores third-party Google email ownership", async (t) => {
  const f = await fixture(t),
    id = await f.signup(),
    sender = identity();
  const lookup = () =>
    f.signed(sender, "lookup", "/lookup", {
      account: sender.account,
      email: "one@example.com",
    });
  assert.equal((await lookup()).body.address, null);
  await f.signed(id, "discovery", "/discovery", {
    account: id.account,
    enabled: true,
  });
  assert.equal((await lookup()).body.address, id.account);
  assert.equal(
    (
      await f.signed(sender, "lookup", "/lookup", {
        account: sender.account,
        email: "on@example.com",
      })
    ).body.address,
    null
  );
  const google = (
    await f.google(f.client(), { email: "third-party@example.net" })
  ).result.body.identity;
  await f.signed(google, "discovery", "/discovery", {
    account: google.account,
    enabled: true,
  });
  assert.equal(
    (
      await f.signed(sender, "lookup", "/lookup", {
        account: sender.account,
        email: "third-party@example.net",
      })
    ).body.address,
    null
  );
  await f.signed(id, "unlink", "/unlink", {
    account: id.account,
    identityId: "all",
    backupConfirmed: true,
  });
  assert.equal((await lookup()).body.address, null);
});

test("restoring a stale database and key backup cannot resurrect erased hosted access", async (t) => {
  const f = await fixture(t),
    id = await f.signup();
  await f.signed(id, "link-email", "/email/link", {
    email: "pending@example.com",
    password: PASSWORD,
    identity: id,
  });
  const pending = f.emailToken();
  f.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const dbBackup = readFileSync(path.join(f.dir, "accounts.sqlite")),
    keys = readdirSync(path.join(f.dir, "keys")).map((name) => [
      name,
      readFileSync(path.join(f.dir, "keys", name)),
    ]);
  await f.signed(id, "unlink", "/unlink", {
    account: id.account,
    identityId: "all",
    backupConfirmed: true,
  });
  // Stop first, restore only the stale database/keys, preserve latest independent journal.
  await f.restart(() => {
    writeFileSync(path.join(f.dir, "accounts.sqlite"), dbBackup);
    for (const [name, bytes] of keys)
      writeFileSync(path.join(f.dir, "keys", name), bytes);
  });
  assert.equal((await f.api.request("/session")).status, 401);
  assert.equal(
    (
      await f.api.request("/email/login", {
        email: "one@example.com",
        password: PASSWORD,
      })
    ).status,
    401
  );
  assert.equal(
    (
      await f.api.request("/email/verify", {
        password: PASSWORD,
        token: pending,
      })
    ).status,
    400
  );
  assert.deepEqual(readdirSync(path.join(f.dir, "keys")), []);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 0);
});

test("account endpoints enforce mailbox and authenticated lookup limits", async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 3; i++)
    assert.equal(
      (await f.api.request("/email/forgot", { email: "limit@example.com" }))
        .status,
      200
    );
  assert.equal(
    (await f.api.request("/email/forgot", { email: "limit@example.com" }))
      .status,
    429
  );
  const id = identity();
  for (let i = 0; i < 20; i++)
    assert.equal(
      (
        await f.signed(id, "lookup", "/lookup", {
          account: id.account,
          email: "none@example.com",
        })
      ).status,
      200
    );
  assert.equal(
    (
      await f.signed(id, "lookup", "/lookup", {
        account: id.account,
        email: "none@example.com",
      })
    ).status,
    429
  );
});

test("confirmation requires the initiating password, avoiding unsolicited account pre-hijacking", async (t) => {
  const f = await fixture(t);
  await f.api.request("/email/signup", {
    email: "victim@example.com",
    password: PASSWORD,
  });
  const raw = f.emailToken();
  assert.equal(
    (await f.api.request("/email/verify", { token: raw })).status,
    400
  );
  assert.equal(
    (
      await f.api.request("/email/verify", {
        token: raw,
        password: "unknown attacker-chosen password",
      })
    ).status,
    401
  );
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 0);
  assert.equal(
    (await f.api.request("/email/verify", { token: raw, password: PASSWORD }))
      .status,
    200
  );
});

test("non-authoritative Google email does not block its mailbox owner signing up", async (t) => {
  const f = await fixture(t);
  await f.google(f.api, { email: "real-owner@example.org" });
  const id = await f.signup("real-owner@example.org", f.client());
  assert.ok(id.account);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 2);
});

function pauseNextPassword(f) {
  let unblock, entered;
  const ready = new Promise((resolve) => (entered = resolve)),
    held = new Promise((resolve) => (unblock = resolve));
  f.hooks.afterPasswordWork = async () => {
    delete f.hooks.afterPasswordWork;
    entered();
    await held;
  };
  return { ready, unblock };
}

test("concurrent unlink cannot leave a pending seed after email-link password hashing", async (t) => {
  const f = await fixture(t),
    id = await f.signup();
  const payload = {
    email: "race-link@example.com",
    password: PASSWORD,
    identity: id,
  };
  const proof = await f.proof(id, "link-email", payload);
  const gate = pauseNextPassword(f),
    link = f.api.request("/email/link", { ...payload, proof });
  await gate.ready;
  const removed = await f.signed(id, "unlink", "/unlink", {
    account: id.account,
    identityId: "all",
    backupConfirmed: true,
  });
  assert.equal(removed.status, 200);
  gate.unblock();
  assert.equal((await link).status, 403);
  assert.equal(
    f.db
      .prepare("SELECT COUNT(*) n FROM tokens WHERE account=?")
      .get(id.account).n,
    0
  );
  assert.deepEqual(readdirSync(path.join(f.dir, "keys")), []);
});

test("password reset during login hashing invalidates the in-flight old-password login", async (t) => {
  const f = await fixture(t);
  await f.signup();
  await f.api.request("/email/forgot", { email: "one@example.com" });
  const raw = f.emailToken();
  const gate = pauseNextPassword(f),
    login = f.client().request("/email/login", {
      email: "one@example.com",
      password: PASSWORD,
    });
  await gate.ready;
  assert.equal(
    (
      await f.api.request("/email/reset", {
        token: raw,
        password: "completely new password",
      })
    ).status,
    200
  );
  gate.unblock();
  assert.equal((await login).status, 401);
});

test("expiry erases pending identity envelopes instead of leaving hosted recovery material", async (t) => {
  const f = await fixture(t),
    id = identity();
  await f.signed(id, "link-email", "/email/link", {
    email: "pending-expiry@example.com",
    password: PASSWORD,
    identity: id,
  });
  assert.equal(readdirSync(path.join(f.dir, "keys")).length, 1);
  f.advance(31 * 60000);
  assert.equal(
    (
      await f.api.request("/email/verify", {
        token: f.emailToken(),
        password: PASSWORD,
      })
    ).status,
    400
  );
  for (let i = 0; i < 100; i++) await f.api.request("/config");
  assert.deepEqual(readdirSync(path.join(f.dir, "keys")), []);
});

test("SMTP failure fails closed and destroys pending email-link seed keys", async (t) => {
  const f = await fixture(t),
    id = identity();
  f.hooks.sendMail = async () => {
    throw Error("SMTP unavailable");
  };
  const failed = await f.signed(id, "link-email", "/email/link", {
    email: "failed@example.com",
    password: PASSWORD,
    identity: id,
  });
  assert.equal(failed.status, 503);
  assert.deepEqual(readdirSync(path.join(f.dir, "keys")), []);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM tokens").get().n, 0);
});

test("stale database restore does not restore a password invalidated by reset", async (t) => {
  const f = await fixture(t);
  await f.signup();
  f.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const backup = readFileSync(path.join(f.dir, "accounts.sqlite"));
  await f.api.request("/email/forgot", { email: "one@example.com" });
  assert.equal(
    (
      await f.api.request("/email/reset", {
        token: f.emailToken(),
        password: "new password for reset",
      })
    ).status,
    200
  );
  await f.restart(() =>
    writeFileSync(path.join(f.dir, "accounts.sqlite"), backup)
  );
  assert.equal(
    (
      await f.api.request("/email/login", {
        email: "one@example.com",
        password: PASSWORD,
      })
    ).status,
    401
  );
});

test("concurrent Google nonce replay yields only one authenticated response", async (t) => {
  const f = await fixture(t);
  const nonce = (await f.api.request("/google/nonce", {})).body.nonce;
  const credential = JSON.stringify({
    iss: "accounts.google.com",
    aud: "test-client",
    sub: "concurrent-sub",
    email: "concurrent@gmail.com",
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 3600,
    nonce,
  });
  const results = await Promise.all([
    f.api.request("/google", { credential }),
    f.api.request("/google", { credential }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounts").get().n, 1);
});

test("unverified email-link requests do not reveal another account registration", async (t) => {
  const f = await fixture(t);
  await f.signup();
  const other = identity();
  const existing = await f.signed(other, "link-email", "/email/link", {
    email: "one@example.com",
    password: PASSWORD,
    identity: other,
  });
  const missing = await f.signed(other, "link-email", "/email/link", {
    email: "unknown@example.com",
    password: PASSWORD,
    identity: other,
  });
  assert.equal(existing.status, 200);
  assert.deepEqual(existing.body, missing.body);
});

test("startup refuses a database restore without its independent revocation journal", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "osp-restore-test-"));
  const cfg = {
    dataDir: dir,
    masterKey: "ab".repeat(32),
    webOrigin: ORIGIN,
    publicOrigin: "http://localhost:8791",
    secureCookies: false,
  };
  try {
    const service = await createAccountServer(cfg);
    await service.close();
    rmSync(path.join(dir, "revocations.jsonl"));
    await assert.rejects(createAccountServer(cfg), /latest revocation journal/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("X can link to an existing email wallet, and unlinking X leaves email access intact", async (t) => {
  const f = await fixture(t, { xClientId: "x-client", xClientSecret: "x-secret" });
  const id = await f.signup();
  const start = await f.api.request("/x/start", { mode: "link", account: id.account });
  assert.equal(start.status, 200);
  const callback = await f.api.request("/x/callback?" + new URLSearchParams({
    state: start.body.flowId, code: JSON.stringify({ subject: "123456", username: "example_user" }),
  }));
  assert.equal(callback.status, 303);
  const linked = await f.signed(id, "link-x", "/x/link", { flowId: start.body.flowId, identity: id });
  assert.equal(linked.status, 200);
  assert.deepEqual(linked.body.identity, id);
  assert.deepEqual(linked.body.links.map(link => link.provider).sort(), ["email", "x"]);
  const x = linked.body.links.find(link => link.provider === "x");
  const removed = await f.signed(id, "unlink", "/unlink", { account: id.account, identityId: x.id, backupConfirmed: true });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.hostedAccessRemoved, false);
  assert.deepEqual(removed.body.links.map(link => link.provider), ["email"]);
  assert.deepEqual((await f.client().request("/email/login", { email: "one@example.com", password: PASSWORD })).body.identity, id);
  assert.equal(f.db.prepare("PRAGMA user_version").get().user_version, 1);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM identity_profiles").get().n, 0);
});
