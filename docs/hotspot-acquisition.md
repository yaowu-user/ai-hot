# 热点内容获取：需求与方案

> 版本：1.0 · 日期：2026-11-19
> 适用模块：`src/server/sources.ts`、`src/server/ai.ts`、`src/server/scheduler.ts`、Prisma 数据模型、热点流前端
> 调研方式：Firecrawl MCP 检索 + Context7 MCP 文档查询（结论与链接见第 11 节）

---

## 1. 背景与目标

当前热点来源只有 6 个固定源（HN / GitHub / arXiv / 量子位 / 极客公园 / 雷锋网），存在三个问题：

1. **渠道不全面**：缺少搜索引擎入口，覆盖不到大量只在新闻搜索里出现的事件。
2. **没有真正的跨源合并**：`Item.id = hash(source|url|title)`，同一篇报道被多个源收录时会重复入库，无法形成"多源印证"。
3. **可信度不可量化**：AI 只输出热度分，无法区分"官方一手发布"与"营销号搬运"。

目标：在不接入付费 API、不依赖平台密钥的前提下，建立一个**多渠道、可限频、可去重、可 AI 校验**的热点采集链路。

---

## 2. 需求清单

### 2.1 功能性需求

| 编号 | 需求 | 说明 |
| --- | --- | --- |
| F1 | 多源聚合 | 至少覆盖：官方/一线媒体 RSS、中文科技媒体 RSS、社区热度、学术预印本、搜索引擎新闻结果（Google News / Bing News 的 RSS 输出） |
| F2 | 无 API 搜索入口 | 使用搜索引擎公开的 RSS 输出作为"网络搜索"，不申请任何 API Key |
| F3 | HTML 页面抓取 | 对没有稳定 RSS 的站点，用 Cheerio 解析列表页/文章页作为补充与兜底 |
| F4 | 礼貌抓取 | 按 host 限频、并发上限、超时、重试退避、固定 UA、遵守 robots.txt |
| F5 | 去重 | URL 规范化 + 标题指纹 + 近似标题相似度，三路去重 |
| F6 | 跨源合并 | 同一事件的多源报道合并为一条 Item，记录全部来源引用（`refs`） |
| F7 | AI 校验 | AI 输出热度分、摘要、标签、**可信度分**；低可信度不入榜 |
| F8 | 降级可用 | AI 不可用时按"来源权重 + 时效 + 交叉源数"规则排序，链路不断 |
| F9 | 可观测 | 每轮采集记录每个源的抓取结果/错误，前端与 API 可见 |

### 2.2 非功能性需求

| 编号 | 需求 | 指标 |
| --- | --- | --- |
| N1 | 频率 | 同一 host 请求间隔 ≥ 1.2s（带 ±30% 抖动）；全局并发 ≤ 4；单源超时 12s |
| N2 | 合规 | 仅抓取公开、无需登录的页面；不绕过验证码/反爬；robots 禁止的路径不抓 |
| N3 | 配额 | AI 每批 8/10 条，单轮热点判定 ≤ 5 个领域 × 1 批，避免打爆免费额度 |
| N4 | 稳定性 | 单源失败不影响整轮；连续失败仅记录错误 |
| N5 | 性能 | 单轮全量采集在 90s 内完成（受限于限频，允许串行排队） |

### 2.3 验收标准

1. 一轮采集中至少 8 个源返回数据，`RunReport.errors` 中每个失败源都有明确原因。
2. 同一篇文章同时出现在 Google News 与源站 RSS 时，数据库中只有 1 条 Item，且 `refs` 长度 ≥ 2。
3. 抓取日志显示任意 host 相邻请求间隔 ≥ 1s；robots 禁止路径被跳过。
4. 热点条目展示"可信度"与"来源数"；可信度 < 55 的候选不入库。
5. 断开 AI Key 后仍可产生热点（降级模式），且前端标注"规则排序"。
6. `npm run typecheck`、`npm run lint`、`npm run build` 全部通过。

---

## 3. 信息源体系

### 3.1 分层与可信度权重

| 层级 | 说明 | 权重区间 | 示例 |
| --- | --- | --- | --- |
| L1 官方/一手 | 厂商官方博客、官方公告 | 90-100 | OpenAI News、Google DeepMind Blog |
| L2 一线媒体 | 有编辑审核机制的科技媒体 | 72-85 | TechCrunch、The Verge、Ars Technica、MIT Technology Review、量子位、爱范儿、钛媒体 |
| L3 社区/学术 | 社区热度与预印本，需交叉验证 | 60-72 | Hacker News、GitHub Trending、arXiv |
| L4 聚合搜索 | 覆盖面最广，但含转载/低质内容 | 55-68 | Google News RSS、Bing News RSS |

权重用于：AI 不可用时的降级排序、AI 提示词中的先验信息、跨源合并时选择主记录。

