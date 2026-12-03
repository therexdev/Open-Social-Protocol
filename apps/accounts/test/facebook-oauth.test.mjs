import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { FACEBOOK_GRAPH_VERSION, FacebookOAuthError, parseFacebookSignedRequest, verifyFacebookCode } from "../src/facebook-oauth.mjs";

const timestamp = 1_800_000_000_000;
const now = () => timestamp;
const options = { code: "one-use-code", redirectUri: "https://accounts.example.com/api/accounts/facebook/callback", appId: "1234567890", appSecret: "private-app-secret" };
const token = { access_token: "private-user-token", token_type: "bearer", expires_in: 3600 };
const data = { app_id: options.appId, type: "USER", is_valid: true, user_id: "9876543210", expires_at: timestamp / 1000 + 3600, data_access_expires_at: timestamp / 1000 + 7200 };
const user = { id: data.user_id, name: "Must not identify this account", email: "not-verified@example.com" };
const json = (value, init) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" }, ...init });
function mock(responses) {
  const calls = [];
  return { calls, fetch: async (url, init) => {
    calls.push({ url, init });
    const response = responses.shift();
    if (response instanceof Error) throw response;
    assert.ok(response, "Unexpected extra provider request");
    return response;
  } };
}
const signed = (payload, secret = options.appSecret) => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return createHmac("sha256", secret).update(encoded).digest("base64url") + "." + encoded;
};
const callback = { algorithm: "HMAC-SHA256", user_id: data.user_id, issued_at: timestamp / 1000 - 60, expires: 0 };

test("exchanges confidential code, inspects app-bound USER token and verifies stable /me ID", async () => {
  const f = mock([json(token), json({ data }), json(user)]);
  assert.equal(FACEBOOK_GRAPH_VERSION, "v27.0");
  assert.deepEqual(await verifyFacebookCode(options, f.fetch, now), { subject: data.user_id, displayName: user.name });
  assert.equal(f.calls.length, 3);
  const [exchange, inspect, me] = f.calls;
  assert.equal(new URL(exchange.url).origin + new URL(exchange.url).pathname, "https://graph.facebook.com/v27.0/oauth/access_token");
  assert.equal(exchange.init.method, "GET");
  assert.deepEqual(Object.fromEntries(new URL(exchange.url).searchParams), {
    client_id: options.appId, client_secret: options.appSecret, code: options.code, redirect_uri: options.redirectUri,
  });
  assert.equal(new URL(inspect.url).pathname, "/v27.0/debug_token");
  assert.equal(new URL(inspect.url).searchParams.get("input_token"), token.access_token);
  assert.equal(inspect.init.headers.Authorization, `Bearer ${options.appId}|${options.appSecret}`);
  const meUrl = new URL(me.url);
  assert.equal(meUrl.pathname, "/v27.0/me");
  assert.equal(meUrl.searchParams.get("fields"), "id,name");
  assert.equal(meUrl.searchParams.get("appsecret_proof"), createHmac("sha256", options.appSecret).update(token.access_token).digest("hex"));
  assert.equal(me.init.headers.Authorization, `Bearer ${token.access_token}`);
  for (const { init } of f.calls) {
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
  }
});

test("rejects wrong apps, non-user tokens, invalid users and expired or unsupported perpetual tokens before /me", async () => {
  const patches = [
    { app_id: "other-app" }, { app_id: 1234567891 }, { app_id: 0 }, { app_id: -1 }, { app_id: 1.5 }, { type: "APP" }, { type: "SYSTEM_USER" },
    { is_valid: false }, { is_valid: "true" }, { user_id: 9876543210 }, { user_id: "0" }, { user_id: "name" },
    { user_id: "1".repeat(31) }, { expires_at: timestamp / 1000 }, { expires_at: 0 },
    { expires_at: undefined }, { expires_at: String(data.expires_at) },
    { data_access_expires_at: timestamp / 1000 }, { data_access_expires_at: -1 }, { data_access_expires_at: undefined },
    { data_access_expires_at: "0" }, { data_access_expires_at: 1.5 },
  ];
  for (const patch of patches) {
    const f = mock([json(token), json({ data: { ...data, ...patch } })]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), FacebookOAuthError);
    assert.equal(f.calls.length, 2);
  }
  for (const invalid of [undefined, [], null]) {
    const f = mock([json(token), json({ data: invalid })]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), FacebookOAuthError);
  }
});

