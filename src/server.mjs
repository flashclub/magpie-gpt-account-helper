import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { copyToClipboard } from "./clipboard.mjs";
import { MagpieBridge } from "./magpie-bridge.mjs";
import { parseAccountsText } from "./parser.mjs";
import { AccountStore } from "./store.mjs";
import { generateTotp } from "./totp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_HTML_PATH = path.resolve(__dirname, "..", "page", "app.html");

const MAX_BODY_BYTES = 256 * 1024;

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function isLoopbackHost(hostHeader) {
  if (!hostHeader) return true;
  const host = hostHeader.toLowerCase().replace(/:\d+$/, "");
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

function isAllowedOrigin(originHeader) {
  // Desktop WKWebView and web sandboxed iframes (sandbox="allow-scripts" without
  // allow-same-origin) send Origin: "null". Allow null, absent, or loopback origins.
  if (!originHeader || originHeader === "null") return true;
  try {
    const u = new URL(originHeader);
    const h = u.hostname.toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
  };
}

function sendJson(req, res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...corsHeaders(req),
  });
  res.end(body);
}

function sendHtml(req, res, html) {
  // Note: Inside Magpie's sandbox="allow-scripts" iframe, WKWebView treats the frame as
  // an opaque origin where `connect-src 'self'` blocks fetches to 127.0.0.1. Listing
  // loopback origins explicitly alongside 'self' fixes both desktop WKWebView and magpie web.
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self' http://127.0.0.1:* http://localhost:*; script-src 'self' 'unsafe-inline' http://127.0.0.1:* http://localhost:*; style-src 'self' 'unsafe-inline' http://127.0.0.1:* http://localhost:*; img-src 'self' data: http://127.0.0.1:* http://localhost:*; connect-src 'self' http://127.0.0.1:* http://localhost:*",
    ...corsHeaders(req),
  });
  res.end(html);
}

function enrichAccount(acc, codexMap, loginSession, nowMs = Date.now()) {
  const totp = acc.totpRaw
    ? generateTotp(acc.totpRaw, nowMs)
    : { valid: false, code: "", remaining: 0, period: 30, error: "" };
  const live = codexMap.get(acc.email.toLowerCase()) || null;
  const isSigningIn = Boolean(
    loginSession && loginSession.running && loginSession.accountId === acc.id
  );
  return {
    id: acc.id,
    email: acc.email,
    password: acc.password,
    hasTotp: Boolean(acc.totpRaw),
    totpValid: totp.valid,
    totpCode: totp.code,
    totpRemaining: totp.remaining,
    totpPeriod: totp.period,
    totpError: totp.error || acc.totpError || "",
    extra: acc.extra || "",
    addedAt: acc.addedAt,
    lastSignInAt: acc.lastSignInAt,
    connected: Boolean(live),
    magpieAccount: live,
    status: live ? "connected" : isSigningIn ? "signing_in" : "pending",
  };
}

export function createHelperServer(options = {}) {
  const store = options.store || new AccountStore(options.storePath);
  const bridge =
    options.bridge ||
    new MagpieBridge({
      magpieBin: options.magpieBin || "",
      gatewayUrl: options.gatewayUrl || "",
    });

  const server = http.createServer(async (req, res) => {
    try {
      if (!isLoopbackHost(req.headers.host)) {
        sendJson(req, res, 403, { error: "Forbidden host" });
        return;
      }

      if (!isAllowedOrigin(req.headers.origin)) {
        sendJson(req, res, 403, { error: "Forbidden origin" });
        return;
      }

      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = urlObj.pathname;
      const method = (req.method || "GET").toUpperCase();

      if (method === "OPTIONS") {
        res.writeHead(204, {
          "Cache-Control": "no-store",
          ...corsHeaders(req),
        });
        res.end();
        return;
      }

      if (method === "GET" && (pathname === "/" || pathname === "/index.html" || pathname === "/app.html")) {
        const html = fs.readFileSync(APP_HTML_PATH, "utf8");
        sendHtml(req, res, html);
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        sendJson(req, res, 200, {
          ok: true,
          magpieBin: bridge.getBinary(),
          gatewayUrl: bridge.gatewayUrl,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/state") {
        const [codexRes, modelsRes] = await Promise.all([
          bridge.listCodexAccounts(),
          bridge.listGatewayModels(),
        ]);
        const codexMap = new Map(
          (codexRes.accounts || []).map((a) => [String(a.user || "").toLowerCase(), a])
        );
        const nowMs = Date.now();
        const loginSession = bridge.getLoginStatus();
        const accounts = store.load().map((acc) => enrichAccount(acc, codexMap, loginSession, nowMs));
        sendJson(req, res, 200, {
          ok: true,
          nowMs,
          accounts,
          codex: codexRes,
          models: modelsRes,
          loginSession,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/totp") {
        const nowMs = Date.now();
        const codes = {};
        for (const acc of store.load()) {
          if (acc.totpRaw) {
            codes[acc.id] = generateTotp(acc.totpRaw, nowMs);
          }
        }
        sendJson(req, res, 200, { ok: true, nowMs, codes });
        return;
      }

      if (method === "POST" && pathname === "/api/accounts/import") {
        const body = await readJsonBody(req);
        const parsed = parseAccountsText(body.text || "");
        const result =
          parsed.accounts.length > 0
            ? store.upsertMany(parsed.accounts)
            : { accounts: store.load(), added: 0, updated: 0 };
        sendJson(req, res, 200, {
          ok: true,
          added: result.added,
          updated: result.updated,
          errors: parsed.errors,
          total: result.accounts.length,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/accounts/delete") {
        const body = await readJsonBody(req);
        if (body.all) {
          store.clear();
          sendJson(req, res, 200, { ok: true });
          return;
        }
        const removed = store.remove(String(body.id || ""));
        sendJson(req, res, 200, { ok: true, removed });
        return;
      }

      if (method === "POST" && pathname === "/api/clipboard") {
        const body = await readJsonBody(req);
        const text = String(body.text ?? "");
        const resClip = await copyToClipboard(text);
        sendJson(req, res, resClip.ok ? 200 : 500, resClip);
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/login") {
        const body = await readJsonBody(req);
        const acc = store.load().find((a) => a.id === body.accountId) || null;
        if (acc) {
          store.updateStatus(acc.id, {
            lastSignInAt: new Date().toISOString(),
          });
          // Pre-copy email to clipboard so the user can paste right away
          await copyToClipboard(acc.email);
        }
        const started = bridge.startCodexLogin(acc);
        sendJson(req, res, started.ok ? 200 : 400, started);
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/login/cancel") {
        const session = bridge.cancelCodexLogin();
        sendJson(req, res, 200, { ok: true, session });
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/switch") {
        const body = await readJsonBody(req);
        const switched = await bridge.switchCodexAccount(String(body.email || ""));
        sendJson(req, res, switched.ok ? 200 : 400, switched);
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/test-model") {
        const body = await readJsonBody(req);
        const tested = await bridge.testModel(
          String(body.model || ""),
          body.prompt ? String(body.prompt) : undefined
        );
        sendJson(req, res, tested.ok ? 200 : 502, tested);
        return;
      }

      sendJson(req, res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(req, res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  return server;
}

export function startHelperServer(port, options = {}) {
  return new Promise((resolve, reject) => {
    const server = createHelperServer(options);
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === "object" && addr ? addr.port : port });
    });
  });
}
