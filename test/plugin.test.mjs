import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { GPTAccountHelper } from "../index.js";
import { MagpieBridge } from "../src/magpie-bridge.mjs";
import { parseAccountsText } from "../src/parser.mjs";
import { startHelperServer } from "../src/server.mjs";
import { AccountStore } from "../src/store.mjs";
import { generateTotp } from "../src/totp.mjs";

test("RFC 6238 TOTP SHA-1 test vector", () => {
  // Base32("12345678901234567890") = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  // At t = 59s, RFC 6238 8-digit value is 94287082 -> 6-digit value is 287082
  const r1 = generateTotp(secret, 59 * 1000);
  assert.equal(r1.valid, true);
  assert.equal(r1.code, "287082");
  assert.equal(r1.remaining, 1);

  // Supports otpauth:// URI with spaces/lowercase
  const r2 = generateTotp(
    "otpauth://totp/OpenAI:test@example.com?secret=gezdgnbvgy3tqojqgezdgnbvgy3tqojq&issuer=OpenAI",
    59 * 1000
  );
  assert.equal(r2.valid, true);
  assert.equal(r2.code, "287082");
});

test("parseAccountsText handles mixed --- and ---- delimiters, deduplication and errors", () => {
  const input = [
    "# comment line",
    "alice@example.com---Pass123----JBSWY3DPEHPK3PXP",
    "bob@example.com----SecretPass----otpauth://totp/OpenAI?secret=JBSWY3DPEHPK3PXP----extra-note",
    "ALICE@example.com---DuplicatePass---JBSWY3DPEHPK3PXP",
    "no-pass-line",
    "not-an-email---Pass---JBSWY3DPEHPK3PXP",
  ].join("\n");

  const { accounts, errors } = parseAccountsText(input);
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].email, "alice@example.com");
  assert.equal(accounts[0].password, "Pass123");
  assert.equal(accounts[0].totpSecret, "JBSWY3DPEHPK3PXP");
  assert.equal(accounts[0].totpValid, true);

  assert.equal(accounts[1].email, "bob@example.com");
  assert.equal(accounts[1].password, "SecretPass");
  assert.equal(accounts[1].totpValid, true);
  assert.equal(accounts[1].extra, "extra-note");

  assert.equal(errors.length, 2);
});

test("HTTP helper server end-to-end import, totp, models, test-model and host check", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "magpie-gpt-test-"));
  const storePath = path.join(tmpDir, "accounts.json");

  // Spin up a mock Magpie gateway
  const mockGateway = http.createServer((req, res) => {
    if (req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: [
            { id: "codex/gpt-5", owned_by: "codex" },
            { id: "codex/gpt-5-mini", owned_by: "codex" },
            { id: "claude/claude-sonnet-4", owned_by: "anthropic" },
          ],
        })
      );
      return;
    }
    if (req.url === "/v1/chat/completions" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          model: "codex/gpt-5",
          choices: [{ message: { content: "OK · codex/gpt-5" } }],
        })
      );
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => mockGateway.listen(0, "127.0.0.1", r));
  const gwPort = mockGateway.address().port;

  const store = new AccountStore(storePath);
  const bridge = new MagpieBridge({
    gatewayUrl: `http://127.0.0.1:${gwPort}`,
    magpieBin: "/nonexistent/magpie",
  });

  const { server, port } = await startHelperServer(0, { store, bridge });
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Serve HTML app
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /GPT 账号导入助手/);

    // 2. Import accounts
    const impRes = await fetch(`${base}/api/accounts/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "demo@example.com---MyPass----JBSWY3DPEHPK3PXP",
      }),
    });
    assert.equal(impRes.status, 200);
    const impJson = await impRes.json();
    assert.equal(impJson.added, 1);
    assert.equal(impJson.errors.length, 0);

    // 3. Read state (accounts + TOTP + filtered GPT models)
    const stateRes = await fetch(`${base}/api/state`);
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.accounts.length, 1);
    assert.equal(stateJson.accounts[0].totpValid, true);
    assert.match(stateJson.accounts[0].totpCode, /^\d{6}$/);
    assert.equal(stateJson.models.ok, true);
    assert.equal(stateJson.models.codexModels.length, 2);
    assert.equal(stateJson.models.codexModels[0].id, "codex/gpt-5");

    // 4. Test model via mock gateway
    const testRes = await fetch(`${base}/api/magpie/test-model`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "codex/gpt-5" }),
    });
    assert.equal(testRes.status, 200);
    const testJson = await testRes.json();
    assert.equal(testJson.ok, true);
    assert.equal(testJson.reply, "OK · codex/gpt-5");

    // 5. Delete account
    const delRes = await fetch(`${base}/api/accounts/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: stateJson.accounts[0].id }),
    });
    assert.equal(delRes.status, 200);
    assert.equal(store.load().length, 0);
  } finally {
    server.close();
    mockGateway.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Magpie plugin entrypoint loads cleanly on ephemeral port option", async () => {
  // Bind an ephemeral free port via Node first, then release and pass via options.port
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const freePort = probe.address().port;
  await new Promise((r) => probe.close(r));

  try {
    const hooks = await GPTAccountHelper({}, { port: freePort });
    assert.deepEqual(hooks, {});

    const health = await fetch(`http://127.0.0.1:${freePort}/api/health`);
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.equal(body.ok, true);
  } finally {
    await GPTAccountHelper.stop();
  }
});