test("accepts exactly matching safe numeric app IDs but rejects unsafe numeric representations", async () => {
  for (const appId of [1234567890, 138483919580948, Number.MAX_SAFE_INTEGER]) {
    const f = mock([json(token), json({ data: { ...data, app_id: appId } }), json(user)]);
    assert.deepEqual(await verifyFacebookCode({ ...options, appId: String(appId) }, f.fetch, now), { subject: data.user_id, displayName: user.name });
  }
  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  const f = mock([json(token), json({ data: { ...data, app_id: unsafe } })]);
  await assert.rejects(verifyFacebookCode({ ...options, appId: String(unsafe) }, f.fetch, now), FacebookOAuthError);
  assert.equal(f.calls.length, 2);
});

test("accepts an explicit zero data-access timestamp only with a valid expiring USER token", async () => {
  const f = mock([json(token), json({ data: { ...data, data_access_expires_at: 0 } }), json(user)]);
  assert.deepEqual(await verifyFacebookCode(options, f.fetch, now), { subject: data.user_id, displayName: user.name });
  const invalid = mock([json(token), json({ data: { ...data, data_access_expires_at: 0, expires_at: 0 } })]);
  await assert.rejects(verifyFacebookCode(options, invalid.fetch, now), FacebookOAuthError);
  assert.equal(invalid.calls.length, 2);
});

test("rejects a /me mismatch and never identifies a wallet by name or email", async () => {
  for (const value of [{ id: "111" }, { id: Number(data.user_id) }, { name: user.name, email: user.email }]) {
    const f = mock([json(token), json({ data }), json(value)]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), FacebookOAuthError);
    assert.equal(f.calls.length, 3);
  }
});

test("accepts a missing name or a bounded plain display label without returning email", async () => {
  for (const [name, displayName] of [[undefined, undefined], ["  Ada Lovelace  ", "Ada Lovelace"], ["東京", "東京"]]) {
    const f = mock([json(token), json({ data }), json({ ...user, name })]);
    assert.deepEqual(await verifyFacebookCode(options, f.fetch, now), { subject: data.user_id, ...(displayName && { displayName }) });
  }
});

test("rejects present malformed names rather than reflecting unsafe provider values", async () => {
  for (const name of [null, 123, {}, "", "  ", "a".repeat(201), "name\ncontrol", "name\0control", "name\u007fcontrol"]) {
    const f = mock([json(token), json({ data }), json({ ...user, name })]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), FacebookOAuthError);
  }
});

test("rechecks expiry after the provider lookup returns", async () => {
  const f = mock([json(token), json({ data }), json(user)]);
  let calls = 0;
  await assert.rejects(verifyFacebookCode(options, f.fetch, () => calls++ ? data.expires_at * 1000 : timestamp), FacebookOAuthError);
  assert.equal(f.calls.length, 3);
});

test("rejects malformed token responses before inspection", async () => {
  for (const value of [null, [], {}, { ...token, token_type: "Basic" }, { ...token, access_token: "bad\r\ntoken" }, { ...token, access_token: "x".repeat(16385) }]) {
    const f = mock([json(value)]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), FacebookOAuthError);
    assert.equal(f.calls.length, 1);
  }
});

test("sanitizes provider bodies, JSON errors, API error objects and transport failures at every step", async () => {
  for (let step = 0; step < 3; step++) {
    for (const failure of [json({ error: "private-user-token private-app-secret" }, { status: 400 }), new Response("private-user-token"), json({ error: "private-app-secret" }), new Error("private-app-secret one-use-code")]) {
      const f = mock([json(token), json({ data }), json(user)].slice(0, step).concat(failure));
      await assert.rejects(verifyFacebookCode(options, f.fetch, now), error => {
        assert.ok(error instanceof FacebookOAuthError);
        assert.doesNotMatch(String(error), /private-|one-use-code/);
        return true;
      });
      assert.equal(f.calls.length, step + 1);
    }
  }
});

test("returns only safe provider rate and availability errors", async () => {
  for (const [status, code] of [[429, "facebook_rate_limited"], [503, "facebook_unavailable"]]) {
    const f = mock([json({ private: options.appSecret }, { status })]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), error => error instanceof FacebookOAuthError && error.code === code);
  }
});

test("bounds response size from headers and streamed body at each endpoint", async () => {
  for (let step = 0; step < 3; step++) {
    for (const response of [json(token, { headers: { "Content-Length": "65537" } }), json({ ignored: "x".repeat(65537) })]) {
      const f = mock([json(token), json({ data }), json(user)].slice(0, step).concat(response));
      await assert.rejects(verifyFacebookCode(options, f.fetch, now), FacebookOAuthError);
      assert.equal(f.calls.length, step + 1);
    }
  }
});

