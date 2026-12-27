---
name: deploy-flipclock
description: 发布、更新或回退 FlipClock 翻页时钟到阿里云 flipclock.chucc.cn，或检查线上 HTTPS 与页面版本。用于本项目的静态网站运维。
---

# 发布 FlipClock

从项目根目录运行 `python3 .agents/skills/deploy-flipclock/scripts/deploy.py`，在命令后追加下表中的参数。脚本默认只读检查。只在用户要求上线或回退时执行对应写入。

| 任务 | 参数 |
| --- | --- |
| 本地测试构建 | `build` |
| 线上检查 | `verify` |
| 发布当前源码 | `publish` |
| 回退到指定备份 | `rollback` 后跟旧版完整的 64 位 SHA-256 摘要 |

- `build` 在临时目录复制当前源码和构建输入，执行 npm ci、单元测试和构建，输出唯一 HTML 的摘要，保留工作区原有 dist。若新增 public 等构建输入，同步调整脚本的复制范围。
- `verify` 比较远端文件与公网 HTTPS 完整响应的 SHA-256，检查 Caddy 活动状态、HTTP 重定向、TLS 和目标 IP。对比本地源码版本时另跑 build。
- `publish` 包含构建和线上检查。摘要相同时跳过写入。更新时加锁，检查线上文件未变，校验上传内容，在 /var/backups/flipclock/ 按摘要保存旧版，原子替换 /var/www/flipclock/index.html，再验证公网。记录 Current 和新摘要。日常发布无需重载 Caddy。
- `rollback` 读取服务器上的旧版备份，执行同样的校验与切换。若发布中途断开，先 verify 确认当前版本。公网内容与服务器不一致会阻止切换。若切换后公网校验失败，新版与旧版备份都会保留。先排查差异，恢复一致后按需回退。遇到并发更改或备份损坏时停止并报告。

上线后用独立浏览器上下文打开 [FlipClock](https://flipclock.chucc.cn/)，检查时钟卡片、S 键切换秒数、B 键打开背景面板和刷新后的状态。使用测试照片。相册按来源与路径保存，保持入口为根路径 `/`。反馈链接、版本、测试结果与可回退摘要。

## 服务器与站点恢复

在 WSL 使用 Windows OpenSSH 的 aliyun 别名，路径为 /mnt/c/Windows/System32/OpenSSH/ssh.exe。其他环境使用本机 ssh 的同名别名。目标 IP 为 39.105.206.48，需有该站点和备份目录的写权限。保留主机密钥检查，凭据由 SSH 管理。

仅在用户要求重建或修复站点时操作共享配置。检查 DNS A 记录、现有站点状态、/etc/caddy/Caddyfile 与运行配置及是否已有同名站点。新建时将校验过的单文件构建产物放到上述站点目录，文件可供 caddy 用户读取。备份当前 Caddyfile 到 /etc/caddy/backups/，在候选副本中单独维护以下站点。

```caddyfile
flipclock.chucc.cn {
	root * /var/www/flipclock
	encode zstd gzip
	header Cache-Control "no-cache"
	redir /index.html / 308
	file_server
}
```

用 `caddy validate --config "$candidate" --adapter caddyfile` 校验候选文件，确认其他站点规则保持一致且原文件未被并发修改，再原子替换并执行 `systemctl reload caddy`。若重载失败且配置仍是本次写入，恢复本次备份并重载一次。不要用历史整份配置覆盖后续修改。新域名等待证书签发后执行 verify、比对构建摘要并复查 note.chucc.cn 等已有站点。

