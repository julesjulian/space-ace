// Web push: a notification for a browser that no longer has the game open. The page hands over a subscription, which is
// an address at the browser maker's push service plus two keys, and we post an encrypted message there.
// It's written out with Web Crypto because the game has no dependencies: RFC 8291 for the encryption, RFC 8292 for the
// signature that says who is sending.
const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts) => new Uint8Array(parts.flatMap((p) => [...new Uint8Array(p)]));
const curve = (name) => ({ name, namedCurve: "P-256" });

// The push services of Chrome, Safari, Firefox and Edge. The address comes from the page, so without this list anyone
// could make the Worker post to any server.
const SERVICES = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;
// extra: another address to allow, for the tests.
export function validSub(s, extra) {
  if (typeof s?.endpoint !== "string" || s.endpoint.length > 1500) return null;
  if (!SERVICES.test(s.endpoint) && !(extra && s.endpoint.startsWith(extra))) return null;
  const { p256dh, auth } = s.keys || {};
  if (!/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth)) return null;
  return { endpoint: s.endpoint, keys: { p256dh, auth } };
}

// The game's own key pair. Browsers tie a subscription to the public half.
export async function createKeys() {
  const pair = await crypto.subtle.generateKey(curve("ECDSA"), true, ["sign", "verify"]);
  return {
    publicKey: b64(await crypto.subtle.exportKey("raw", pair.publicKey)),
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

const tokens = new Map(); // push service → its signed token; Apple asks not to renew it more than once an hour
async function token(audience, subject, keys) {
  const now = Math.floor(Date.now() / 1000), id = audience + " " + subject;
  const known = tokens.get(id);
  if (known && known.exp - now > 3600) return known.jwt;
  const exp = now + 12 * 3600;
  const body = [{ typ: "JWT", alg: "ES256" }, { aud: audience, exp, sub: subject }].map((o) => b64(enc.encode(JSON.stringify(o)))).join(".");
  const key = await crypto.subtle.importKey("jwk", keys.privateKey, curve("ECDSA"), false, ["sign"]);
  const jwt = body + "." + b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(body)));
  tokens.set(id, { jwt, exp });
  return jwt;
}

async function hkdf(secret, salt, info, bytes) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8);
}

// Only the browser that made the subscription can read the result; the push service can't.
async function encrypt(text, { p256dh, auth }) {
  const theirs = unb64(p256dh);
  const pair = await crypto.subtle.generateKey(curve("ECDH"), true, ["deriveBits"]);
  const ours = await crypto.subtle.exportKey("raw", pair.publicKey);
  const theirKey = await crypto.subtle.importKey("raw", theirs, curve("ECDH"), false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, pair.privateKey, 256);
  const secret = await hkdf(shared, unb64(auth), join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await hkdf(secret, salt, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const iv = await hkdf(secret, salt, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  // The 2 marks the last record. Before the text go the salt, the record size (4096) and our public key.
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, join(enc.encode(text), [2]));
  return join(salt, [0, 0, 16, 0, 65], ours, sealed);
}

// Says whether the push service took the message.
export async function push(sub, data, keys, subject) {
  const { origin } = new URL(sub.endpoint);
  const response = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${await token(origin, subject, keys)}, k=${keys.publicKey}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "600", // a phone that's off for longer than this would only hear about a friend who has left again
      Urgency: "high",
    },
    body: await encrypt(JSON.stringify(data), sub.keys),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  return response.ok;
}
