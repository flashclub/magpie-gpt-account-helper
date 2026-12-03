import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function defaultStorePath() {
  if (process.env.MAGPIE_GPT_HELPER_STORE) {
    return path.resolve(process.env.MAGPIE_GPT_HELPER_STORE);
  }
  const base =
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(base, "magpie-gpt-account-helper", "accounts.json");
}

export class AccountStore {
  constructor(filePath = defaultStorePath()) {
    this.filePath = filePath;
  }

  load() {
    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const data = JSON.parse(raw);
      if (Array.isArray(data?.accounts)) {
        return data.accounts;
      }
      return [];
    } catch (err) {
      if (err && err.code === "ENOENT") return [];
      throw err;
    }
  }

  save(accounts) {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    const payload = JSON.stringify(
      { version: 1, updatedAt: new Date().toISOString(), accounts },
      null,
      2
    );
    fs.writeFileSync(tmp, payload, { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  upsertMany(incoming) {
    const existing = this.load();
    const byId = new Map(existing.map((a) => [a.id, a]));
    let added = 0;
    let updated = 0;

    for (const acc of incoming) {
      const prev = byId.get(acc.id);
      if (prev) {
        byId.set(acc.id, {
          ...prev,
          email: acc.email,
          password: acc.password,
          totpRaw: acc.totpRaw,
          totpSecret: acc.totpSecret,
          totpValid: acc.totpValid,
          totpError: acc.totpError,
          extra: acc.extra || prev.extra || "",
        });
        updated++;
      } else {
        byId.set(acc.id, acc);
        added++;
      }
    }

    const list = Array.from(byId.values());
    this.save(list);
    return { accounts: list, added, updated };
  }

  updateStatus(id, patch) {
    const existing = this.load();
    let target = null;
    const next = existing.map((a) => {
      if (a.id !== id) return a;
      target = { ...a, ...patch };
      return target;
    });
    if (target) this.save(next);
    return target;
  }

  remove(id) {
    const existing = this.load();
    const next = existing.filter((a) => a.id !== id);
    if (next.length !== existing.length) {
      this.save(next);
      return true;
    }
    return false;
  }

  clear() {
    this.save([]);
  }
}
