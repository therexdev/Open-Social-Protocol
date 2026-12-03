import test from "node:test";
import assert from "node:assert/strict";
import { verifyXCode, XOAuthError } from "../src/x-oauth.mjs";

const options = {
  code: "one-use-code",
  verifier: "v".repeat(43),
  redirectUri: "https://accounts.example.com/api/accounts/x/callback",
  clientId: "client",
  clientSecret: "client-secret",
};
const token = { access_token: "provider-access-token", token_type: "bearer", scope: "tweet.read users.read" };
const user = { data: { id: "1234567890", username: "example_user", name: "Example", confirmed_email: "do-not-trust@example.com" } };
const json = (value, init) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" }, ...init });
function mock(responses) {
  const calls = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      assert.ok(response, "Unexpected extra provider request");
      return response;
    },
  };
}

test("exchanges one code with confidential-client PKCE and returns only stable user ID and username", async () => {
  const f = mock([json(token), json(user)]);
  assert.deepEqual(await verifyXCode(options, f.fetch), { subject: "1234567890", username: "example_user" });
  assert.equal(f.calls.length, 2);
  const [exchange, lookup] = f.calls;
  assert.equal(exchange.url, "https://api.x.com/2/oauth2/token");
  assert.equal(exchange.init.method, "POST");
  assert.equal(exchange.init.headers.Authorization, "Basic " + Buffer.from("client:client-secret").toString("base64"));
  assert.deepEqual(Object.fromEntries(exchange.init.body), {
    grant_type: "authorization_code", code: options.code, redirect_uri: options.redirectUri, code_verifier: options.verifier,
  });
  assert.equal(lookup.url, "https://api.x.com/2/users/me");
  assert.equal(lookup.init.headers.Authorization, "Bearer provider-access-token");
  for (const { init } of f.calls) {
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
  }
});

test("encodes confidential credentials before Basic authentication", async () => {
  const f = mock([json(token), json(user)]);
  await verifyXCode({ ...options, clientId: "client: a", clientSecret: "s&+é" }, f.fetch);
  assert.equal(Buffer.from(f.calls[0].init.headers.Authorization.slice(6), "base64").toString(), "client%3A+a:s%26%2B%C3%A9");
});

test("never exposes provider bodies, transport errors, tokens, or credentials in errors", async () => {
  for (const response of [
    json({ error: "secret-client-secret provider-access-token" }, { status: 400 }),
    new Response("secret-provider-access-token", { status: 200 }),
    new Error("failed URL with client-secret and one-use-code"),
  ]) {
    const f = mock([response]);
    await assert.rejects(verifyXCode(options, f.fetch), error => {
      assert.ok(error instanceof XOAuthError);
      assert.equal(error.code, "x_verification_failed");
      assert.doesNotMatch(String(error), /client-secret|provider-access-token|one-use-code/);
      return true;
    });
    assert.equal(f.calls.length, 1);
  }
});

test("returns safe rate and availability errors without accepting provider claims", async () => {
  for (const [status, code] of [[429, "x_rate_limited"], [402, "x_unavailable"], [503, "x_unavailable"]]) {
    const f = mock([json({ secret: "hidden" }, { status })]);
    await assert.rejects(verifyXCode(options, f.fetch), error => error instanceof XOAuthError && error.code === code);
    assert.equal(f.calls.length, 1);
  }
});

test("rejects malformed token responses before user lookup", async () => {
  for (const value of [null, [], {}, { ...token, token_type: "Basic" }, { ...token, access_token: "bad\r\ntoken" }, { ...token, access_token: "bad\u0000token" }, { ...token, access_token: "x".repeat(16385) }]) {
    const f = mock([json(value)]);
    await assert.rejects(verifyXCode(options, f.fetch), XOAuthError);
    assert.equal(f.calls.length, 1);
  }
});

test("rejects missing, non-string, nonnumeric IDs and malformed usernames instead of trusting email", async () => {
  for (const data of [null, [], {}, { ...user.data, id: 123 }, { ...user.data, id: "0" }, { ...user.data, id: "name" }, { ...user.data, id: "1".repeat(31) }, { ...user.data, username: "@name" }, { ...user.data, username: "x".repeat(16) }]) {
    const f = mock([json(token), json({ data })]);
    await assert.rejects(verifyXCode(options, f.fetch), XOAuthError);
    assert.equal(f.calls.length, 2);
  }
});

test("rejects oversized response headers and streamed bodies", async () => {
  for (const response of [
    json(token, { headers: { "Content-Length": "65537" } }),
    json({ ...token, ignored: "x".repeat(65537) }),
  ]) {
    const f = mock([response]);
    await assert.rejects(verifyXCode(options, f.fetch), XOAuthError);
    assert.equal(f.calls.length, 1);
  }
});

test("rejects malformed request parameters without provider traffic", async () => {
  for (const patch of [{ code: "" }, { code: "x".repeat(4097) }, { verifier: "short" }, { verifier: " ".repeat(43) }, { clientId: "" }, { clientSecret: "" }, { redirectUri: "" }]) {
    const f = mock([]);
    await assert.rejects(verifyXCode({ ...options, ...patch }, f.fetch), XOAuthError);
    assert.equal(f.calls.length, 0);
  }
});

test("bounds provider body consumption with the request timeout and reports aborts safely", async () => {
  const original = AbortSignal.timeout;
  AbortSignal.timeout = milliseconds => {
    assert.equal(milliseconds, 10000);
    return AbortSignal.abort(new Error("secret-provider-abort"));
  };
  try {
    const f = mock([json(token)]);
    await assert.rejects(verifyXCode(options, f.fetch), error => error instanceof XOAuthError && !String(error).includes("secret-provider-abort"));
    assert.equal(f.calls.length, 1);
  } finally { AbortSignal.timeout = original; }
});
