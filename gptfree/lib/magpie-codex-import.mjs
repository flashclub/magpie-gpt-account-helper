import { constants } from "node:fs";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function executable(file) {
  if (!file) return false;
  try {
    await access(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function findMagpie() {
  const candidates = [];
  if (process.env.MAGPIE_BIN) candidates.push(process.env.MAGPIE_BIN);
  for (const dir of String(process.env.PATH || "").split(delimiter)) {
    if (dir) candidates.push(join(dir, "magpie"));
  }
  candidates.push(
    join(homedir(), ".local", "bin", "magpie"),
    "/opt/homebrew/bin/magpie",
    "/usr/local/bin/magpie",
  );
  for (const candidate of new Set(candidates)) {
    if (await executable(candidate)) return candidate;
  }
  return "";
}

/** Import a freshly authenticated account into Magpie's native ChatGPT provider. */
export async function importIntoMagpieChatGPT({ email, tokens } = {}) {
  const accessToken = String(tokens?.access || "");
  const idToken = String(tokens?.id || "");
  if (!email || !accessToken || !idToken) {
    return { ok: false, skipped: true, error: "Magpie 的 ChatGPT 入口需要 access token 和身份令牌。" };
  }

  const binary = await findMagpie();
  if (!binary) {
    return { ok: false, error: "未找到 Magpie 命令行；请将 magpie 加入 PATH 或设置 MAGPIE_BIN。" };
  }

  let directory = "";
  try {
    directory = await mkdtemp(join(process.env.TMPDIR || "/tmp", "magpie-chatgpt-import-"));
    const file = join(directory, "account.json");
    const payload = {
      type: "codex",
      email: String(email).trim().toLowerCase(),
      tokens: {
        id_token: idToken,
        access_token: accessToken,
      },
    };
    await writeFile(file, JSON.stringify(payload), { encoding: "utf8", mode: 0o600, flag: "wx" });
    await execFileAsync(binary, ["accounts", "import", "codex", file, "--access-only", "--yes"], {
      timeout: 180_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: process.env,
    });
    return { ok: true };
  } catch (error) {
    const output = `${error?.stdout || ""}\n${error?.stderr || ""}`;
    if (/in magpie already with this sign-in/i.test(output)) return { ok: true, exists: true };
    const code = typeof error?.code === "number" ? ` (exit ${error.code})` : "";
    return { ok: false, error: `Magpie ChatGPT 账号导入失败${code}；账号仍保留在本机导入库中。` };
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
