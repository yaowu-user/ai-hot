# 热点内容获取：需求与方案

> 版本：2.0 · 日期：2026-11-20
> 状态：已落地，内容与当前代码一致（v1.0 为 2026-11-19 的初始方案，已被本文覆盖）
> 适用文件：`src/server/sources.ts`、`net.ts`、`dedupe.ts`、`relevance.ts`、`quality.ts`、`ai.ts`、`enrich.ts`、`extract.ts`、`scheduler.ts`、`store.ts`、`notify.ts`、`routes/api.ts`、`prisma/schema.prisma`、`src/client/**`、`skills/hotpulse/**`

---

## 1. 目标与当前能力

目标：在不接入付费 API、不依赖平台密钥的前提下，建立一个**多渠道、可限频、可去重、可 AI 校验**的热点采集链路，并让"查热点"这件事既能用网页完成，也能被 AI 编程工具直接调用。

当前已实现的能力：

1. **35 个信息源**：RSS 24 个 + 新闻池 5 个 + HTML 兜底 1 个 + 搜索 1 个 + 平台 API 4 个。
2. **统一礼貌抓取**：按 host 限频、全局并发、超时重试、robots.txt、连续失败熔断。
3. **三路去重 + 跨源合并**：URL 规范化、标题指纹、近似标题；同一事件合并为一条并记录 `refs`。
4. **质量门**：72 小时时效、黑名单、低质文本、关键词匹配、来源层级、多源印证。
5. **AI 核验**：价值分、可信度、相关性理由、摘要与标签；不可用时自动降级为规则排序。
6. **内容增强**：仅入选条目抓正文；全文摘要 AI 优先、正文兜底；正文默认折叠。
7. **通知**：SSE 实时推送、顶栏铃铛"本轮新增"计数、邮件（原文可折叠）。
8. **Agent Skill**：`skills/hotpulse` 把上述能力封装成跨工具可导入的技能。

### 1.1 与 v1.0 文档的差异

| 项目 | v1.0 描述 | v2.0 现状（与代码一致） |
| --- | --- | --- |
| 信息源 | 17 个渠道条目（含 Google News / Bing News） | 35 个；移除 Google News，仅保留 Bing 搜索 RSS |
| 新增来源 | - | 36氪、IT之家、智东西、少数派、开源中国、Product Hunt、NVIDIA、Google AI、微软研究院、WIRED AI、Simon Willison、MarkTechPost、Lobsters、掘金（API）、中国新闻网、共同网、HotACG、Anime Corner |
| 判定门槛 | `score ≥ 60` 且 `credibility ≥ 55` | `score ≥ 70` 且 `credibility ≥ 65`，不满足进 `pending` 而非直接丢弃 |
| 判定结果 | 入榜 / 丢弃 | `verified` 已核验 / `pending` 待确认 / `rejected` 丢弃 |
| 可信度 | 仅 AI 输出 | 规则基准分（来源层级 + 多源 + 时效 + 质量）与 AI 分加权融合 |
| 数据模型 | `fingerprint/refs/credibility/sources/aiChecked` | 另增 `Item.content/digest/digestAi/metrics`、`Signal.credibility/aiReason/status/reason`、`Hotspot.aiReason/status/reason` |
| 内容展示 | 标题 + 摘要 | 双时间、全文摘要、正文折叠、互动数据、AI 理由折叠、一键复制 |
| 调用方式 | 仅网页 | 网页 + Agent Skill（`skills/hotpulse`） |

---

## 2. 需求清单

### 2.1 功能性需求

