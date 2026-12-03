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

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function sendHtml(res, html) {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'",
  });
  res.end(html);
}

function enrichAccount(acc, codexMap, nowMs = Date.now()) {
  const totp = acc.totpRaw
    ? generateTotp(acc.totpRaw, nowMs)
    : { valid: false, code: "", remaining: 0, period: 30, error: "" };
  const live = codexMap.get(acc.email.toLowerCase()) || null;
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
    status: live ? "connected" : acc.status || "pending",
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
        sendJson(res, 403, { error: "Forbidden host" });
        return;
      }

      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = urlObj.pathname;
      const method = (req.method || "GET").toUpperCase();

      if (method === "GET" && (pathname === "/" || pathname === "/index.html" || pathname === "/app.html")) {
        const html = fs.readFileSync(APP_HTML_PATH, "utf8");
        sendHtml(res, html);
        return;
      }

      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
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
        const accounts = store.load().map((acc) => enrichAccount(acc, codexMap, nowMs));
        sendJson(res, 200, {
          ok: true,
          nowMs,
          accounts,
          codex: codexRes,
          models: modelsRes,
          loginSession: bridge.getLoginStatus(),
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
        sendJson(res, 200, { ok: true, nowMs, codes });
        return;
      }

      if (method === "POST" && pathname === "/api/accounts/import") {
        const body = await readJsonBody(req);
        const parsed = parseAccountsText(body.text || "");
        const result =
          parsed.accounts.length > 0
            ? store.upsertMany(parsed.accounts)
            : { accounts: store.load(), added: 0, updated: 0 };
        sendJson(res, 200, {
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
          sendJson(res, 200, { ok: true });
          return;
        }
        const removed = store.remove(String(body.id || ""));
        sendJson(res, 200, { ok: true, removed });
        return;
      }

      if (method === "POST" && pathname === "/api/clipboard") {
        const body = await readJsonBody(req);
        const text = String(body.text ?? "");
        const resClip = await copyToClipboard(text);
        sendJson(res, resClip.ok ? 200 : 500, resClip);
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/login") {
        const body = await readJsonBody(req);
        const acc = store.load().find((a) => a.id === body.accountId) || null;
        if (acc) {
          store.updateStatus(acc.id, {
            status: "signing_in",
            lastSignInAt: new Date().toISOString(),
          });
          // Pre-copy email to clipboard so the user can paste right away
          await copyToClipboard(acc.email);
        }
        const started = bridge.startCodexLogin(acc);
        sendJson(res, started.ok ? 200 : 400, started);
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/login/cancel") {
        const session = bridge.cancelCodexLogin();
        sendJson(res, 200, { ok: true, session });
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/switch") {
        const body = await readJsonBody(req);
        const switched = await bridge.switchCodexAccount(String(body.email || ""));
        sendJson(res, switched.ok ? 200 : 400, switched);
        return;
      }

      if (method === "POST" && pathname === "/api/magpie/test-model") {
        const body = await readJsonBody(req);
        const tested = await bridge.testModel(
          String(body.model || ""),
          body.prompt ? String(body.prompt) : undefined
        );
        sendJson(res, tested.ok ? 200 : 502, tested);
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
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
