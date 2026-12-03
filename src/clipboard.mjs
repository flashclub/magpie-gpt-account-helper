import { spawn } from "node:child_process";

/**
 * Copy plain text to the OS clipboard so sandboxed Magpie plugin iframes
 * (where navigator.clipboard may be blocked) still support 1-click copy.
 */
export async function copyToClipboard(text) {
  const value = String(text ?? "");
  const candidates = [];

  if (process.platform === "darwin") {
    candidates.push(["pbcopy", []]);
  } else if (process.platform === "win32") {
    candidates.push(["clip", []]);
  } else {
    candidates.push(["wl-copy", []]);
    candidates.push(["xclip", ["-selection", "clipboard"]]);
    candidates.push(["xsel", ["--clipboard", "--input"]]);
  }

  let lastErr = null;
  for (const [cmd, args] of candidates) {
    try {
      await runPipe(cmd, args, value);
      return { ok: true, method: cmd };
    } catch (err) {
      lastErr = err;
    }
  }

  return {
    ok: false,
    error: lastErr ? String(lastErr.message || lastErr) : "No clipboard utility found",
  };
}

function runPipe(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with code ${code}: ${stderr.trim()}`));
    });
    child.stdin.end(input, "utf8");
  });
}