### 3.2 渠道清单

| key | 名称 | 类型 | 语言 | URL 模板 | 层级 |
| --- | --- | --- | --- | --- | --- |
| `google_news` | Google News 搜索 | 搜索 RSS | zh | `https://news.google.com/rss/search?q={q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans` | L4 |
| `bing_news` | Bing News 搜索 | 搜索 RSS | zh | `https://www.bing.com/news/search?q={q}&format=rss&setlang=zh-CN` | L4 |
| `openai` | OpenAI News | RSS | en | `https://openai.com/news/rss.xml` | L1 |
| `deepmind` | Google DeepMind Blog | RSS | en | `https://deepmind.google/blog/rss.xml` | L1 |
| `techcrunch` | TechCrunch AI | RSS | en | `https://techcrunch.com/category/artificial-intelligence/feed/` | L2 |
| `verge_ai` | The Verge AI | RSS | en | `https://www.theverge.com/rss/ai-artificial-intelligence/index.xml` | L2 |
| `arstechnica` | Ars Technica | RSS | en | `https://feeds.arstechnica.com/arstechnica/technology-lab` | L2 |
| `mit_tr` | MIT Tech Review | RSS | en | `https://www.technologyreview.com/feed/` | L2 |
| `ifanr` | 爱范儿 | RSS | zh | `https://www.ifanr.com/feed` | L2 |
| `tmtpost` | 钛媒体 | RSS | zh | `https://www.tmtpost.com/rss.xml` | L2 |
| `qbitai` | 量子位 | RSS | zh | `https://www.qbitai.com/feed` | L2 |
| `geekpark` | 极客公园 | RSS | zh | `https://www.geekpark.net/rss` | L2 |
| `leiphone` | 雷锋网 | RSS | zh | `https://www.leiphone.com/feed` | L2 |
| `hn` | Hacker News | JSON API | en | `https://hacker-news.firebaseio.com/v0/` | L3 |
| `github` | GitHub Search | JSON API | en | `https://api.github.com/search/repositories` | L3 |
| `arxiv` | arXiv | Atom API | en | `https://export.arxiv.org/api/query` | L3 |
| `html:*` | HTML 列表兜底 | HTML | - | 站点列表页 + Cheerio 选择器 | L2/L3 |

> `google_news` / `bing_news` 的查询词为设置中的领域（`settings.domains`），自动 URL 编码；每个领域取前 15 条，避免总量失控。
> HTML 兜底源仅在其 RSS 连续失败时启用，选择器集中在 `HTML_SOURCES` 中维护。

### 3.3 为什么用"搜索 RSS"而不是爬搜索结果页

- Google/Bing 的搜索结果页依赖 JS 渲染、有验证码与频控，直接爬取既不稳定也不礼貌。
- 两家提供的 RSS 输出是**公开、无需密钥、为订阅设计**的端点，语义等价于"网络搜索"，且解析成本低。
- 结论：搜索入口一律走 RSS；HTML 抓取只用于"没有 feed 的正常内容页"。

### 3.4 渠道可用性实测（2026-11-19，本地网络）

| 渠道 | 结果 | 处置 |
| --- | --- | --- |
| 11 个 RSS（OpenAI / DeepMind / TechCrunch / The Verge / Ars Technica / MIT TR / 量子位 / 极客公园 / 雷锋网 / 爱范儿 / 钛媒体） | 200 且为合法 RSS | 启用 |
| Solidot 首页 HTML | 200，`.bg_htit h2 a[href*="/story?sid="]` 可解析，robots 允许 | 作为 HTML 抓取源启用 |
| HN Firebase / GitHub Search / arXiv Atom | 200 | 启用 |
| Google News RSS | 连接失败（当前网络不可达） | 保留适配器，连续失败 2 次后熔断 6 小时 |
| Bing News RSS | 被重定向到门户首页，非 RSS | 同上，熔断 + 明确报错 |
| Bing 网页搜索 `cn.bing.com/search` | 可解析，但 robots.txt 明确 `Disallow: /search` | **不抓取** |
| 百度新闻搜索 | 跳转验证码页 | 不抓取 |
| 搜狗新闻搜索 | 验证码 + robots 禁止 | 不抓取 |
| 机器之心 `https://www.jiqizhixin.com/rss` | 返回 SPA HTML，已无 RSS | 移除，替换为爱范儿/钛媒体 |

> 源熔断：同一源连续失败 2 次后 6 小时内不再请求，错误仍会记录在 `RunReport.errors`，避免每轮都撞不可达地址。

---

## 4. 无 API 抓取策略

按优先级依次降级：

