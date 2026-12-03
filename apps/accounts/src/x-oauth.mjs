const TOKEN_URL = "https://api.x.com/2/oauth2/token";
const USER_URL = "https://api.x.com/2/users/me";
const MAX_RESPONSE_BYTES = 64 * 1024;
const TIMEOUT_MS = 10000;

/** Safe to return to the browser: never includes provider bodies or credentials. */
export class XOAuthError extends Error {
  constructor(code = "x_verification_failed", message = "X sign-in could not be verified. Please try again.") {
    super(message);
    this.name = "XOAuthError";
    this.code = code;
  }
}

const formEncode = value => new URLSearchParams({ v: value }).toString().slice(2);

async function requestJson(fetchFn, url, init) {
  // Native fetch applies its abort signal through response body consumption.
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let response, reader;
  try {
    response = await fetchFn(url, { ...init, redirect: "error", signal });
    if (response.status === 429)
      throw new XOAuthError("x_rate_limited", "X is receiving too many requests. Please try again shortly.");
    if (response.status === 402 || response.status >= 500)
      throw new XOAuthError("x_unavailable", "X sign-in is temporarily unavailable. Please try another sign-in method.");
    if (!response.ok || !response.body) throw new XOAuthError();
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new XOAuthError();
    reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new XOAuthError();
      chunks.push(Buffer.from(value));
    }
    const value = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new XOAuthError();
    return value;
  } catch (error) {
    if (error instanceof XOAuthError) throw error;
    // Fetch errors and JSON errors may include request data or provider text.
    throw new XOAuthError();
  } finally {
    if (reader) {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    } else if (response?.body) void response.body.cancel().catch(() => {});
  }
}

/** Exchange a one-use code and verify the current X user. Tokens stay in memory
 * only for these two requests; email fields are intentionally ignored. */
export async function verifyXCode({ code, verifier, redirectUri, clientId, clientSecret }, fetchFn = globalThis.fetch) {
  if (typeof code !== "string" || !code || code.length > 4096 ||
      typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      typeof redirectUri !== "string" || !redirectUri || redirectUri.length > 2048 ||
      typeof clientId !== "string" || !clientId || clientId.length > 4096 ||
      typeof clientSecret !== "string" || !clientSecret || clientSecret.length > 4096)
    throw new XOAuthError();
  const credentials = Buffer.from(`${formEncode(clientId)}:${formEncode(clientSecret)}`).toString("base64");
  const token = await requestJson(fetchFn, TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }),
  });
  if (typeof token.access_token !== "string" || !token.access_token || token.access_token.length > 16384 ||
      /[^\x21-\x7e]/.test(token.access_token) || typeof token.token_type !== "string" || token.token_type.toLowerCase() !== "bearer")
    throw new XOAuthError();
  const user = await requestJson(fetchFn, USER_URL, {
    method: "GET",
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
  });
  if (!user.data || typeof user.data !== "object" || Array.isArray(user.data) ||
      typeof user.data.id !== "string" || !/^[1-9][0-9]{0,29}$/.test(user.data.id) ||
      typeof user.data.username !== "string" || !/^[A-Za-z0-9_]{1,15}$/.test(user.data.username))
    throw new XOAuthError();
  return { subject: user.data.id, username: user.data.username };
}
