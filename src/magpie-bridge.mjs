import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_GATEWAY_URL = "http://127.0.0.1:3425";

function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Locate the local magpie CLI binary.
 */
export function findMagpieBinary(preferred = "") {
  const home = os.homedir();
  const candidates = [];
  if (preferred) candidates.push(preferred);
  if (process.env.MAGPIE_BIN) candidates.push(process.env.MAGPIE_BIN);

  const pathDirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const binName = process.platform === "win32" ? "magpie.exe" : "magpie";
  for (const dir of pathDirs) {
    candidates.push(path.join(dir, binName));
  }

  // Common install locations on macOS / Linux
  candidates.push(
    path.join(home, ".local", "bin", binName),
    "/opt/homebrew/bin/magpie",
    "/usr/local/bin/magpie",
    "/Applications/Magpie.app/Contents/MacOS/magpie",
    "/Applications/Magpie.app/Contents/Resources/bin/magpie",
    path.join(home, "Documents", "code", "magpie", binName)
  );

  for (const cand of candidates) {
    if (cand && isExecutable(cand)) return cand;
  }
  return null;
}

function execCollect(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Command timed out after ${timeoutMs}ms: ${cmd} ${args.join(" ")}`));
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

export class MagpieBridge {
  constructor(opts = {}) {
    this.preferredBin = opts.magpieBin || "";
    this.gatewayUrl = (opts.gatewayUrl || process.env.MAGPIE_GATEWAY_URL || DEFAULT_GATEWAY_URL).replace(/\/+$/, "");
    this.activeLogin = null;
  }

  getBinary() {
    return findMagpieBinary(this.preferredBin);
  }

  /**
   * Read connected Codex / ChatGPT accounts from `magpie accounts codex --json`.
   */
  async listCodexAccounts() {
    const bin = this.getBinary();
    if (!bin) {
      return {
        ok: false,
        binary: null,
        accounts: [],
        error: "未找到 magpie CLI 可执行文件，请在插件 Options 中设置 magpieBin 或安装 CLI",
      };
    }

    try {
      const { code, stdout, stderr } = await execCollect(bin, ["accounts", "codex", "--json"]);
      if (code !== 0) {
        return {
          ok: false,
          binary: bin,
          accounts: [],
          error: (stderr || stdout || `exit ${code}`).trim(),
        };
      }

      const raw = stdout.trim();
      const rows = raw ? JSON.parse(raw) : [];
      const accounts = (Array.isArray(rows) ? rows : []).map((r) => ({
        agent: r.agent ?? r.Agent ?? "codex",
        user: r.user ?? r.User ?? "",
        alias: r.alias ?? r.Alias ?? "",
        plan: r.plan ?? r.Plan ?? "",
        active: Boolean(r.active ?? r.Active),
        on: Boolean(r.on ?? r.On),
        error: r.error ?? r.Error ?? "",
        balance: r.balance ?? r.Balance ?? "",
        windows: r.windows ?? r.Windows ?? [],
      }));

      return { ok: true, binary: bin, accounts };
    } catch (err) {
      return {
        ok: false,
        binary: bin,
        accounts: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Launch Magpie's official browser OAuth flow: `magpie accounts add codex`.
   * Never attempts to bypass Cloudflare/CAPTCHA; the user completes sign-in in their browser.
   */
  startCodexLogin(account) {
    const bin = this.getBinary();
    if (!bin) {
      return {
        ok: false,
        error: "未找到 magpie CLI 可执行文件，请先安装 magpie CLI 或配置 magpieBin",
      };
    }

    if (this.activeLogin && this.activeLogin.running) {
      try {
        this.activeLogin.child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }

    const child = spawn(bin, ["accounts", "add", "codex"], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    const session = {
      id: `${Date.now()}`,
      accountId: account?.id || "",
      email: account?.email || "",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      running: true,
      exitCode: null,
      logs: [],
      authUrl: "",
      child,
    };

    const appendLog = (text) => {
      const lines = String(text)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        session.logs.push(line);
        if (session.logs.length > 80) session.logs.shift();
        const urlMatch = line.match(/https?:\/\/[^\s"'<>]+/i);
        if (urlMatch && !session.authUrl) {
          session.authUrl = urlMatch[0];
        }
      }
    };

    child.stdout.on("data", appendLog);
    child.stderr.on("data", appendLog);
    child.on("error", (err) => {
      appendLog(`Error: ${err.message}`);
      session.running = false;
      session.finishedAt = new Date().toISOString();
      session.exitCode = -1;
    });
    child.on("close", (code) => {
      session.running = false;
      session.finishedAt = new Date().toISOString();
      session.exitCode = code;
    });

    this.activeLogin = session;
    return { ok: true, session: this.getLoginStatus() };
  }

  cancelCodexLogin() {
    if (this.activeLogin && this.activeLogin.running) {
      try {
        this.activeLogin.child.kill("SIGTERM");
      } catch {
        // ignore
      }
      this.activeLogin.running = false;
      this.activeLogin.finishedAt = new Date().toISOString();
      this.activeLogin.logs.push("已取消本次登录流程");
    }
    return this.getLoginStatus();
  }

  getLoginStatus() {
    if (!this.activeLogin) return null;
    const { child: _child, ...pub } = this.activeLogin;
    return pub;
  }

  /**
   * Switch active Codex account in Magpie.
   */
  async switchCodexAccount(email) {
    const bin = this.getBinary();
    if (!bin) return { ok: false, error: "未找到 magpie CLI" };
    const { code, stdout, stderr } = await execCollect(bin, [
      "accounts",
      "switch",
      "codex",
      email,
    ]);
    if (code !== 0) {
      return { ok: false, error: (stderr || stdout || `exit ${code}`).trim() };
    }
    return { ok: true, output: stdout.trim() };
  }

  /**
   * Fetch available models from Magpie's local gateway `/v1/models`
   * and categorize GPT / Codex models.
   */
  async listGatewayModels() {
    const url = `${this.gatewayUrl}/v1/models`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        return {
          ok: false,
          gatewayUrl: this.gatewayUrl,
          models: [],
          codexModels: [],
          error: `Magpie 网关返回 HTTP ${res.status}`,
        };
      }
      const body = await res.json();
      const all = Array.isArray(body?.data) ? body.data : [];
      const normalized = all
        .map((m) => ({
          id: String(m.id || ""),
          ownedBy: String(m.owned_by || ""),
          created: m.created || 0,
        }))
        .filter((m) => m.id);

      const codexModels = normalized.filter((m) => {
        const lower = m.id.toLowerCase();
        return (
          lower.startsWith("codex/") ||
          lower.startsWith("gpt-") ||
          lower.includes("/gpt-") ||
          lower.startsWith("o1") ||
          lower.startsWith("o3") ||
          lower.startsWith("o4") ||
          m.ownedBy.toLowerCase().includes("codex") ||
          m.ownedBy.toLowerCase().includes("openai")
        );
      });

      return {
        ok: true,
        gatewayUrl: this.gatewayUrl,
        totalCount: normalized.length,
        codexModels,
        models: normalized,
      };
    } catch (err) {
      return {
        ok: false,
        gatewayUrl: this.gatewayUrl,
        totalCount: 0,
        models: [],
        codexModels: [],
        error: `无法连接 Magpie 网关 (${this.gatewayUrl}): ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  /**
   * Send a quick test prompt through Magpie's gateway to verify a GPT model works.
   */
  async testModel(modelId, prompt = "Reply with OK and your model name in one short line.") {
    if (!modelId) return { ok: false, error: "请选择要测试的模型" };
    const started = Date.now();
    const url = `${this.gatewayUrl}/v1/chat/completions`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: "user", content: prompt }],
          max_tokens: 64,
          stream: false,
        }),
        signal: AbortSignal.timeout(30000),
      });
      const elapsedMs = Date.now() - started;
      const text = await res.text();
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // non-JSON reply
      }
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          elapsedMs,
          error: parsed?.error?.message || parsed?.message || text.slice(0, 300) || `HTTP ${res.status}`,
        };
      }
      const reply =
        parsed?.choices?.[0]?.message?.content ||
        parsed?.output_text ||
        JSON.stringify(parsed).slice(0, 300);
      return {
        ok: true,
        status: res.status,
        elapsedMs,
        model: parsed?.model || modelId,
        reply: String(reply).trim(),
        usage: parsed?.usage || null,
      };
    } catch (err) {
      return {
        ok: false,
        elapsedMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
