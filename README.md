# magpie-gpt-account-helper

一个面向 [Magpie (`yetone/magpie`)](https://github.com/yetone/magpie) 的窗口页面插件与 CLI 工具，用于：

1. **解析账号串**：支持单条或多行批量粘贴 `邮箱---密码---2FA`（兼容 `---`、`----`、`|`、Tab，以及 `otpauth://totp/...` URI）。
2. **本地实时计算 2FA（TOTP）**：纯 Node/Bun 标准库实现 RFC 6238 6 位动态验证码与倒计时，一键复制到系统剪贴板。
3. **联动 Magpie 官方 Codex OAuth 入池**：一键拉起 `magpie accounts add codex` 打开官方浏览器登录页（由用户本人完成登录与人机验证，不绕过任何安全检查），自动匹配已入池状态。
4. **查看并测试可用 GPT 模型**：直接读取本机 Magpie 网关 `/v1/models` 里的 `codex/*` / GPT 模型列表，支持一键发起测试对话验证连通性，并复制客户端接入环境变量。

---

## 安装到 Magpie

### 1. 在 Magpie 插件商店或命令行安装

* **商店安装**：打开 Magpie → **Plugins → Discover**，搜索 `GPT 账号导入助手` 或 `magpie-gpt-account-helper` 直接点击 **Install**。
* **命令行安装**：
  ```bash
  magpie plugin add github:flashclub/magpie-gpt-account-helper
  ```

安装并启用后：
* Magpie 侧边栏 **Plugins** 分组中会出现 **「GPT 账号导入」** 页面；
* 在 **Providers** 列表中任意行的菜单里也会出现快捷入口 **「导入 邮箱---密码---2FA 账号」**。

### 2. 作为独立 CLI / Web 工具运行（可选）

```bash
# 直接解析并交互式引导登录
node /Users/deepmac/Documents/code/magpie-gpt-account-helper/bin/cli.mjs "user@example.com---Pass123---JBSWY3DPEHPK3PXP"

# 查看本地已存账号与实时 2FA 验证码
node /Users/deepmac/Documents/code/magpie-gpt-account-helper/bin/cli.mjs --list

# 查看 Magpie 网关当前可用 GPT/Codex 模型
node /Users/deepmac/Documents/code/magpie-gpt-account-helper/bin/cli.mjs --models

# 启动独立本地 Web 面板
node /Users/deepmac/Documents/code/magpie-gpt-account-helper/bin/cli.mjs --web 3489
```

---

## 插件 Options（可在 Magpie Plugins 页面配置）

```json
{
  "port": 3489,
  "gatewayUrl": "http://127.0.0.1:3425",
  "magpieBin": ""
}
```

* `port`：插件本地服务监听端口（默认 `3489`，仅绑定 `127.0.0.1`）。
* `gatewayUrl`：Magpie 本地网关地址（默认 `http://127.0.0.1:3425`）。
* `magpieBin`：如果系统 `PATH` 中找不到 `magpie`，可在此填写 `magpie` 二进制的绝对路径。

---

## 安全与隐私说明

* 所有解析后的账号信息仅保存在本机 `~/.config/magpie-gpt-account-helper/accounts.json`（文件权限 `0600`），不会上传到任何第三方服务器。
* 登录完全复用 Magpie 官方的 `magpie accounts add codex` OAuth 流程，不包含任何自动化绕过验证或抓取逻辑。
