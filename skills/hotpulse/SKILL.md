---
name: hotpulse
description: Query the local HOTPULSE AI hotspot radar. Use for current AI news or hotspots, tracking a keyword, creator, person or brand (今日 AI 热点, AI 新闻, 热点监控, 关键词跟踪, 博主/人物动态, AI 日报), scans, and AI digests. Do not use for unrelated projects.
---

# HOTPULSE 热点雷达操作手册

HOTPULSE 是本项目里本地运行的 AI 热点监控服务。本技能是它的 Agent 接口：通过零依赖 CLI 查询热点、触发扫描、管理监控词、生成日报。只访问 HTTP，不修改业务代码。

## 何时使用

- 用户问「最近 AI 圈有什么热点 / 新模型 / 新工具」。
- 用户要持续盯一个关键词（公司、模型、产品、人物）。
- 用户要基于已抓取数据生成日报、周报或选题清单。
- 用户要排查「为什么没有新内容 / 服务是否正常」。

不适用：与热点监控无关的普通编程任务；不要用它抓取 HOTPULSE 之外的网站。

## 触发后立即执行

当用户说「今日 AI 热点」「帮我找一下某人/某产品今天的 AI 热点」「监控某个关键词」「生成 AI 日报」时：

1. 不要凭记忆回答，先运行 `doctor` 确认服务可用。
2. 按意图选择 `hotspots`、`signals` 或 `digest`，基于返回结果回答。
3. 要查某个人、品牌或产品今天的内容时，先 `signals --keyword "名字" --since 24h`；确实查不到且用户想持续跟踪，再征得同意后 `add "名字" --domain "AI 博主"`，不要为单次提问擅自新增监控词。
4. 只引用命令返回的标题、摘要、来源和链接，不要补全不存在的信息。

## 前置条件

- Node.js 18 或更高版本（依赖内置 `fetch`）。
- 服务已启动，默认地址 `http://localhost:8787`；未启动时在 HOTPULSE 项目根目录执行 `npm start`。
- 服务地址不同时，设置环境变量 `HOTPULSE_URL`，或给命令加 `--url http://host:port`。

## 命令形式

技能入口是 `scripts/hotpulse.mjs`。命令里的 `<skill-dir>` 指**本 SKILL.md 所在的绝对目录**，执行前替换成真实路径：

```powershell
node "<skill-dir>/scripts/hotpulse.mjs" <command> [flags]
```

常见安装位置示例：`node "d:/Trae/ai_hot/.trae/skills/hotpulse/scripts/hotpulse.mjs" doctor`、`node "$HOME/.trae-cn/skills/hotpulse/scripts/hotpulse.mjs" doctor`。脚本按自身位置定位 `references/` 与 `assets/`，不依赖当前工作目录；命令在 PowerShell、bash、zsh 中通用。不要假设技能位于当前项目的 `skills/` 下。

## 推荐顺序

1. `doctor`：先确认服务、AI、数据新鲜度；有 `hints` 时按提示处理。
2. `hotspots` / `signals`：回答用户问题，默认只返回已核验内容。
3. 需要最新结果时 `scan --type all`，命令会阻塞到扫描完成。
4. 需要成稿时 `digest --out reports/ai-daily.md`。

## 命令速查

| 目的 | 命令（前缀统一为 `node "<skill-dir>/scripts/hotpulse.mjs"`） |
| --- | --- |
| 服务自检 | `doctor` |
| 查看状态与设置 | `status` |
| 立即扫描 | `scan --type all --timeout 300` |
| 看热点 | `hotspots --limit 10` |
| 按领域筛热点 | `hotspots --domain "AI 编程" --min-score 80` |
| 看关键词信号 | `signals --keyword "Gemini" --since 24h` |
| 看单条完整信息 | `detail <id\|url>` |
| 列出监控词 | `keywords` |
| 添加监控词 | `add "Sora 3" --domain "AI 工具"` |
| 修改监控词 | `update "Sora 3" --domain "大模型"` |
| 删除监控词 | `remove "Sora 3" --yes` |
| 持续监听 | `watch --type both --interval 60` |
| 生成日报 | `digest --days 1 --limit 10 --out reports/ai-daily.md` |
| 查看设置 | `settings` |

完整参数见 [references/cli.md](references/cli.md)。

## 输出约定

- 成功：`{ "ok": true, ... }`；失败：`{ "ok": false, "error": "...", "hints": [...] }`，退出码为 1。
- 查询类命令统一返回 `{ ok, total, returned, filters, items, hints }`。
- **默认只返回 `verified`（已核验）**。需要待确认内容时显式加 `--include-pending` 或 `--status all`，并在回答中标注。
- 时间过滤：`--since 24h`、`--since 7d`、`--since 90m`，也接受 ISO 日期；纯数字按小时。
- 状态接口只返回最近 100 条信号、120 条热点，`--limit` 不会突破这个上限。
- `watch` 输出 JSON Lines；`digest` 默认输出 Markdown，`--out` 写文件，`--json` 输出 JSON。

## 字段速记

