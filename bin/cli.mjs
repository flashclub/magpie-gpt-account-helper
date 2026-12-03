#!/usr/bin/env node
import fs from "node:fs";
import readline from "node:readline";
import { copyToClipboard } from "../src/clipboard.mjs";
import { MagpieBridge } from "../src/magpie-bridge.mjs";
import { parseAccountsText } from "../src/parser.mjs";
import { startHelperServer } from "../src/server.mjs";
import { AccountStore } from "../src/store.mjs";
import { generateTotp } from "../src/totp.mjs";

function printHelp() {
  console.log(`magpie-gpt-import — 解析 邮箱---密码---2FA 并配合 Magpie 接入 GPT/Codex 模型

用法:
  magpie-gpt-import "<email>---<password>---<2FA>"   解析并进入交互式登录助手
  magpie-gpt-import -f accounts.txt                  从文件批量解析账号
  magpie-gpt-import --list                           查看本地账号及实时 2FA 码
  magpie-gpt-import --models                         查看 Magpie 网关当前可用 GPT 模型
  magpie-gpt-import --web [port]                     启动独立本地 Web 面板（默认 3489）
  magpie-gpt-import --help                           显示帮助
`);
}

function ask(rl, prompt) {
  return new Promise((resolve) => rl.question(prompt, resolve));
}

async function interactiveLogin(account, bridge) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`\n=== 准备登录账号: ${account.email} ===`);
    const clip1 = await copyToClipboard(account.email);
    console.log(`1) 邮箱: ${account.email}${clip1.ok ? " (已自动复制到剪贴板)" : ""}`);

    const start = bridge.startCodexLogin(account);
    if (!start.ok) {
      console.error(`无法启动 magpie 登录: ${start.error}`);
      return;
    }
    console.log("已拉起 `magpie accounts add codex`，请在浏览器中完成官方登录与人机验证。");

    await ask(rl, "\n按回车复制【密码】到剪贴板...");
    const clip2 = await copyToClipboard(account.password);
    console.log(`2) 密码已${clip2.ok ? "复制到剪贴板" : "准备就绪"}`);

    if (account.totpRaw) {
      for (;;) {
        const t = generateTotp(account.totpRaw);
        if (!t.valid) {
          console.log(`2FA 密钥无效: ${t.error}`);
          break;
        }
        const clip3 = await copyToClipboard(t.code);
        console.log(
          `3) 实时 2FA 验证码: ${t.code} (剩余 ${t.remaining}s)${clip3.ok ? " [已复制到剪贴板]" : ""}`
        );
        const ans = (await ask(rl, "按回车刷新 2FA 码，输入 done 结束当前账号: ")).trim().toLowerCase();
        if (ans === "done" || ans === "q" || ans === "quit" || !bridge.getLoginStatus()?.running) {
          break;
        }
      }
    } else {
      await ask(rl, "完成浏览器登录后按回车继续...");
    }

    const models = await bridge.listGatewayModels();
    if (models.ok && models.codexModels.length) {
      console.log(`\n✓ Magpie 网关当前可用 GPT/Codex 模型 (${models.codexModels.length} 个):`);
      for (const m of models.codexModels) {
        console.log(`  - ${m.id}`);
      }
    }
  } finally {
    rl.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    return;
  }

  const store = new AccountStore();
  const bridge = new MagpieBridge();

  if (args.includes("--web")) {
    const idx = args.indexOf("--web");
    const port = Number(args[idx + 1]) || 3489;
    const { port: bound } = await startHelperServer(port);
    console.log(`GPT 账号导入助手 Web 面板已启动: http://127.0.0.1:${bound}/`);
    return;
  }

  if (args.includes("--models")) {
    const res = await bridge.listGatewayModels();
    if (!res.ok) {
      console.error(res.error);
      process.exitCode = 1;
      return;
    }
    console.log(`网关: ${res.gatewayUrl}/v1 (GPT/Codex 模型 ${res.codexModels.length} / 总计 ${res.totalCount})`);
    for (const m of res.codexModels) console.log(`  - ${m.id}`);
    return;
  }

  if (args.includes("--list")) {
    const accounts = store.load();
    if (!accounts.length) {
      console.log("本地尚未保存任何账号。");
      return;
    }
    for (const acc of accounts) {
      const t = acc.totpRaw ? generateTotp(acc.totpRaw) : null;
      const totpText = t?.valid ? `${t.code} (${t.remaining}s)` : "无";
      console.log(`${acc.email}  |  2FA: ${totpText}`);
    }
    return;
  }

  let inputText = "";
  const fIdx = args.indexOf("-f");
  if (fIdx !== -1 && args[fIdx + 1]) {
    inputText = fs.readFileSync(args[fIdx + 1], "utf8");
  } else if (args.length > 0) {
    inputText = args.join("\n");
  } else if (!process.stdin.isTTY) {
    inputText = fs.readFileSync(0, "utf8");
  } else {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    inputText = await ask(rl, "请直接粘贴 邮箱---密码---2FA（避免 shell 展开 $ 和 !），然后回车: ");
    rl.close();
  }

  const { accounts, errors } = parseAccountsText(inputText);
  for (const e of errors) {
    console.error(`第 ${e.lineNumber} 行解析失败: ${e.error}`);
  }
  if (!accounts.length) {
    process.exitCode = 1;
    return;
  }

  const saved = store.upsertMany(accounts);
  console.log(`解析成功：新增 ${saved.added} 条，更新 ${saved.updated} 条。`);

  for (const acc of accounts) {
    await interactiveLogin(acc, bridge);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