1. **公开 RSS/Atom**（首选）：`rss-parser` 解析，字段缺失时用 `contentSnippet`/`summary` 兜底。
2. **搜索 RSS**（补充）：同一套解析器，额外从标题 `"标题 - 媒体名"` 中提取媒体名作为 `sourceName`。
3. **HTML 列表页**（兜底）：`fetch` 取 HTML → Cheerio 选择器提取 `{title, url}` → 再按需抓文章页提取 `og:description`。
4. **失败即记录**：不重试超过 2 次，不递归翻页（只取列表首页）。

---

## 5. 礼貌抓取与合规

实现于 `src/server/net.ts`，所有对外请求必须经过它。

| 规则 | 实现 |
| --- | --- |
| 固定 User-Agent | `HotPulseBot/2.1 (+https://github.com/hotpulse; contact: local)`，不伪装浏览器 |
| host 限频 | 每 host 记录 `lastAt`，最小间隔 1200ms，叠加 0-30% 随机抖动 |
| 全局并发 | 简单信号量，上限 4 |
| 超时 | `AbortSignal.timeout(12000)` |
| 重试 | 仅对网络错误/429/5xx 重试，最多 2 次，退避 800ms × 2^n + 抖动 |
| robots.txt | 仅对 HTML 页面抓取启用；RSS/官方 API 视为订阅端点不检查 |
| robots 语义（RFC 9309） | 最长匹配优先，平局允许 Allow；4xx → 允许；5xx/网络失败 → 视为全站禁止；结果缓存 24h |
| Crawl-delay | 若 robots 声明且大于 1.2s，则使用 robots 的值作为该 host 最小间隔 |
| 数据最小化 | 只取标题、链接、摘要、发布时间，不抓全文、不存图片 |

---

## 6. 多源聚合与去重

### 6.1 URL 规范化

`canonicalUrl(url)`：

1. 统一小写 scheme/host，去掉 `www.` 前缀；
2. 删除跟踪参数：`utm_*`、`fbclid`、`gclid`、`spm`、`from`、`ref`、`source`、`share_*`；
3. 丢弃 hash；
4. 其余 query 参数按 key 排序后重新拼接；
5. 去掉末尾 `/`（根路径除外）。

Google News 的文章链接是跳转型不透明 ID，无法在不额外请求的前提下还原真实地址，因此这类条目**只参与标题指纹去重**，不参与 URL 去重。

### 6.2 标题指纹与近似判重

- `titleFingerprint`：去 HTML 实体 → 去媒体后缀（` - 媒体名`、`｜xxx`、`| xxx`）→ 转小写 → 去标点/空白/emoji。
- 精确指纹相同 → 判定重复。
- 近似判重：对指纹做字符 bigram 集合，计算 Dice 系数，`≥ 0.82` 判定为同一事件（参考 SimHash 思路的轻量替代，候选量级仅数百条/轮，无需 64-bit 指纹索引）。

### 6.3 合并策略

- 主记录选择：URL 等级（有真实 URL 优先）→ 来源权重高者 → 发布时间早者。
- `Item.id = hash(canonicalUrl || titleFingerprint)`，保证跨轮次稳定。
- `Item.refs`：JSON 数组，元素 `{source, sourceName, url}`，去重后累计，长度即"来源数"。
- `summary` 取最长的一条；`publishedAt` 取最早时间。

### 6.4 跨源印证的意义

`refs.length ≥ 2` 是 AI 可信度的重要证据：独立媒体重复报道同一事件，比单一来源更可信。该数值会作为 AI 输入的一部分，也在降级排序中加分。

---

## 7. AI 分析与人机校验

### 7.1 关键词信号（保持现有语义，增加来源先验）

输入补充 `source` 层级权重；输出仍为 `{id, relevant, fake, fakeReason, score}`。

### 7.2 热点判定（新增可信度）

输入字段：`id/title/summary/source/time/sources`（`sources` 为交叉来源数与来源名列表）。

输出：

```json
[{ "id": "…", "score": 88, "credibility": 86, "summary": "一句话热点", "tags": ["大模型", "开源"] }]
```

- `credibility`（0-100）考量：来源层级、是否多源印证、是否为官方一手、是否存在标题党/传闻措辞。
- 入库门槛：`score ≥ 60` 且 `credibility ≥ 55`；`credibility < 55` 的候选丢弃并计入 `RunReport`。
- 交叉源加分：`refs ≥ 2` 时最终热度 `min(100, score + 5)`。

### 7.3 降级策略

| 情况 | 行为 |
| --- | --- |
| 未配置 AI Key | 规则排序：来源权重 + 时效衰减 + 交叉源加分；`aiChecked=false` |
| AI 单批失败 | 该批走规则排序，其他批不受影响 |
| AI 返回非法 JSON | 视为该批失败 |
| 免费额度耗尽（429） | 停止本轮后续 AI 调用，全部降级 |

### 7.4 配额控制