| 编号 | 需求 | 说明 | 实现位置 |
| --- | --- | --- | --- |
| F1 | 多源聚合 | 官方/一线媒体 RSS、中文科技媒体、社区、学术、搜索入口 | `sources.ts` |
| F2 | 无 API 搜索入口 | 使用搜索引擎公开 RSS 输出，不申请 Key | `sources.ts` `SEARCH_SOURCES` |
| F3 | HTML 抓取兜底 | Cheerio 解析列表页 | `sources.ts` `HTML_SOURCES` |
| F4 | 礼貌抓取 | 限频、并发、超时、重试、UA、robots、熔断 | `net.ts` |
| F5 | 去重 | URL 规范化 + 标题指纹 + 近似标题（Dice ≥ 0.82） | `dedupe.ts` |
| F6 | 跨源合并 | 同一事件合并，记录全部来源 `refs` | `dedupe.ts`、`store.ts` |
| F7 | 质量门 | 时效、黑名单、低质文本、关键词匹配、来源层级 | `relevance.ts`、`quality.ts` |
| F8 | AI 校验 | 价值分、可信度、相关性理由、摘要、标签 | `ai.ts`、`quality.ts` |
| F9 | 降级可用 | AI 不可用时规则排序，链路不断 | `quality.ts`、`scheduler.ts` |
| F10 | 内容增强 | 仅入选条目抓正文，生成全文摘要 | `enrich.ts`、`extract.ts` |
| F11 | 通知 | SSE 实时推送、铃铛本轮新增计数、邮件可折叠 | `notify.ts`、`Topbar.tsx` |
| F12 | Agent Skill | 查询、扫描、关键词、诊断、日报 | `skills/hotpulse/**` |

### 2.2 非功能性需求

| 编号 | 需求 | 当前实现 |
| --- | --- | --- |
| N1 | 频率 | 同 host 最小间隔 1200ms（带随机抖动）；全局并发 ≤ 4；单请求超时 12s |
| N2 | 合规 | 只抓公开页面；robots 禁止路径不抓；不绕过验证码 |
| N3 | 配额 | 关键词判定每批 8 条；热点判定每批 10 条 |
| N4 | 稳定性 | 单源失败不影响整轮；连续失败熔断 6 小时 |
| N5 | 性能 | 单轮采集受限于限频，允许串行排队；扫描期间禁止并发触发 |
| N6 | 可观测 | 每轮结果写入 `Run.report`，接口与 `/api/state` 可查 |

### 2.3 验收标准

1. 一轮采集至少多个来源返回数据；失败源在 `RunReport.errors` 中有明确原因。
2. 同一文章被两个来源收录时，数据库中只有 1 条 `Item`，`refs` 长度 ≥ 2。
3. 任意 host 相邻请求间隔 ≥ 1s；robots 禁止路径被跳过。
4. 热点条目展示可信度与来源数；不满足门槛的内容进入待确认而非直接丢弃。
5. 断开 AI Key 后仍能产生热点，前端标注"规则排序"。
6. `npm run typecheck`、`npm run lint`、`npm run build` 通过。
7. 网页与 `skills/hotpulse/scripts/hotpulse.mjs` 能同时读取同一份数据。

---

## 3. 信息源体系

### 3.1 层级与可信度

来源分为 6 类（含黑名单），用于降级排序、AI 先验、跨源合并选主记录，也是规则可信度的基准：

| 层级（trust） | 说明 | 规则基准分 |
| --- | --- | --- |
| `official` | 厂商官方博客、官方公告 | 92 |
| `media` | 有编辑审核的科技媒体 | 76 |
| `community` | 社区、预印本、产品榜 | 58 |
| `search` | 搜索结果 | 52 |
| `unknown` | 未收录域名 | 40 |
| `blocked` | 黑名单（百科、内容农场、SEO 站） | 20（直接拒绝） |

### 3.2 渠道清单（共 35 个）

**RSS（24）**

