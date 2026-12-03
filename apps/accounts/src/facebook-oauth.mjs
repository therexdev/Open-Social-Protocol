import { createHmac, timingSafeEqual } from "node:crypto";

export const FACEBOOK_GRAPH_VERSION = "v27.0";
const GRAPH_ORIGIN = `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}`;
const MAX_RESPONSE_BYTES = 64 * 1024;
const TIMEOUT_MS = 10000;
const numericId = value => typeof value === "string" && /^[1-9][0-9]{0,29}$/.test(value);
// Meta documents app_id both as a decimal string and as a JSON number.
// Only exactly representable positive integers may be normalized from numbers.
const normalizedAppId = value => numericId(value) ? value : Number.isSafeInteger(value) && value > 0 ? String(value) : undefined;
const printable = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max && !/[^\x21-\x7e]/.test(value);

/** Only these fixed errors are safe to expose; provider response bodies may
 * contain credentials or other identifying data. */
export class FacebookOAuthError extends Error {
  constructor(code = "facebook_verification_failed", message = "Facebook sign-in could not be verified. Please try again.") {
    super(message);
    this.name = "FacebookOAuthError";
    this.code = code;
  }
}

async function requestJson(fetchFn, url, init) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let response, reader;
  let rejectAborted;
  const aborted = new Promise((_, reject) => { rejectAborted = reject; });
  const onAbort = () => rejectAborted(new FacebookOAuthError());
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  try {
    const pendingResponse = Promise.resolve().then(() => fetchFn(url, { ...init, redirect: "error", signal }));
    // Native fetch observes AbortSignal through body consumption. Also bound the
    // await itself so an injected transport or stalled reader cannot hold a flow.
    void pendingResponse.then(late => {
      if (signal.aborted && late?.body) void late.body.cancel().catch(() => {});
    }, () => {});
    response = await Promise.race([pendingResponse, aborted]);
    if (response.status === 429)
      throw new FacebookOAuthError("facebook_rate_limited", "Facebook is receiving too many requests. Please try again shortly.");
    if (response.status >= 500)
      throw new FacebookOAuthError("facebook_unavailable", "Facebook sign-in is temporarily unavailable. Please try another sign-in method.");
    if (!response.ok || !response.body) throw new FacebookOAuthError();
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new FacebookOAuthError();
    reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new FacebookOAuthError();
      chunks.push(Buffer.from(value));
    }
    const result = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result) || result.error) throw new FacebookOAuthError();
    return result;
  } catch (error) {
    if (error instanceof FacebookOAuthError) throw error;
    throw new FacebookOAuthError();
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (reader) {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    } else if (response?.body) void response.body.cancel().catch(() => {});
  }
}

function validRedirect(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !url.hash &&
      (url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  } catch { return false; }
}

/** Verify a new authorization code entirely on the server. The stable app-scoped
 * ID identifies the wallet; an optional name is only a display label. Names and
 * emails never identify or merge an Open Social wallet. Tokens are used in memory
 * for these requests only. */
