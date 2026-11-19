---
name: hotpulse
description: 监控与发现 AI 热点。当用户想知道"最近 AI 圈有什么大事/新模型/新工具"、要持续盯某个关键词（如某个模型名、公司名、产品名）、或需要把热点推送到邮箱/浏览器时使用。数据来自 Hacker News、GitHub、arXiv、量子位、极客公园、雷锋网，AI 负责相关性判定与防假冒过滤。
---

# HOTPULSE · AI 热点雷达

一个本地运行的热点监控服务。本技能通过命令行调用它，让任意 AI Agent 都能"发现热点"和"盯住关键词"。

## 前置条件

服务默认地址：`http://localhost:8787`

如果未启动，在项目目录执行：

```powershell
cd d:\Trae\ai_hot
npm start
```

判断是否在运行：

```powershell
node d:\Trae\ai_hot\skills\hotpulse\scripts\hotpulse.js status
```

返回 `{"ok":true,...}` 即正常；返回连接失败说明服务没起。

## 命令速查

所有命令都在 `d:\Trae\ai_hot` 目录下执行，输出统一为 JSON。

| 目的 | 命令 |
| --- | --- |
| 查看服务与 AI 状态 | `node skills/hotpulse/scripts/hotpulse.js status` |
| 立即抓取并聚合 | `node skills/hotpulse/scripts/hotpulse.js scan` |
| 发现领域热点 | `node skills/hotpulse/scripts/hotpulse.js hotspots --limit 10` |
| 按领域筛选热点 | `node skills/hotpulse/scripts/hotpulse.js hotspots --domain "AI 编程" --min-score 80` |
| 查看命中信号 | `node skills/hotpulse/scripts/hotpulse.js signals --limit 20` |
| 列出监控关键词 | `node skills/hotpulse/scripts/hotpulse.js keywords` |
| 添加监控关键词 | `node skills/hotpulse/scripts/hotpulse.js add "Gemini 3" --domain "大模型"` |
| 删除监控关键词 | `node skills/hotpulse/scripts/hotpulse.js remove "Gemini 3"` |
| 持续监听新信号 | `node skills/hotpulse/scripts/hotpulse.js watch --interval 30` |

## 典型工作流

### 1. 用户问「最近 AI 圈有什么热点」

```powershell
node skills/hotpulse/scripts/hotpulse.js hotspots --limit 10
```

拿到 JSON 后，按 `score` 从高到低用中文复述，每条附上 `url` 与 `source`。`summary` 是 AI 生成的一句话摘要，可直接引用。

### 2. 用户要「盯着某个关键词」

```powershell
node skills/hotpulse/scripts/hotpulse.js add "Sora 3" --domain "AI 工具"
```

添加时会立即回扫已抓取的内容，返回 `backfill.matched` 表示立刻命中的条数。之后每轮定时扫描（默认 15 分钟）都会自动匹配并通过 SSE / 邮件通知。

### 3. 用户要「持续关注，有新东西告诉我」

```powershell
node skills/hotpulse/scripts/hotpulse.js watch --interval 60
```

以 JSON Lines 持续输出新命中的信号，每条包含 `title / url / keyword / score`，适合长时间运行。

## 输出字段说明

信号（signals）：

- `keyword` 命中的关键词，`domain` 所属领域
- `score` 信息价值 0-100（AI 判定；未配置 Key 时固定为 60）
- `aiChecked` 是否经过 AI 核验（false 表示字面匹配降级）

热点（hotspots）：

- `score` 热度与重要度 0-100
- `summary` 中文摘要，`tags` 标签数组

## 重要约定

1. **AI 未配置时的降级**：若 `status` 里 `aiEnabled=false`，热点由来源权重 + 时效规则排序，信号只做字面匹配，无法识别假冒内容。此时必须告诉用户"需要配置 OpenRouter Key 才能启用 AI 真伪识别"。
2. **假消息过滤**：AI 开启时，判定为虚假/标题党/旧闻翻炒的内容不会进入信号流，也不会发邮件。
3. **不要编造**：只复述 CLI 返回的 `title / summary`，不要自行补充不存在的细节；`url` 缺失时不要猜测链接。
4. **服务是本地单例**：多个 Agent 共用同一个服务和监控列表，不要擅自删除用户已有的关键词。

## 直接调用 HTTP API（可选）

如果不想用 CLI，也可以直接请求：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/state` | 全量状态（关键词、信号、热点、运行记录） |
| POST | `/api/keywords` | Body: `{"word":"...","domain":"..."}` |
| DELETE | `/api/keywords/:id` | 删除关键词 |
| POST | `/api/run` | Body: `{"type":"collect"\|"hotspot"\|"all"}` |
| GET | `/api/events` | SSE 实时事件流 |
