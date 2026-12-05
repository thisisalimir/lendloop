/**
 * HMAC-SHA256 request signing shared by both directions (Convex -> n8n and n8n -> Convex).
 *
 *   signature = hex(HMAC_SHA256(secret, `${timestamp}.${method}.${path}.${body}`))
 *   headers:   X-LendLoop-Timestamp: <unix seconds>
 *              X-LendLoop-Signature: v1=<signature>
 *
 * Including the method and path stops a valid signature from being replayed against another endpoint;
 * the timestamp window stops it from being replayed later. Each direction uses its own secret.
 */

export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function canonicalString(timestamp: string, method: string, path: string, body: string) {
  return `${timestamp}.${method.toUpperCase()}.${path}.${body}`;
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Constant-time comparison so the check doesn't leak how many characters matched. */
export function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signRequest(secret: string, method: string, path: string, body: string, nowMs = Date.now()) {
  const timestamp = String(Math.floor(nowMs / 1000));
  const signature = await hmacHex(secret, canonicalString(timestamp, method, path, body));
  return { [TIMESTAMP_HEADER]: timestamp, [SIGNATURE_HEADER]: `v1=${signature}` };
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export async function verifyRequest(opts: {
  secret: string | undefined;
  method: string;
  path: string;
  body: string;
  timestamp: string | null;
  signature: string | null;
  nowMs?: number;
}): Promise<VerifyResult> {
  const { secret, method, path, body, timestamp, signature } = opts;
  if (!secret) return { ok: false, reason: "server secret not configured" };
  if (!timestamp || !signature) return { ok: false, reason: "missing signature headers" };
  if (!/^\d+$/.test(timestamp)) return { ok: false, reason: "bad timestamp" };
  const now = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  if (Math.abs(now - Number(timestamp)) > MAX_SKEW_SECONDS) return { ok: false, reason: "stale timestamp" };
  const provided = signature.startsWith("v1=") ? signature.slice(3) : "";
  const expected = await hmacHex(secret, canonicalString(timestamp, method, path, body));
  return timingSafeEqual(provided, expected) ? { ok: true } : { ok: false, reason: "bad signature" };
}
