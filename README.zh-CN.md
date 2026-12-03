# 账号导入台

Magpie 的本地 TXT 账号导入工具。页面只做清单导入：读取文件或粘贴文本、检查格式、确认后逐条处理并显示结果。

## 安装

在 Magpie 所在的 Mac 上运行：

```sh
magpie plugin add github:flashclub/magpie-gpt-account-helper
```

本地开发可将命令中的 GitHub 地址替换为仓库目录路径。启用插件后，从 Magpie 插件侧栏打开「账号导入台」。

## 导入清单

每行一个账号，常用格式：

```text
name@example.com----password----BASE32_TOTP_SECRET
```

支持三个或四个短横线作为分隔符，也支持不带 2FA 的账号及附带 access token 的行。单个 TXT 文件最大 1 MiB，每次最多处理 100 行。可以直接修改清单里的错误行，或选择忽略错误行继续处理。

1. 拖入 TXT 文件，或粘贴账号文本。
2. 点击「检查清单」，修正格式错误。
3. 确认你有权管理这些账号，然后开始导入。需要代理时，在「连接选项」中填写 HTTP(S) 地址。

## 加入 Magpie 的 ChatGPT 供应商

完整登录凭证成功后，导入台会调用 Magpie 的账号导入命令，把账号加到原生「ChatGPT」供应商。导入使用 access-only 模式：源账号的 refresh token 不会交给 Magpie，也不会因导入而被轮换。

账号导入台会把密码、TOTP、access token 和身份令牌加密保存在本机。插件运行时会定期重新认证账号，并把新的 access token 同步到 ChatGPT 供应商。**要让 ChatGPT 供应商中的账号持续可用，请保持此插件启用。**如果清单只有 access token、缺少身份令牌，该账号仍可进入导入台的 provider，但无法加入原生 ChatGPT 供应商。

导入台通过 Magpie CLI 写入 ChatGPT 账号。若 CLI 不在插件进程的 `PATH` 中，请在 Magpie 启动环境中提供 `magpie` 命令，或将 `MAGPIE_BIN` 设为其可执行文件路径。导入临时文件仅当前系统用户可读，命令结束后会删除。

## 本地数据与旧版本

加密账号库默认保存在 `~/.magpie-gpt-account-helper/pool`。可设置 `MAGPIE_GPT_ACCOUNT_HELPER_HOME` 使用其他目录。请备份整个目录；丢失 `master.key` 后无法解密数据。

旧版 helper 保存的 `~/.config/magpie-gpt-account-helper/accounts.json` 不会自动迁移。请从自己的 TXT 备份重新导入。

## 许可与来源

MIT License。导入后端包含基于 [magpie-gptfree](https://github.com/yang0/magpie-gptfree) 调整的代码；上游和第三方声明见 `gptfree/python/THIRD_PARTY.md`。