test("rejects malformed inputs and unsafe callback URLs without provider traffic", async () => {
  for (const patch of [{ code: "" }, { code: "x".repeat(4097) }, { code: "hello\nworld" }, { appId: "text" }, { appId: 123 }, { appSecret: "" }, { appSecret: "header\r\ninjection" }, { redirectUri: "" }, { redirectUri: "http://accounts.example.com" }, { redirectUri: "https://secret@accounts.example.com" }, { redirectUri: "https://accounts.example.com/#fragment" }]) {
    const f = mock([]);
    await assert.rejects(verifyFacebookCode({ ...options, ...patch }, f.fetch, now), FacebookOAuthError);
    assert.equal(f.calls.length, 0);
  }
});

test("honors body-consumption abort and never exposes its reason", async () => {
  const original = AbortSignal.timeout;
  AbortSignal.timeout = milliseconds => {
    assert.equal(milliseconds, 10000);
    return AbortSignal.abort(new Error("private-provider-abort"));
  };
  try {
    const f = mock([json(token)]);
    await assert.rejects(verifyFacebookCode(options, f.fetch, now), error => error instanceof FacebookOAuthError && !String(error).includes("private-provider-abort"));
  } finally { AbortSignal.timeout = original; }
});

test("aborts a stalled transport or body reader even when the transport ignores its signal", async () => {
  const original = AbortSignal.timeout;
  try {
    for (const stage of ["transport", "body"]) {
      const controller = new AbortController();
      AbortSignal.timeout = milliseconds => { assert.equal(milliseconds, 10000); return controller.signal; };
      let cancelled = false;
      const stalled = new ReadableStream({ cancel() { cancelled = true; } });
      const fetchFn = async () => stage === "transport" ? new Promise(() => {}) : new Response(stalled);
      const verification = verifyFacebookCode(options, fetchFn, now);
      // Let response acquisition and the body reader begin before the abort.
      await new Promise(resolve => setImmediate(resolve));
      controller.abort(new Error("private-transport-timeout"));
      await assert.rejects(verification, error => error instanceof FacebookOAuthError && !String(error).includes("private-transport-timeout"));
      if (stage === "body") assert.equal(cancelled, true);
    }
  } finally { AbortSignal.timeout = original; }
});

test("verifies signed deauthorization/deletion data and returns only subject and event time", () => {
  assert.deepEqual(parseFacebookSignedRequest(signed(callback), options.appSecret, now), { subject: data.user_id, issuedAt: callback.issued_at * 1000 });
  assert.deepEqual(parseFacebookSignedRequest(signed({ ...callback, ignored: "private-profile-data", expires: timestamp / 1000 + 60 }), options.appSecret, now), { subject: data.user_id, issuedAt: callback.issued_at * 1000 });
  assert.equal(parseFacebookSignedRequest(signed({ ...callback, issued_at: timestamp / 1000 - 86400 * 60 }), options.appSecret, now).issuedAt, timestamp - 86400 * 60 * 1000);
});

test("rejects forged, tampered, truncated and noncanonical signed requests", () => {
  const valid = signed(callback), [signature, payload] = valid.split(".");
  for (const raw of [signed(callback, "wrong-app-secret"), signature.slice(1) + "." + payload, signature + "." + payload + "a", valid + ".extra", signature + "=." + payload, signature + "." + payload + "=", "." + payload, "", "x".repeat(16385), undefined]) {
    assert.throws(() => parseFacebookSignedRequest(raw, options.appSecret, now), FacebookOAuthError);
  }
});

test("rejects signed callback claims that cannot safely identify or order a revocation", () => {
  for (const patch of [
    { algorithm: "HMAC-SHA1" }, { algorithm: "none" }, { user_id: 123 }, { user_id: "0" }, { user_id: undefined },
    { issued_at: undefined }, { issued_at: -1 }, { issued_at: 1.5 }, { issued_at: timestamp / 1000 + 301 },
    { issued_at: Number.MAX_SAFE_INTEGER }, { expires: timestamp / 1000 }, { expires: -1 }, { expires: "0" },
  ]) assert.throws(() => parseFacebookSignedRequest(signed({ ...callback, ...patch }), options.appSecret, now), FacebookOAuthError);
});

test("signed callback errors reveal neither body nor secret", () => {
  assert.throws(() => parseFacebookSignedRequest(signed({ ...callback, algorithm: "private-data" }), options.appSecret, now), error => {
    assert.equal(error.code, "invalid_facebook_callback");
    assert.doesNotMatch(String(error), /private-data|private-app-secret/);
    return true;
  });
});