| key | 名称 | 语言 | 权重 | trust |
| --- | --- | --- | --- | --- |
| `openai` | OpenAI News | en | 95 | official |
| `deepmind` | Google DeepMind | en | 92 | official |
| `google_ai` | Google AI Blog | en | 92 | official |
| `nvidia` | NVIDIA Blog | en | 90 | official |
| `msr` | Microsoft Research | en | 88 | official |
| `techcrunch` | TechCrunch | en | 84 | media |
| `mit_tr` | MIT Technology Review | en | 84 | media |
| `verge_ai` | The Verge | en | 82 | media |
| `arstechnica` | Ars Technica | en | 80 | media |
| `wired_ai` | WIRED AI | en | 78 | media |
| `qbitai` | 量子位 | zh | 76 | media |
| `ifanr` | 爱范儿 | zh | 72 | media |
| `tmtpost` | 钛媒体 | zh | 72 | media |
| `simonwillison` | Simon Willison | en | 72 | media |
| `geekpark` | 极客公园 | zh | 70 | media |
| `leiphone` | 雷锋网 | zh | 70 | media |
| `oschina` | 开源中国 | zh | 70 | media |
| `36kr` | 36氪 | zh | 68 | media |
| `ithome` | IT之家 | zh | 66 | media |
| `zhidx` | 智东西 | zh | 66 | media |
| `sspai` | 少数派 | zh | 64 | media |
| `producthunt` | Product Hunt | en | 64 | community |
| `marktechpost` | MarkTechPost | en | 62 | media |
| `lobsters` | Lobsters | en | 58 | community |

**新闻池（5）**

| key | 名称 | 语言 | 权重 | trust |
| --- | --- | --- | --- | --- |
| `chinanews` | 中国新闻网 | zh | 66 | media |
| `chinanews_world` | 中国新闻网·国际 | zh | 66 | media |
| `kyodo_cn` | 共同网 | zh | 74 | media |
| `hotacg` | HotACG | zh | 56 | media |
| `animecorner` | Anime Corner | en | 58 | media |

**平台 API（4）**

| key | 名称 | 权重 | trust | 说明 |
| --- | --- | --- | --- | --- |
| `hn` | Hacker News | 72 | community | 记录点数、评论数 |
| `github` | GitHub Search | 70 | community | 记录 stars、forks |
| `arxiv` | arXiv | 66 | community | Atom 接口 |
| `juejin` | 掘金 | 60 | community | POST 推荐流，过滤 72h + AI 主题，最多 12 条 |

**HTML 兜底（1）**

| key | 名称 | 权重 | trust | 说明 |
| --- | --- | --- | --- | --- |
| `solidot` | Solidot | 68 | media | 首页列表 + Cheerio 选择器，最多 15 条 |

**搜索（1）**

| key | 名称 | 权重 | trust | 说明 |
| --- | --- | --- | --- | --- |
| `bing_search` | Bing 搜索 | 56 | search | RSS 输出；只保留权威域名，百科/频道/门户页丢弃；最多 20 条 |

### 3.3 搜索入口策略

- 搜索词来自监控关键词与设置中的领域，自动 URL 编码。
- Bing 搜索结果中，仅 `OFFICIAL_HOSTS` / `MEDIA_HOSTS` / `COMMUNITY_HOSTS` 内域名可入库。
- 搜索结果条目在判定时要求 ≥ 2 个独立权威来源印证，否则进待确认。

### 3.4 未接入的渠道与原因（2026-11-20 复核）

| 渠道 | 结果 | 处置 |
| --- | --- | --- |
| Google News RSS | 当前网络不可达 | 移除适配器，仅保留 Bing |
| Gitee | 匿名 API 返回空/反爬 | 不接入 |
| Reddit | 网络不可达 | 不接入 |
| CSDN | 无 RSS 且域名在黑名单 | 不接入 |
| 知乎 | RSS 为空 | 不接入 |
| GitHub Trending | 页面抓取不稳定且无发布时间 | 不接入 |
| 机器之心 | 已无可解析 RSS | 不接入 |

### 3.5 垂直来源主题映射

`relevance.ts` 中的 `SOURCE_TOPICS` 让垂直来源天然命中主题（共同网 → 日本；HotACG / Anime Corner → 动漫），避免这些源因标题未出现关键词而被漏掉。

---

## 4. 采集与合规

所有对外请求必须经过 `src/server/net.ts` 的 `politeFetch`：

