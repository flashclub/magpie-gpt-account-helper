import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_LOOKUP = new Map(
  Array.from(BASE32_ALPHABET).map((ch, idx) => [ch, idx])
);

/**
 * Extract raw Base32 secret from either a plain secret or an otpauth:// URI.
 */
export function normalizeTotpSecret(raw) {
  if (typeof raw !== "string") return { secret: "", period: 30, digits: 6, algorithm: "sha1" };
  const trimmed = raw.trim();
  if (!trimmed) return { secret: "", period: 30, digits: 6, algorithm: "sha1" };

  if (trimmed.toLowerCase().startsWith("otpauth://")) {
    try {
      const u = new URL(trimmed);
      const secret = (u.searchParams.get("secret") || "").replace(/[\s-]+/g, "").toUpperCase();
      const period = Math.max(1, Number(u.searchParams.get("period") || 30) || 30);
      const digits = Math.min(8, Math.max(6, Number(u.searchParams.get("digits") || 6) || 6));
      const algRaw = (u.searchParams.get("algorithm") || "sha1").toLowerCase();
      const algorithm = ["sha1", "sha256", "sha512"].includes(algRaw) ? algRaw : "sha1";
      return { secret, period, digits, algorithm };
    } catch {
      return { secret: "", period: 30, digits: 6, algorithm: "sha1" };
    }
  }

  // Strip spaces, dashes and trailing padding '='
  const cleaned = trimmed.replace(/[\s-]+/g, "").replace(/=+$/g, "").toUpperCase();
  return { secret: cleaned, period: 30, digits: 6, algorithm: "sha1" };
}

export function decodeBase32(secret) {
  const cleaned = secret.replace(/=+$/g, "").toUpperCase();
  if (!cleaned) throw new Error("Empty Base32 secret");

  let bits = 0;
  let value = 0;
  const bytes = [];

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const idx = BASE32_LOOKUP.get(ch);
    if (idx === undefined) {
      throw new Error(`Invalid Base32 character: "${ch}"`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (bytes.length === 0) throw new Error("Base32 secret decoded to 0 bytes");
  return Buffer.from(bytes);
}

/**
 * Generate an RFC 6238 TOTP code.
 */
export function generateTotp(rawSecret, nowMs = Date.now()) {
  const { secret, period, digits, algorithm } = normalizeTotpSecret(rawSecret);
  if (!secret) {
    return { valid: false, code: "", remaining: 0, period, error: "No 2FA secret" };
  }

  try {
    const key = decodeBase32(secret);
    const epochSec = Math.floor(nowMs / 1000);
    const counter = Math.floor(epochSec / period);
    const remaining = period - (epochSec % period);

    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));

    const hmac = crypto.createHmac(algorithm, key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binCode =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);

    const mod = 10 ** digits;
    const code = String(binCode % mod).padStart(digits, "0");

    return { valid: true, code, remaining, period, digits, algorithm };
  } catch (err) {
    return {
      valid: false,
      code: "",
      remaining: 0,
      period,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
