# QQ MCP 兼容版本发布与恢复

## 成员电脑

从 /agent 复制 QQ 接入提示词给本机 Agent。旧版直接启动 qq_history.py 的用户需要重新接入一次。当前用户目录下的 qq_manager.py 是固定入口。网站不会探测成员的本机服务。

- 每个本地自然日首次启动 MCP 时，更新器在后台检查 release.json。没有常驻计划任务。当天失败的检查可用同一环境的 `python -I qq_manager.py --check` 手动重试。长时间不重启 MCP 就不会发起新的检查。
- 两份适配脚本按同一个发布序号验证，在独立目录完成离线 MCP 握手。与当前 Framework 兼容时，下次 MCP 连接使用新版。启动前发现脚本损坏且有可用上一版时自动回退。
- Framework 有变化时，整套版本先暂存。正常退出 QQ 后从「QQ 聊天与导出」入口启动（同一环境执行 `python -I qq_manager.py --launch`）。官方 QQ 快捷方式保持原样。启动时复核压缩包及文件，迁移配置目录顶层 JSON，沿用独立的 QCE 配置目录。仅支持标准安装路径和端口 41653、41654、6099。
- 启动器创建进程失败且 QQ 未运行时尝试旧版。新版启动后等待本机健康检查和登录，最长约五分钟。若登录较晚，可在 QQ 在线时重新连接 MCP 补验。未通过验证的试用版本在下次共存启动时回退，不强制关闭 QQ。切换 Framework 后请重新连接 MCP，让已有会话使用新的服务路径。
- 用 `python -I qq_manager.py --status` 查 active、pending、trial、previous 和最近一次检查日期。需要手动恢复时先正常退出 QQ，运行 `python -I qq_manager.py --rollback`。有待切换版本时只取消它，否则恢复上一个版本。再从共存入口启动并重连 MCP。保留本机 installed.json、版本目录和缓存，旧版不会自动清理。
- 不要把配置、聊天或密钥提交到仓库。安装和更新都不需要试发消息。第三方接入存在账号受限或封号风险。

## 维护者

发布清单包含高水位序号、Framework 版本与安装包散列、两个适配器的散列。更新器内置 Ed25519 公钥。私钥由首次发布者在 Windows 用户目录下用 DPAPI 保护，存于 %LOCALAPPDATA%\CTS-Release\qq-ed25519.dpapi。现有通道不要重新执行 --init。密码材料和个人配置不进入发布物。若更换发布密钥或固定入口、依赖、端口约定，需更新网站提示词的更新器散列并通知成员重新接入。

1. 在隔离环境核对上游正式包与发布页的 SHA-256，验证 QQ 登录、本机白名单、只读模式、群聊和私聊权限以及模拟发送。发布者确认兼容后才签发，不能自动追踪上游 latest。
2. 用原发布者的 Windows 账号及安装了 cryptography 和 pywin32 的 Python 运行下列命令。序号必须严格递增。只改适配器时省略 --framework 和 --archive。要发布回退也使用新序号，避免回放旧清单。

```powershell
python scripts/sign-qq-release.py --sequence 2 --framework X.Y.Z --archive "完整路径\NapCat-Framework-QCE-vX.Y.Z.zip"
python tests/qq_update_test.py
python tests/qq_mcp_test.py
node --experimental-transform-types --test tests/qq-handoff.test.ts
```

3. 核对 public/qq-mcp/release.json 与 v1 下两份 LF 脚本一同发布。网站测试检查签名、脚本和入口散列。发布后在隔离目录用 --install 验证，再用 --check 核对已安装状态。不上传 QQ 账号、聊天或本地路径。