| 规则 | 实现 |
| --- | --- |
| 固定 UA | `HotPulseBot/2.1 (+https://github.com/hotpulse; contact: local)`，不伪装浏览器 |
| host 限频 | 每 host 最小间隔 1200ms，叠加随机抖动 |
| 全局并发 | 信号量上限 4 |
| 超时 | 12s |
| 重试 | 仅网络错误 / 429 / 5xx，最多 2 次，指数退避 |
| 方法 | 支持 `GET` / `POST`（掘金推荐流使用 POST） |
| robots.txt | 仅 HTML 抓取启用；RSS/API 视为订阅端点 |
| 熔断 | 同一源连续失败后 6 小时内不再请求，其他源不受影响 |
| 数据最小化 | 只取标题、链接、摘要、发布时间；正文仅对入选条目抓取 |

---

## 5. 质量门

### 5.1 基础过滤（`relevance.ts`）

- **时效**：默认只收最近 **72 小时**（`isRecent`）。
- **AI 相关性**：`AI_RELEVANCE_RE` 覆盖英文 AI 词（LLM、GPT、Agent、GPU 等，按词边界）与中文词（人工智能、大模型、智能体、算力、芯片、编程、提示词等）。
- **低质识别**：`looksLowQuality` 过滤招聘、课程、优惠、引流、公众号导流、标题过短等。
- **关键词匹配**：英文按词边界，中文按短语；支持少量近义词（如「动漫 → 动画/番剧/二次元」）。
- **黑名单域名**：百科、内容农场、SEO 站直接拒绝。

### 5.2 可信度计算（`quality.ts`）

```
规则分 = 层级基准分 + 多源加分（每个额外独立域名 +6，最多 +18）
        + 时效加分（≤24h +8，≤72h +4）+ 质量加分（非低质 +4）
最终分 = AI 分 > 0 ? AI 分 × 0.75 + 规则分 × 0.25 : 规则分
```

"独立来源"按不同域名统计，官方与权威媒体才计入 `trustedPublishers`。

### 5.3 判定结果

| 结果 | 条件（有 AI） | 条件（无 AI） |
| --- | --- | --- |
| `rejected` | 未命中关键词、AI 判假、AI 判无关；热点另需标题体现 AI 主题 | 同左（跳过 AI 相关条件） |
| `pending` | 价值分 < 70、可信度 < 65、搜索来源缺第二来源、域名未知 | 仅摘要命中且单来源、来源未知、社区单来源 |
| `verified` | 以上全部满足 | 官方一手；或标题命中且有 ≥ 2 个独立权威来源 |

- `pending` 不是丢弃：仍入库，前端需标注"待确认"，API 默认不返回。
- 交叉来源 `refs ≥ 2` 时最终热度 `min(100, score + 5)`。

### 5.4 数量限额（防止刷屏）

| 场景 | 限额 |
| --- | --- |
| 采集阶段每关键词 | 最多 12 条候选 |
| 关键词热点（新增关键词回扫） | 每个关键词最多 6 条已核验 + 4 条待确认 |
| 领域热点 | 候选池 480 条，按来源各取 15 条；领域内按官方 8 / 媒体 10 / 社区 6 / 其他 4 排序后取 24 条；每领域最多 8 条（已核验 ≤ 6，待确认 ≤ 4） |
| 已核验内容 | 不重复送审 |

---

## 6. AI 分析

| 项 | 当前实现 |
| --- | --- |
| 提供方 | OpenRouter |
| 模型 | `OPENROUTER_MODEL`，默认 `deepseek/deepseek-chat` |
| 开关 | 配置 `OPENROUTER_API_KEY` 后启用；`aiEnabled=false` 时全量走规则 |
| 信号判定输出 | `{ id, relevant, fake, fakeReason, score, reason }` |
| 热点判定输出 | `{ id, score, credibility, summary, tags, reason }` |
| 批大小 | 信号 8 条 / 批；热点 10 条 / 批 |
| 摘要 | 为入选条目生成全文摘要，写入 `Item.digest`，`digestAi=true` |
| 失败处理 | 单批失败只影响该批；全部批次失败时本轮记错误并降级 |
| 额度耗尽 | 429 后停止后续 AI 调用，规则排序兜底 |

