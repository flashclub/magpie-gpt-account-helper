![GPT 账号导入助手 · Magpie 插件](./assets/hero-banner.jpg)

# GPT 账号导入助手（Magpie 插件）

[![Version](https://img.shields.io/badge/version-0.1.0--alpha.1-2563eb?style=flat-square)](https://github.com/flashclub/magpie-gpt-account-helper/releases)
[![Magpie Plugin](https://img.shields.io/badge/Magpie-Native%20Page%20Plugin-16a34a?style=flat-square)](https://github.com/yetone/magpie)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-0ea5e9?style=flat-square)](./package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

[English](./README.md) | **简体中文**

> 一键解析 `邮箱---密码---2FA` 格式的 ChatGPT 账号，本地实时计算 6 位 TOTP 动态验证码，无缝联动 **Magpie** 官方 Codex OAuth 登录入池，并直接查看、测试所有可用的 GPT 模型。

---

## 核心特性

在多账号接入 Magpie 时，最繁琐的是手动拆账号串、把 2FA 密钥挨个导进手机验证器、以及反复确认哪些 GPT 模型已经就绪。本插件把整套流程直接做进了 Magpie 侧边栏，且 **零第三方依赖**：

| 功能模块 | 说明 |
| --- | --- |
| **智能批量解析** | 支持单条或多行批量粘贴 `邮箱---密码---2FA`（兼容 `---`、`----`、`|`、Tab 以及 `otpauth://` URI），自动按邮箱去重并校验格式。 |
| **本地实时 2FA（TOTP）** | 纯 Node/Bun 标准库实现 RFC 6238 算法，实时显示 6 位验证码与 30 秒倒计时条，并通过系统原生剪贴板一键复制（`pbcopy` / `wl-copy` / `xclip` / `clip`）。 |
| **官方 OAuth 登录引导** | 一键拉起 `magpie accounts add codex` 官方浏览器登录，顶部悬浮三步复制条（**邮箱 → 密码 → 实时 2FA 码**），由用户本人完成官方验证，安全可靠。 |
| **入池同步 & 模型测活** | 自动通过 `magpie accounts codex --json` 匹配已入池账号与套餐（Plus/Team/Pro），实时列出 Magpie 网关 `/v1/models` 中的 GPT/Codex 模型并支持一键发消息测活。 |
| **双形态运行** | 既是 Magpie 原生窗口页面插件（支持桌面端与 `magpie web`），也提供独立命令行 CLI 与本地 Web 面板。 |

---

## 插件界面预览

![Magpie 桌面端插件界面预览](./assets/ui-showcase.jpg)

---

## 工作流架构

![GPT 账号导入助手工作流架构图](./assets/workflow-architecture.jpg)

1. **解析账号串**：粘贴一条或多条 `邮箱---密码---2FA`，解析结果仅保存在本机 `~/.config/magpie-gpt-account-helper/accounts.json`（`0600` 权限）。
2. **本地算 2FA**：无需外部验证器 App，界面每秒自动刷新 6 位动态验证码和剩余有效秒数。
3. **官方 OAuth 入池**：点击「**登录入池**」自动拉起 Magpie 官方 Codex 登录并预复制邮箱，按引导条依次粘贴邮箱、密码和 2FA 码完成验证。
4. **使用与测试 GPT 模型**：入池后由 Magpie 自动管理 Token 刷新与多号池化；在页面下方直接查看所有可用 `codex/*` / GPT 模型、一键测试响应速度，或复制客户端环境变量。

---

## 安装方式

### 方式一：在 Magpie 插件商店直接安装（推荐）

1. 打开 **Magpie** → **Plugins → Discover**。
2. 搜索 **`magpie-gpt-account-helper`** 或 **`GPT 账号导入助手`**。
3. 点击 **Install** 安装并启用，侧边栏 **Plugins** 下即会出现 **「GPT 账号导入」** 页面（同时在 **Providers** 行菜单中提供快捷入口）。

### 方式二：通过 Magpie CLI 一行安装

```bash
magpie plugin add github:flashclub/magpie-gpt-account-helper
```

### 方式三：独立命令行 / 本地 Web 面板

```bash
# 解析单条账号并进入交互式登录助手
node bin/cli.mjs "alice@example.com---MyPass123---JBSWY3DPEHPK3PXP"

# 从文本文件批量导入
node bin/cli.mjs -f accounts.txt

# 查看已存账号及实时 2FA 验证码
node bin/cli.mjs --list

# 查看 Magpie 网关当前可用 GPT / Codex 模型
node bin/cli.mjs --models

# 启动独立本地 Web 面板（默认端口 3489）
node bin/cli.mjs --web 3489
```

---

## 支持的账号格式

| 格式类型 | 示例 |
| --- | --- |
| 三横线 / 四横线（支持混用） | `alice@example.com---Pass123----JBSWY3DPEHPK3PXP` |
| `otpauth://` 标准 URI | `bob@example.com----Pass456----otpauth://totp/OpenAI?secret=JBSWY3DPEHPK3PXP` |
| 竖线 / Tab / 双冒号 | `carol@example.com \| Pass789 \| JBSWY3DPEHPK3PXP` |
| 带附加备注列 | `dave@example.com---Pass000---JBSWY3DPEHPK3PXP---Team 席位 2` |
| 无 2FA 账号 | `eve@example.com---Pass111` |

---

## 插件配置项（Options）

可在 Magpie 的 **Plugins → GPT 账号导入助手 → Options** 中自定义：

```json
{
  "port": 3489,
  "gatewayUrl": "http://127.0.0.1:3425",
  "magpieBin": ""
}
```

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `port` | `3489` | 插件本地服务监听端口（仅绑定 `127.0.0.1`）。 |
| `gatewayUrl` | `http://127.0.0.1:3425` | Magpie 本地网关地址，用于拉取模型列表和测试对话。 |
| `magpieBin` | `""`（自动探测） | 当 `magpie` 不在 `PATH` 中时，可手动填写其绝对路径。 |

---

## 安全与隐私设计

* **纯本地回环通信**：插件内置服务严格绑定 `127.0.0.1`，并校验 `Host` 请求头防止 DNS Rebinding 攻击。
* **本机最小权限存储**：账号列表仅保存于 `~/.config/magpie-gpt-account-helper/accounts.json`（`0600` 仅当前用户可读），绝不上传任何云端。
* **100% 走官方 OAuth**：登录完全调用 Magpie 原生 `magpie accounts add codex` 流程，不包含任何自动化绕过人机验证或抓取逻辑。

---

## 本地测试

```bash
npm test
```

## 开源协议

[MIT](./LICENSE)
