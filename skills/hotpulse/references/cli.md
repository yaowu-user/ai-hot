# CLI 命令参考

脚本位置：`skills/hotpulse/scripts/hotpulse.mjs`
运行方式：在项目根目录执行 `node skills/hotpulse/scripts/hotpulse.mjs <command> [flags]`

## 全局参数

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--url` | `http://localhost:8787` | 覆盖服务地址，也可用环境变量 `HOTPULSE_URL` |
| `--timeout` | `120`（scan 为 `300`） | 单次 HTTP 请求超时秒数 |
| `--json` | - | 仅 `digest` 使用：输出 JSON 而不是 Markdown 文本 |

## 通用约定

- 成功输出 `{ "ok": true, ... }`；失败输出 `{ "ok": false, "error": "...", "hints": [...] }`，退出码 1。
- 查询类命令的返回结构：

```json
{
  "ok": true,
  "total": 42,
  "returned": 10,
  "filters": { "status": "verified", "since": "24h", "domain": null },
  "items": [],
  "hints": []
}
```

- 默认只返回 `verified`。加 `--include-pending` 或 `--status all` 才包含待确认；`--status pending` 只看待确认。
- 时间参数：`24h`、`90m`、`7d`、纯数字（按小时）、ISO 日期（`2026-11-19`）。
- `/api/state` 只返回最近 100 条信号、120 条热点，因此 `--limit` 的实际上限受此限制。
- 所有时间输出均为 ISO 8601（UTC），展示时自行转成本地时间。

## doctor

检查服务连通、AI、采集新鲜度、最近任务错误、关键词与数据量。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs doctor
```

返回 `checks` 数组，每项含 `name / ok / critical / detail`；`hints` 为可执行建议。
只有 `critical` 检查失败（服务不可达、状态读不到）时退出码才为 1；AI 不可用属于提醒。

## status

一次性返回服务状态、统计数据、设置摘要和最新记录时间。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs status
```

## scan

触发采集或热点评估，**阻塞到任务结束**后返回运行报告。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs scan --type all --timeout 300
node skills/hotpulse/scripts/hotpulse.mjs scan --type collect
node skills/hotpulse/scripts/hotpulse.mjs scan --type hotspot
```

| 参数 | 说明 |
| --- | --- |
| `--type` | `collect` / `hotspot` / `all`，默认 `all` |
| `--timeout` | 默认 300 秒；外部源多时建议保持 |

返回 `report`：`fetched / fresh / matched / signals / pending / filtered / emailSent / aiUsed / errors`。
`skipped: true` 表示已有任务在执行，稍后重试。

## hotspots

```powershell
node skills/hotpulse/scripts/hotpulse.mjs hotspots --limit 10
node skills/hotpulse/scripts/hotpulse.mjs hotspots --domain "AI 编程" --min-score 80
node skills/hotpulse/scripts/hotpulse.mjs hotspots --since 24h --sort score
node skills/hotpulse/scripts/hotpulse.mjs hotspots --tag 模型 --source 量子位
```

| 参数 | 说明 |
| --- | --- |
| `--limit` | 默认 10，最大 120 |
| `--domain` | 按领域包含匹配 |
| `--min-score` | 最低价值分 |
| `--since` | 按发布时间过滤 |
| `--tag` | 按热点标签包含匹配 |
| `--source` | 按来源名称包含匹配 |
| `--sort` | `score`（默认）或 `time` |
| `--include-pending` | 包含待确认 |
| `--status` | `verified` / `pending` / `all` |
| `--full` | 附带 `content / refs / reason` |

## signals

```powershell
node skills/hotpulse/scripts/hotpulse.mjs signals --limit 20
node skills/hotpulse/scripts/hotpulse.mjs signals --keyword "Gemini" --since 24h
node skills/hotpulse/scripts/hotpulse.mjs signals --min-score 80 --sort time
```

参数与 `hotspots` 基本一致，区别是用 `--keyword` 过滤关键词，`--sort` 默认 `time`。

## detail

按 `id`、`itemId` 或完整 `url` 查看单条完整信息（含正文、多源引用、AI 理由）。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs detail sig_abc123
node skills/hotpulse/scripts/hotpulse.mjs detail "https://example.com/post"
```

如果目标不在最近 100 条信号 / 120 条热点内，会返回未找到；提示用户直接在页面查看。

## keywords / add / update / remove

```powershell
node skills/hotpulse/scripts/hotpulse.mjs keywords
node skills/hotpulse/scripts/hotpulse.mjs add "Sora 3" --domain "AI 工具"
node skills/hotpulse/scripts/hotpulse.mjs add "Gemini" --no-notify
node skills/hotpulse/scripts/hotpulse.mjs update "Sora 3" --domain "大模型"
node skills/hotpulse/scripts/hotpulse.mjs update "Sora 3" --no-notify
node skills/hotpulse/scripts/hotpulse.mjs remove "Sora 3" --yes
```

- `add` 会立即回扫历史内容，返回 `backfill.matched`。
- `remove` 必须加 `--yes`；执行前应先向用户确认。
- 关键词最长 40 字符；同一关键词不能重复添加。

## watch

持续轮询，把新出现的**已核验**内容按 JSON Lines 输出到 stdout，日志写 stderr。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs watch --type both --interval 60
```

| 参数 | 说明 |
| --- | --- |
| `--type` | `signals` / `hotspots` / `both`，默认 `both` |
| `--interval` | 轮询秒数，最小 5，默认 60 |

首次启动会把已有内容记为已读，不重复输出。按 `Ctrl+C` 退出。

## digest

生成中文 Markdown 日报，默认输出到 stdout。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs digest --days 1 --limit 10
node skills/hotpulse/scripts/hotpulse.mjs digest --days 1 --out reports/ai-daily.md
node skills/hotpulse/scripts/hotpulse.mjs digest --days 7 --domain "大模型" --json
```

| 参数 | 说明 |
| --- | --- |
| `--days` | 统计最近几天，默认 1 |
| `--limit` | 热点、信号各自最多几条，默认 10 |
| `--domain` | 只统计指定领域 |
| `--out` | 写入文件（相对当前工作目录），并返回 JSON 摘要 |
| `--include-pending` | 把待确认也列入 |
| `--json` | 不写文件时返回 `{ markdown }` |

## settings

只读查看领域、采集频率、热点频率和邮件开关。

```powershell
node skills/hotpulse/scripts/hotpulse.mjs settings
```

## install（可选）

把技能复制或链接到其他工具的技能目录。默认只打印计划。

```powershell
node skills/hotpulse/scripts/install.mjs
node skills/hotpulse/scripts/install.mjs --target project-trae --apply
node skills/hotpulse/scripts/install.mjs --target project-claude --apply
node skills/hotpulse/scripts/install.mjs --dest /path/to/hotpulse --apply
```

| 参数 | 说明 |
| --- | --- |
| `--target` | `project-trae` / `project-claude` / `global-trae-cn` / `global-trae` / `global-claude` |
| `--dest` | 自定义目标目录（优先于 `--target`） |
| `--apply` | 真正写入；不加只打印计划 |
| `--link` | 创建目录链接而不是复制（默认是复制） |
| `--force` | 目标已存在时覆盖 |

默认复制整份技能，兼容不跟随符号链接的加载器；修改源目录后重新执行并加 `--force`。
链接模式在 Windows 上使用 junction，权限要求低，但部分加载器可能跳过链接目录。