降级矩阵：

| 情况 | 行为 |
| --- | --- |
| 未配置 Key | 规则排序，`aiChecked=false`，前端提示"规则排序" |
| 单批失败 | 该批规则排序，其余批正常 |
| 返回非法 JSON | 该批视为失败 |
| 额度耗尽（429） | 后续 AI 调用全部跳过，本轮整体降级 |

---

## 7. 去重与多源合并（`dedupe.ts`）

1. **URL 规范化**：统一 scheme/host、去 `www.`、删除跟踪参数（`utm_*`、`fbclid`、`gclid`、`spm`、`from`、`ref` 等）、丢弃 hash、参数排序、去末尾 `/`。
2. **标题指纹**：去 HTML 实体、去媒体后缀、转小写、去标点/空白/emoji。
3. **近似判重**：字符 bigram 集合的 Dice 系数 ≥ **0.82** 判定同一事件。
4. **合并策略**：主记录按 URL 有效性 → 来源权重 → 发布时间选择；`Item.id` 由规范化 URL 或标题指纹生成，跨轮次稳定。
5. **`refs`**：JSON 数组 `{source, sourceName, url}`，去重累计，长度即"来源数"。
6. **字段取值**：`summary` 取最长一条，`publishedAt` 取最早时间。

---

## 8. 数据模型（`prisma/schema.prisma`）

| 模型 | 关键字段 |
| --- | --- |
| `Keyword` | `id / word / domain / notify / createdAt` |
| `Item` | `source / sourceName / lang / title / url / summary / fingerprint / refs / metrics / content / digest / digestAi / publishedAt / fetchedAt` |
| `Signal` | `keywordId / keyword / domain / itemId / score / credibility / aiReason / aiChecked / notify / status / reason / createdAt` |
| `Hotspot` | `domain / itemId / summary / tags / score / credibility / sources / aiReason / aiChecked / status / reason / createdAt` |
| `Run` | `type / at / report(JSON)` |
| `Setting` | `key / value` |

说明：

- `metrics` 存互动数据（HN 点数/评论、GitHub stars/forks），每轮对已入库条目刷新。
- `status` 取值 `verified` / `pending`；`reason` 为规则判定原因，`aiReason` 为 AI 相关性理由。
- 数据库为 SQLite，默认 `prisma/dev.db`。

---

## 9. 摘要与正文（`enrich.ts` / `extract.ts`）

- **只对入选条目**（已通过质量门、准备入库的信号与热点）抓取正文，避免无意义请求。
- 正文抽取失败只记错误，不影响扫描主流程。
- `content` 保存正文节选，前端默认折叠，用户展开才看。
- `digest` 优先使用 AI 全文摘要；AI 不可用时取正文开头，`digestAi=false`。
- 邮件模板使用 `<details>` 折叠原文，不支持折叠的客户端会直接展开。

---

## 10. 通知

| 通道 | 行为 |
| --- | --- |
| SSE `/api/events` | 广播 `scan-start`、`scan`、`signals`、`hotspots`、`status` |
| 顶栏铃铛 | 显示"本轮新增热点"条数，点击可定位 |
| 邮件 | 仅在配置开启且存在已核验条目时发送；主题如 `[HOTPULSE] 本期 N 条已核验热点` |
| 关键词通知 | `Keyword.notify` 为 false 时该词的信号不发邮件 |

---