| 字段 | 含义 |
| --- | --- |
| `score` | AI 价值分 0-100；AI 不可用时为规则分 |
| `credibility` | 可信度 0-100，0 表示未经 AI 校验 |
| `status` | `verified` 已核验 / `pending` 待人工确认 |
| `trust` | `official` / `media` / `community` / `search` / `unknown` |
| `publishers` | 交叉来源数，越大越可信 |
| `publishedAt` | 原文发布时间 |
| `fetchedAt` | HOTPULSE 抓取时间 |
| `digest` | 全文摘要；`digestAi` 表示是否 AI 生成 |
| `summary` | 原文摘要（信号）或热点摘要（热点） |
| `metrics` | 互动数据：HN 点数/评论、GitHub stars/forks 等 |
| `aiReason` | AI 判定的相关性理由，可能为空 |

详细解释见 [references/fields.md](references/fields.md)。

## 典型工作流

- **每日简报**：`digest --days 1 --out reports/ai-daily.md`，再把文件内容或要点转述给用户。
- **盯关键词**：`add "关键词" --domain "领域"`，之后用 `signals --keyword` 或 `watch` 跟踪。
- **盯人或品牌**：`add "程序员鱼皮" --domain "AI 博主"`，再 `signals --keyword "程序员鱼皮"`。
- **突发事件**：`watch --type both --interval 30`，把新出现的已核验条目及时告诉用户。
- **深读一条**：`detail <id>`，引用 `digest` 和 `url`，不要粘贴整段 `content`。
- **故障排查**：`doctor`，按 `hints` 处理；服务未启动时提示用户在项目根目录执行 `npm start`。

更多场景见 [references/playbooks.md](references/playbooks.md)。

## 行为约束

1. 只复述 CLI 返回的标题、摘要、链接和数字，不要编造或补全不存在的细节。
2. 引用内容必须带 `url`；`url` 为空时不要猜测链接。
3. 默认不展示 `pending`；展示时必须明确写「待确认」。
4. 删除关键词前先向用户确认，再加 `--yes` 执行；不要擅自删除用户已有的监控词。
5. `content` 可能很长，回答时只引用摘要；需要原文细节时再按需读取。
6. AI 未启用时，主动说明「当前为规则排序，无法提供 AI 真伪识别与相关性理由」。
7. 不修改 `src/`、数据库或配置文件；本技能只读服务接口。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 连接被拒绝 | 服务未启动：在 HOTPULSE 项目根目录执行 `npm start`，再跑 `doctor` |
| 命令超时 | 扫描较慢：加 `--timeout 300`；不要并发触发多个 `scan` |
| 没有数据 | 跑 `scan --type all`；确认 `doctor` 的「数据量」检查 |
| AI 不可用 | 在 `.env` 配置 `OPENROUTER_API_KEY` 后重启；否则接受规则排序 |
| 某来源持续报错 | 对方网络或反爬导致；连续失败会熔断 6 小时，其他来源不受影响 |

## 兼容性

- 遵循通用 Agent Skills 结构：`SKILL.md` + 可选 `scripts/`、`references/`、`assets/`。
- frontmatter 只含 `name` 与 `description`，目录名与 `name` 一致；不含任何工具专有字段。
- 脚本零依赖、跨平台，只用 Node 内置模块；所有资源路径相对技能目录。
- 导入时保留整个目录，不要只复制 `SKILL.md`，否则脚本和参考资料会缺失。
- 调用方工具需要能执行 shell 命令；只能读取文件的工具无法运行 CLI。

常见技能目录：

| 工具 | 项目级 | 用户级 |
| --- | --- | --- |
| Trae | `<项目>/.trae/skills/hotpulse` | `~/.trae-cn/skills/hotpulse` 或 `~/.trae/skills/hotpulse` |
| Claude Code | `<项目>/.claude/skills/hotpulse` | `~/.claude/skills/hotpulse` |
| CodeBuddy / Qoder / Zcode / WorkBuddy / Codex 等同类工具 | `<项目>/.<tool>/skills/hotpulse` | `~/.<tool>/skills/hotpulse` |
| 跨工具共享目录 | - | `~/.agents/skills/hotpulse` |

安装方式（默认只打印计划，加 `--apply` 才写入；默认复制整份技能，加 `--link` 改为目录链接）：

```powershell
node "<skill-dir>/scripts/install.mjs" --target project-trae --apply
node "<skill-dir>/scripts/install.mjs" --target global-trae-cn --apply
node "<skill-dir>/scripts/install.mjs" --target global-claude --apply
```

默认复制能兼容不跟随符号链接的加载器；修改源目录后重新执行并加 `--force` 覆盖旧副本。安装器会从技能目录向上查找真正的 HOTPULSE 项目根；即使技能被复制到其他位置，也不会误写到错误目录。

如果某个工具只支持单文件规则（例如只读 `AGENTS.md` 或 `.cursor/rules`），把本文件的正文作为规则内容引用，并保留 `scripts/` 与 `references/` 目录；脚本仍可用 `node <技能目录>/scripts/hotpulse.mjs` 调用。不要把脚本内容粘贴进规则文件。

## 参考文档

- [references/cli.md](references/cli.md)：全部命令、参数、输出结构。
- [references/api.md](references/api.md)：HTTP 接口与 SSE 事件。
- [references/fields.md](references/fields.md)：分数、可信度、来源、互动数据等字段。
- [references/playbooks.md](references/playbooks.md)：面向 Agent 的常见工作流。
- [assets/digest-template.md](assets/digest-template.md)：日报模板。