export async function verifyFacebookCode({ code, redirectUri, appId, appSecret }, fetchFn = globalThis.fetch, now = Date.now) {
  if (!printable(code, 4096) || !validRedirect(redirectUri) || !numericId(appId) || !printable(appSecret, 4096))
    throw new FacebookOAuthError();
  // Meta's documented code exchange uses GET. This URL is server-only and is
  // never logged, persisted, redirected to a browser, or included in errors.
  const exchangeUrl = new URL(GRAPH_ORIGIN + "/oauth/access_token");
  for (const [key, value] of Object.entries({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code }))
    exchangeUrl.searchParams.set(key, value);
  const token = await requestJson(fetchFn, exchangeUrl.href, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!printable(token.access_token, 16384) || typeof token.token_type !== "string" || token.token_type.toLowerCase() !== "bearer")
    throw new FacebookOAuthError();
  const debugUrl = new URL(GRAPH_ORIGIN + "/debug_token");
  debugUrl.searchParams.set("input_token", token.access_token);
  const inspected = await requestJson(fetchFn, debugUrl.href, {
    method: "GET",
    headers: { Authorization: `Bearer ${appId}|${appSecret}`, Accept: "application/json" },
  });
  const data = inspected.data, timestamp = now();
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      data.is_valid !== true || normalizedAppId(data.app_id) !== appId || data.type !== "USER" || !numericId(data.user_id) ||
      !Number.isSafeInteger(data.expires_at) || data.expires_at * 1000 <= timestamp ||
      !Number.isSafeInteger(data.data_access_expires_at) || data.data_access_expires_at < 0 ||
      data.data_access_expires_at !== 0 && data.data_access_expires_at * 1000 <= timestamp)
    throw new FacebookOAuthError();
  const meUrl = new URL(GRAPH_ORIGIN + "/me");
  meUrl.searchParams.set("fields", "id,name");
  meUrl.searchParams.set("appsecret_proof", createHmac("sha256", appSecret).update(token.access_token).digest("hex"));
  const user = await requestJson(fetchFn, meUrl.href, {
    method: "GET",
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
  });
  if (!numericId(user.id) || user.id !== data.user_id) throw new FacebookOAuthError();
  let displayName;
  if (user.name !== undefined) {
    if (typeof user.name !== "string" || !user.name.trim() || user.name.length > 200 ||
        Buffer.byteLength(user.name, "utf8") > 800 || /[\x00-\x1f\x7f]/.test(user.name)) throw new FacebookOAuthError();
    displayName = user.name.trim();
  }
  // The provider requests may have consumed the last seconds of a token's life.
  // A zero data-access timestamp reports no positive deadline. It is not a
  // promise of permanent access; the fresh, valid USER token and /me checks above
  // still apply, including a positive future access-token expiration.
  if (data.expires_at * 1000 <= now() || data.data_access_expires_at !== 0 && data.data_access_expires_at * 1000 <= now()) throw new FacebookOAuthError();
  return { subject: user.id, ...(displayName && { displayName }) };
}

function decodeSegment(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new FacebookOAuthError("invalid_facebook_callback", "Facebook's callback could not be verified.");
  const value = Buffer.from(segment, "base64url");
  if (value.toString("base64url") !== segment) throw new FacebookOAuthError("invalid_facebook_callback", "Facebook's callback could not be verified.");
  return value;
}

/** Verify Meta's server-to-server deauthorization/deletion signature. No arbitrary
 * past-age limit is imposed: delayed callbacks must still revoke old links. The
 * caller must compare issuedAt with the link's creation time and retain replay
 * protection so an old callback cannot erase a newly authorized association. */
export function parseFacebookSignedRequest(raw, appSecret, now = Date.now) {
  const invalid = () => { throw new FacebookOAuthError("invalid_facebook_callback", "Facebook's callback could not be verified."); };
  if (typeof raw !== "string" || raw.length > 16384 || !printable(appSecret, 4096)) return invalid();
  const parts = raw.split(".");
  if (parts.length !== 2) return invalid();
  const signature = decodeSegment(parts[0]), payload = decodeSegment(parts[1]);
  const expected = createHmac("sha256", appSecret).update(parts[1], "ascii").digest();
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return invalid();
  let data;
  try { data = JSON.parse(payload.toString("utf8")); } catch { return invalid(); }
  const timestamp = now();
  if (!data || typeof data !== "object" || Array.isArray(data) || data.algorithm !== "HMAC-SHA256" || !numericId(data.user_id) ||
      !Number.isSafeInteger(data.issued_at) || data.issued_at < 0 || data.issued_at * 1000 > timestamp + 300000 ||
      !Number.isSafeInteger(data.issued_at * 1000)) return invalid();
  if (data.expires !== undefined && (!Number.isSafeInteger(data.expires) || data.expires < 0 || data.expires !== 0 && data.expires * 1000 <= timestamp)) return invalid();
  return { subject: data.user_id, issuedAt: data.issued_at * 1000 };
}