## 11. HTTP 接口（`src/server/routes/api.ts`）

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/api/state` | 一次性返回状态、设置、最近 100 条信号、120 条热点 |
| GET | `/api/health` | 健康检查 |
| GET | `/api/events` | SSE 实时事件 |
| POST | `/api/keywords` | 新增关键词（立即回扫） |
| PATCH | `/api/keywords/:id` | 修改关键词 |
| DELETE | `/api/keywords/:id` | 删除关键词 |
| POST | `/api/settings` | 保存领域、频率、邮件设置并重新排程 |
| POST | `/api/run` | 手动触发采集 / 热点 / 全部 |
| POST | `/api/test-email` | 发送测试邮件 |

注意：`/api/state` 只返回最近 100 条信号与 120 条热点，超出部分网页与 CLI 都不可见。

---

## 12. Agent Skill（`skills/hotpulse`）

| 文件 | 作用 |
| --- | --- |
| `SKILL.md` | 技能入口与行为约束（frontmatter 仅 `name` + `description`） |
| `scripts/hotpulse.mjs` | 零依赖 CLI：`doctor / status / scan / hotspots / signals / detail / keywords / add / update / remove / watch / digest / settings` |
| `scripts/install.mjs` | 复制到各工具技能目录（默认复制，`--link` 建链接，`--force` 覆盖） |
| `references/cli.md` | 全部命令与参数 |
| `references/api.md` | HTTP 接口与 SSE 事件 |
| `references/fields.md` | 字段含义 |
| `references/playbooks.md` | 常见工作流 |
| `assets/digest-template.md` | 日报模板 |

安装位置：项目级 `.trae/skills/hotpulse`；用户级已同步到 `.trae-cn`、`.trae`、`.claude`、`.agents`、`.codex`、`.codebuddy`、`.qoder-cn`、`.zcode`、`.workbuddy`、`.workbuddy-ai` 的 `skills/` 目录。修改源目录后需重新执行安装并加 `--force`。

---

## 13. 前端对应关系

| 页面 / 组件 | 职责 |
| --- | --- |
| `pages/RadarPage.tsx` | 热点流主页面 |
| `pages/KeywordsPage.tsx` | 监控词管理 |
| `pages/SearchPage.tsx` | 全量搜索 |
| `components/Feed.tsx` | 列表容器、分页、一键展开/复制 |
| `components/FeedItem.tsx` | 双时间、来源层级、互动数据、摘要与正文折叠、AI 理由 |
| `components/Topbar.tsx` | 铃铛"本轮新增"、扫描入口、设置 |
| `components/KeywordPanel.tsx` | 关键词增删改与回扫 |
| `components/SettingsDialog.tsx` | 领域、频率、邮件设置 |
| `api.ts` / `App.tsx` | `/api/state` 拉取 + SSE 增量更新 |

---

## 14. 实施状态与命令

| 步骤 | 状态 | 文件 |
| --- | --- | --- |
| 礼貌抓取层 | 完成 | `net.ts` |
| 去重与合并 | 完成 | `dedupe.ts` |
| 多源适配器 | 完成（35 源） | `sources.ts` |
| 基础质量规则 | 完成 | `relevance.ts` |
| 判定与可信度 | 完成 | `quality.ts` |
| AI 判定与摘要 | 完成（当前额度受限） | `ai.ts` |
| 正文与摘要增强 | 完成 | `enrich.ts`、`extract.ts` |
| 调度与限额 | 完成 | `scheduler.ts` |
| 数据读写 | 完成 | `store.ts`、`db.ts` |
| 通知 | 完成 | `notify.ts` |
| HTTP 接口 | 完成 | `routes/api.ts` |
| Agent Skill | 完成 | `skills/hotpulse/**` |

验证命令：

```powershell
npm run typecheck
npm run lint
npm run build
npm start          # 或 npm run dev
```

---

## 15. 已知限制

1. **AI 额度**：OpenRouter 返回 429 时 `aiEnabled=false`，只输出规则分，`aiReason` 为空、`digestAi=false`。
2. **来源可得性**：Google News、Reddit 等在当前网络不可达；Gitee、知乎、CSDN、GitHub Trending 已评估但不接入（见 3.4）。
3. **Product Hunt**：条目多为标题 + 链接，信息量不足，通常停留在待确认层。
4. **接口上限**：`/api/state` 固定 100 条信号、120 条热点，历史数据需直接查库。
5. **关键词长度**：最长 40 字符，重复添加会被拒绝。
6. **技能副本**：用户级安装为复制，更新 `skills/hotpulse` 后需重新同步。