- 关键词判定：每关键词最多 12 条，批 8。
- 热点判定：每轮最多 5 个领域，每领域最多 18 条，批 10。
- 已入榜内容不再重复送审（沿用现有 `hotspotItemIds` 逻辑）。

---

## 8. 数据模型变更

```prisma
model Item {
  // …原有字段
  fingerprint String @default("")   // 标题指纹
  refs        String @default("[]") // JSON: [{source,sourceName,url}]
}

model Hotspot {
  // …原有字段
  credibility Int     @default(0)  // AI 可信度 0-100
  sources     Int     @default(1)  // 交叉来源数
  aiChecked   Boolean @default(false)
}
```

- `src/shared/types.ts` 同步新增 `SourceRef`、`Item.fingerprint/refs`、`Hotspot.credibility/sources/aiChecked`。
- 迁移：`prisma migrate dev --name hotspot_credibility`；旧数据由 default 值补齐，无需回填。
- `store.ts` 负责 `refs` 的 JSON 序列化/反序列化，与现有 `tags` 处理方式一致。

---

## 9. 失败与降级矩阵

| 场景 | 表现 | 处理 |
| --- | --- | --- |
| 某 RSS 404/超时 | 该源无数据 | 记录 `errors`，其余源继续 |
| robots 5xx | 禁止抓取该站 HTML | 跳过 HTML 源，RSS 不受影响 |
| 搜索引擎限流 | 429 | 指数退避 2 次后放弃该源 |
| 标题近似但实为不同事件 | 误合并 | 阈值 0.82 + 要求长度相近（±40%），降低误判 |
| AI 不可用 | 无摘要/可信度 | 规则排序 + `aiChecked=false`，前端标注 |
| 数据库唯一冲突 | `createMany` 报错 | 按 id 先去重后再插入 |

---

## 10. 实施步骤

1. 新增 `src/server/net.ts`：限频、并发、重试、robots（含 24h 缓存）。
2. 新增 `src/server/dedupe.ts`：URL 规范化、标题指纹、近似判重、合并。
3. 重写 `src/server/sources.ts`：统一适配器注册表（api / rss / search / html），带层级权重；`collectAll` 返回合并后的 Item。
4. 更新 Prisma 模型并迁移；同步 `types.ts`、`store.ts`。
5. 升级 `ai.ts`：热点输出增加 `credibility`，输入增加来源证据。
6. 升级 `scheduler.ts`：可信度门槛、交叉源加分、降级排序使用层级权重。
7. 前端 `Feed.tsx` 展示可信度与来源数；邮件模板同步。
8. 校验：typecheck / lint / build / 真实抓取一轮。

---

## 11. MCP 调研结论与引用（2026-11-19）

| 结论 | 来源 |
| --- | --- |
| 抓取前应先读 robots.txt；限频建议同域 ≤ 1 req/s（大体量站点 2-3s 更稳）；429 指数退避；使用真实 UA | [Web Scraping Without Getting Blocked](https://zackproser.com/blog/web-scraping-without-getting-blocked) |
| robots.txt 应按 RFC 9309 解析：最长匹配优先、平局允许 Allow、4xx 允许、5xx/网络失败视为全禁、缓存 24h；Crawl-delay 作为礼貌延迟单独执行 | [ScrapingBee · Web Scraping Best Practices 2026](https://www.scrapingbee.com/blog/web-scraping-best-practices/) |
| 静态页优先 `fetch` + Cheerio；解析要防御式、逐条校验、失败可见 | [Context.dev · Web Scraping with Node.js 2026](https://www.context.dev/blog/web-scraping-with-node) |
| Cheerio 最新 API：`cheerio.load()` / `$.extract()`，`href` 可基于文档 URL 解析为绝对地址 | Context7 `/cheeriojs/cheerio`（v1.2.0） |
| Google News RSS 搜索格式：`https://news.google.com/rss/search?q=<q>&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`，支持 `when:1d`、`site:`、精确短语，单次最多 100 条 | [cloro.dev · Google News RSS](https://cloro.dev/blog/google-news-rss/)、[WP RSS Aggregator 2026](https://www.wprssaggregator.com/google-news-rss-feed/) |
| Bing News RSS 格式：`https://www.bing.com/news/search?q=<q>&format=rss`（官方问答确认） | [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/2343925/bing-news-search-exploratory-rss-view) |
| 近似重复检测可用 SimHash 64-bit 指纹 + Hamming 距离；小规模候选可用指纹/相似度直接比较 | [Detecting Near-Duplicates for Web Crawling (WWW 2007)](https://archives.iw3c2.org/www2007/papers/paper215.pdf) |

> 说明：Context7 中 `robots-parser` 仅检索到 PHP 实现（`/vipnytt/robotstxtparser`），无可靠的 Node.js 维护版本，因此本项目自实现约 60 行的 RFC 9309 子集解析器，行为与上表结论一致。
