![GPT Account Helper for Magpie](./assets/hero-banner.jpg)

# GPT Account Helper for Magpie

[![Version](https://img.shields.io/badge/version-0.1.0--alpha.1-2563eb?style=flat-square)](https://github.com/flashclub/magpie-gpt-account-helper/releases)
[![Magpie Plugin](https://img.shields.io/badge/Magpie-Native%20Page%20Plugin-16a34a?style=flat-square)](https://github.com/yetone/magpie)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-0ea5e9?style=flat-square)](./package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

> Turn raw `email---password---2FA` ChatGPT account strings into a live, pooled GPT/Codex model gateway inside **Magpie** — with built-in RFC 6238 TOTP generation, 1-click official Codex OAuth onboarding, and instant gateway model testing.

---

## Why GPT Account Helper?

Managing multiple ChatGPT/Codex accounts across coding agents usually means manually splitting credential strings, juggling mobile authenticator apps for 2FA codes, and checking which GPT models are actually live in your gateway.

**GPT Account Helper** brings the entire workflow natively into Magpie's sidebar with **zero external npm dependencies**:

| Capability | What It Does |
| --- | --- |
| **Smart Batch Parser** | Paste one or dozens of `email---password---2FA` lines (`---`, `----`, `\|`, Tab, or `otpauth://` URIs) with automatic deduplication and validation. |
| **Live RFC 6238 TOTP** | Pure Node/Bun `node:crypto` 6-digit TOTP generator with real-time countdown bars and OS-level 1-click clipboard copy (`pbcopy` / `wl-copy` / `xclip` / `clip`). |
| **Official Magpie OAuth Bridge** | Launches `magpie accounts add codex` with a guided 3-step copy bar (`Email` → `Password` → `Live 2FA`), keeping human sign-in & verification 100% official. |
| **Live Pool Sync & Model Tester** | Automatically matches connected accounts via `magpie accounts codex --json`, discovers all `codex/*` & GPT models on `/v1/models`, and verifies them with 1-click test prompts. |
| **Dual Mode (Plugin + CLI)** | Runs natively as a Magpie desktop/web window page plugin, or standalone from your terminal (`--web` / interactive CLI). |

---

## Interface Preview

![GPT Account Helper Desktop UI inside Magpie](./assets/ui-showcase.jpg)

---

## How It Works

![GPT Account Helper Workflow Architecture](./assets/workflow-architecture.jpg)

1. **Parse Accounts** — Paste single or multi-line account strings; credentials are saved strictly on your local machine (`~/.config/magpie-gpt-account-helper/accounts.json`, mode `0600`).
2. **Generate Live 2FA** — Computes real-time 6-digit TOTP codes locally with zero third-party packages and visual expiry countdowns.
3. **Sign In via Official OAuth** — Click **Sign In** on any pending account to launch Magpie's native `magpie accounts add codex` flow. Paste credentials in 3 clicks while completing official browser verification yourself.
4. **Inspect & Test GPT Models** — Once signed in, Magpie manages token refresh and account pooling automatically. Select any discovered `codex/*` / GPT model in the panel to run a live latency & response check or copy client environment variables.

---

## Installation

### Option 1: Install from Magpie Plugin Store (Recommended)

1. Open **Magpie** → **Plugins → Discover**.
2. Search for **`magpie-gpt-account-helper`** or **`GPT Account Helper`**.
3. Click **Install** and enable the plugin — **GPT Accounts** will appear in your sidebar under **Plugins**, plus a quick action in every **Providers** row menu.

### Option 2: Install via Magpie CLI

```bash
magpie plugin add github:flashclub/magpie-gpt-account-helper
```

### Option 3: Standalone CLI / Local Web Panel

```bash
# Parse an account and start guided interactive sign-in
node bin/cli.mjs "alice@example.com---MyPass123---JBSWY3DPEHPK3PXP"

# Batch import from a file
node bin/cli.mjs -f accounts.txt

# List saved accounts with live 6-digit TOTP codes
node bin/cli.mjs --list

# Inspect available GPT / Codex models on your Magpie gateway
node bin/cli.mjs --models

# Launch standalone local web dashboard (default port 3489)
node bin/cli.mjs --web 3489
```

---

## Supported Input Formats

| Format | Example |
| --- | --- |
| Triple or quad dashes (mixed) | `alice@example.com---Pass123----JBSWY3DPEHPK3PXP` |
| `otpauth://` TOTP URI | `bob@example.com----Pass456----otpauth://totp/OpenAI?secret=JBSWY3DPEHPK3PXP` |
| Pipe / Tab / Double-colon | `carol@example.com \| Pass789 \| JBSWY3DPEHPK3PXP` |
| Extra note / metadata column | `dave@example.com---Pass000---JBSWY3DPEHPK3PXP---Team Seat #2` |
| Account without 2FA | `eve@example.com---Pass111` |

---

## Plugin Options

Configure in Magpie under **Plugins → GPT Account Helper → Options**:

```json
{
  "port": 3489,
  "gatewayUrl": "http://127.0.0.1:3425",
  "magpieBin": ""
}
```

| Option | Default | Description |
| --- | --- | --- |
| `port` | `3489` | Local loopback HTTP service port (`127.0.0.1` only). |
| `gatewayUrl` | `http://127.0.0.1:3425` | Your Magpie local gateway endpoint used for `/v1/models` and live model testing. |
| `magpieBin` | `""` (auto-detect) | Optional absolute path to the `magpie` binary if it is not on your `PATH`. |

---

## Security & Privacy

* **100% Local Loopback**: The embedded HTTP service binds strictly to `127.0.0.1` with Host-header validation against DNS rebinding.
* **Restricted Local Vault**: Parsed accounts are persisted only in `~/.config/magpie-gpt-account-helper/accounts.json` with `0600` owner-only permissions — never transmitted to third-party servers.
* **Official OAuth Only**: Sign-in delegates entirely to Magpie's official `magpie accounts add codex` OAuth flow. This plugin contains no headless login scraping or anti-bot bypass logic.

---

## Development & Tests

```bash
npm test
```

## License

[MIT](./LICENSE)
