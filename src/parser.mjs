import crypto from "node:crypto";
import { generateTotp, normalizeTotpSecret } from "./totp.mjs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Split a single account line formatted like:
 *   email---password---2FA
 *   email----password----2FA
 *   email---password----2FA---note
 * Also supports `|`, `\t`, or `::` if no multi-dash delimiter is found.
 */
export function splitAccountLine(line) {
  const trimmed = String(line ?? "").trim();
  if (!trimmed) return [];

  // Prefer 3+ consecutive dashes (supports ---, ----, and mixed ---/----) so a
  // password containing `--` is not split accidentally. Fall back to `--` only
  // when no `---` delimiter exists.
  if (/-{3,}/.test(trimmed)) {
    return trimmed
      .split(/\s*-{3,}\s*/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  if (/-{2,}/.test(trimmed)) {
    return trimmed
      .split(/\s*-{2,}\s*/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }

  // Fallback delimiters for common account export formats
  for (const sep of [/\s*\|\s*/, /\t+/, /\s*::\s*/]) {
    if (sep.test(trimmed)) {
      return trimmed
        .split(sep)
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
    }
  }

  return [trimmed];
}

export function accountIdForEmail(email) {
  return crypto
    .createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex")
    .slice(0, 12);
}

/**
 * Parse a single line into a structured account object.
 */
export function parseAccountLine(line, lineNumber = 1) {
  const raw = String(line ?? "").trim();
  if (!raw || raw.startsWith("#")) {
    return { ok: false, skipped: true, lineNumber };
  }

  const parts = splitAccountLine(raw);
  if (parts.length < 2) {
    return {
      ok: false,
      skipped: false,
      lineNumber,
      raw,
      error: "格式无法识别，请使用 邮箱---密码---2FA（支持 --- 或 ---- 分隔）",
    };
  }

  const [email, password, totpRaw = "", ...rest] = parts;
  if (!EMAIL_RE.test(email)) {
    return {
      ok: false,
      skipped: false,
      lineNumber,
      raw,
      error: `邮箱格式不正确: "${email}"`,
    };
  }

  let totpSecret = "";
  let totpValid = false;
  let totpError = "";

  if (totpRaw) {
    const normalized = normalizeTotpSecret(totpRaw);
    totpSecret = normalized.secret;
    const probe = generateTotp(totpRaw);
    totpValid = probe.valid;
    if (!probe.valid) {
      totpError = probe.error || "无效的 2FA Base32 密钥";
    }
  }

  return {
    ok: true,
    lineNumber,
    account: {
      id: accountIdForEmail(email),
      email: email.trim(),
      password,
      totpRaw: totpRaw.trim(),
      totpSecret,
      totpValid,
      totpError,
      extra: rest.join(" | "),
      status: "pending",
      addedAt: new Date().toISOString(),
      lastSignInAt: null,
    },
  };
}

/**
 * Parse multi-line text containing one or more account strings.
 */
export function parseAccountsText(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const parsed = [];
  const errors = [];
  const seen = new Set();

  for (let i = 0; i < lines.length; i++) {
    const res = parseAccountLine(lines[i], i + 1);
    if (res.skipped) continue;
    if (!res.ok) {
      errors.push({ lineNumber: res.lineNumber, raw: res.raw, error: res.error });
      continue;
    }
    const key = res.account.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parsed.push(res.account);
  }

  return { accounts: parsed, errors };
}
