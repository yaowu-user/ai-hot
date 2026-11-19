# HOTPULSE 项目全景说明（零基础版）

> 版本：2.1 · 更新日期：2026-11-19
> 适用对象：第一次接触这个项目、想快速看懂它的人
> 配套文档：[热点采集需求与方案](./hotspot-acquisition.md)

---

## 1. 这个项目是做什么的

HOTPULSE 是一个「AI 热点雷达」：

1. 定时从 15 个公开渠道抓取科技/AI 资讯；
2. 把同一件事的多篇报道合并成一条，去掉重复；
3. 用 AI 判断每条内容是否值得关注、是否可信；
4. 命中你设置的关键词时立刻提醒（网页实时推送 + 邮件）；
5. 把所有结果汇总成一个可视化面板（雷达图 + 信息流）。

它解决的核心问题是：**信息太多，人工刷不完；真假混杂，需要机器先筛一遍。**

---

## 2. 30 秒看懂系统

```text
浏览器（React 页面）
   │  ①打开页面 GET /api/state 拿全量数据
   │  ②长连接 GET /api/events 接收实时推送
   ▼
Express 服务（Node.js）
   ├─ 定时器：每 15 分钟采集、每 30 分钟评热点
   ├─ 采集：15 个数据源 → 礼貌抓取 → 去重合并
   ├─ AI：OpenRouter 模型打分 / 摘要 / 可信度
   ├─ 存储：Prisma → SQLite 数据库
   └─ 通知：SSE 推网页 + SMTP 发邮件
```

前后端在同一个项目里：开发时 Vite 跑 5173、后端跑 8787；生产时后端直接把前端构建产物一起提供，只需要 8787 一个端口。

---

## 3. 快速开始

```powershell
# 1. 安装依赖
npm install

# 2. 复制环境变量模板，按需填写
Copy-Item .env.example .env

# 3. 初始化数据库（首次）
npx prisma migrate dev

# 4. 开发模式（前后端同时启动，改代码自动刷新）
npm run dev

# 或：生产模式
npm run build
npm start
```

打开 http://localhost:8787 即可。默认已经有 3 个领域：`AI 编程`、`大模型`、`AI 工具`。

> Windows PowerShell 5 不支持 `&&`，多条命令请分开执行或用 `;`。

---

## 4. 技术栈详解

### 4.1 前端（用户看到的部分）

| 技术 | 版本 | 作用 | 小白解释 |
| --- | --- | --- | --- |
| React | 19 | 构建界面 | 把页面拆成一个个「组件」，数据变了自动更新界面 |
| React Router | 7 | 页面路由 | 让 `/signals` 和 `/hotspots` 显示不同内容但共用同一个页面框架 |
| Vite | 7 | 开发服务器 + 打包 | 开发时秒开、改代码热更新；上线前把代码压缩成静态文件 |
| TypeScript | 6 | 带类型的 JavaScript | 写错字段名会在编译时报错，而不是等到用户点击才崩 |
| CSS（原生） | - | 样式 | 深色雷达风格全部是手写 CSS，没有用 UI 框架 |

前端没有用 Redux 之类的状态库，`App.tsx` 用 `useState` 管理全局状态，通过 `api.ts` 调后端，通过 `EventSource` 接收实时消息。

### 4.2 后端（处理逻辑的部分）

| 技术 | 版本 | 作用 | 小白解释 |
| --- | --- | --- | --- |
| Node.js | 24 | JavaScript 运行环境 | 让 JS 能脱离浏览器在服务器上跑 |
| Express | 5 | Web 框架 | 定义 `/api/...` 这些网址由哪段代码处理 |
| TypeScript | 6 | 类型安全 | 同上 |
| tsx | 4 | 直接运行 TS | 开发时不用先编译，改完立刻生效 |
| rss-parser | 3 | 解析 RSS/Atom | 把新闻订阅的 XML 变成好用的对象 |
| cheerio | 1 | 解析 HTML | 像 jQuery 一样从网页里提取标题和链接 |
| nodemailer | 10 | 发邮件 | 通过 SMTP 把热点摘要发到邮箱 |

### 4.3 数据库（存数据的部分）

| 技术 | 版本 | 作用 | 小白解释 |
| --- | --- | --- | --- |
| Prisma | 6 | ORM | 用 TS 代码操作数据库，不用手写 SQL |
| SQLite | - | 数据库 | 一个文件就是一个数据库，零安装、适合本地/小规模 |
| Prisma Migrate | 6 | 迁移 | 改表结构时生成可重复执行的 SQL 记录 |

数据库文件在 `prisma/dev.db`，`DATABASE_URL="file:./dev.db"` 就是指向它。

### 4.4 AI

- 通过 **OpenRouter** 调用大模型，默认模型 `deepseek/deepseek-chat`，可换成任意 OpenRouter 支持的模型。
- 用途一：关键词信号判定（是否相关、是否造假、价值分）。
- 用途二：领域热点判定（热度分、中文摘要、标签、可信度）。
- 没有配置 Key 或调用失败时自动降级，用「来源权重 + 时效 + 多源印证」规则排序，功能不中断。

### 4.5 抓取与合规

| 技术/策略 | 作用 |
| --- | --- |
| RSS / Atom | 首选渠道，稳定、轻量、为订阅而设计 |
| 搜索引擎 RSS | 无 API Key 也能做「网络搜索」入口 |
| Cheerio HTML 抓取 | 给没有稳定 RSS 的站点兜底 |
| robots.txt 解析 | 遵守站点抓取规则，禁止路径不抓 |
| host 限频 + 抖动 | 同一站点请求间隔 ≥1.2 秒，避免给对方造成压力 |
| 并发上限 / 超时 / 重试退避 | 防止一个慢站点拖垮整轮采集 |
| 源熔断 | 同一源连续失败 2 次后暂停 6 小时 |

### 4.6 工程化

| 文件 | 作用 |
| --- | --- |
| `package.json` | 依赖清单 + 所有 npm 命令 |
| `tsconfig.json` | 前端/编辑器的 TS 规则（不产出文件，只做检查） |
| `tsconfig.server.json` | 服务端 TS 规则（编译到 `dist/`） |
| `vite.config.ts` | 前端根目录、构建输出、开发代理到 8787 |
| `eslint.config.js` | 代码规范检查（flat config） |
| `concurrently` | 一条命令同时启动前后端 |

---

## 5. 一次完整的数据流

以「定时采集」为例：

1. **定时器触发**：`scheduler.ts` 每 15 分钟调用 `runCollect()`。
2. **抓取**：`sources.ts` 并发调用 15 个源；每个请求都经过 `net.ts` 的限频、超时、重试、robots 检查。
3. **标准化**：每个源的结果统一成 `Item`（标题、链接、摘要、时间、来源）。
4. **去重合并**：`dedupe.ts` 先规范化 URL，再算标题指纹，再做近似标题比对；同一事件的多篇报道合并，`refs` 记录所有来源。
5. **入库**：`store.ts` 把新内容写进 SQLite，并按上限裁剪旧数据。
6. **关键词匹配**：包含关键词的内容送给 AI 核验；判定为假或无关的丢弃，通过的生成 `Signal`。
7. **通知**：`notify.ts` 通过 SSE 推给网页、通过 SMTP 发邮件。
8. **前端更新**：`App.tsx` 收到 SSE 事件后更新列表、雷达光点和统计数字。

热点流程同理，只是把「关键词匹配」换成「按领域筛选 + AI 打分 + 可信度门槛」。

---

## 6. 目录结构

```text
ai_hot/
├─ package.json                 项目清单与命令
├─ package-lock.json            依赖版本锁定
├─ tsconfig.json                前端 TS 配置
├─ tsconfig.server.json         服务端 TS 编译配置
├─ vite.config.ts               前端构建与开发代理
├─ eslint.config.js             代码检查规则
├─ .env.example                 环境变量模板（复制为 .env）
├─ .gitignore                   忽略规则
│
├─ prisma/
│  ├─ schema.prisma             数据库表结构定义
│  ├─ seed.ts                   把旧 data/store.json 导入数据库（幂等）
│  ├─ migrations/               迁移历史（init、hotspot_credibility）
│  └─ dev.db                    本地 SQLite 数据库（自动生成）
│
├─ data/
│  └─ store.json                旧版 JSON 数据，仅作为迁移来源
│
├─ src/
│  ├─ shared/
│  │  └─ types.ts               前后端共享的数据类型
│  │
│  ├─ server/                   后端
│  │  ├─ index.ts               服务入口：中间件、静态文件、启动调度器
│  │  ├─ env.ts                 读取根目录 .env
│  │  ├─ db.ts                  Prisma 客户端单例
│  │  ├─ ids.ts                 生成带前缀的唯一 ID
│  │  ├─ store.ts               数据访问层：读写/裁剪/统计
│  │  ├─ net.ts                 礼貌抓取：限频、并发、重试、robots
│  │  ├─ dedupe.ts              URL 规范化、标题指纹、跨源合并
│  │  ├─ sources.ts             15 个数据源的适配器与采集入口
│  │  ├─ ai.ts                  AI 判定与解析（含降级）
│  │  ├─ scheduler.ts           定时任务与业务流程编排
│  │  ├─ notify.ts              SSE 实时推送 + 邮件模板
│  │  └─ routes/
│  │     └─ api.ts              所有 /api 接口
│  │
│  └─ client/                   前端
│     ├─ index.html             HTML 模板
│     ├─ main.tsx               React 入口 + 路由
│     ├─ App.tsx                页面骨架、全局状态、SSE
│     ├─ api.ts                 对后端接口的封装
│     ├─ utils.ts               时间格式化、URL 安全等工具
│     ├─ styles.css             全部样式
│     └─ components/
│        ├─ Topbar.tsx          顶栏：统计、扫描、刷新、设置
│        ├─ Radar.tsx           Canvas 雷达动画
│        ├─ KeywordPanel.tsx    关键词增删与状态
│        ├─ Feed.tsx            信号流 / 热点流列表
│        ├─ SettingsDialog.tsx  领域、频率、邮件设置弹窗
│        └─ Toasts.tsx          页面角落提示
│
├─ docs/
│  ├─ hotspot-acquisition.md    热点采集需求与方案
│  └─ project-overview.md       本文
│
├─ skills/hotpulse/             可选的 Agent Skill（外部调用脚本）
├─ dist/                        构建产物（前端静态文件 + 编译后的服务端）
└─ node_modules/                依赖
```

---

## 7. 数据库里有什么

| 表 | 存什么 | 关键字段 |
| --- | --- | --- |
| `Keyword` | 你监控的关键词 | `word`、`domain`、`notify` |
| `Item` | 抓到的原始内容 | `title`、`url`、`summary`、`fingerprint`、`refs` |
| `Signal` | 命中关键词且通过 AI 核验的内容 | `keyword`、`fake`、`score` |
| `Hotspot` | 领域热点 | `domain`、`score`、`credibility`、`sources`、`aiChecked` |
| `Run` | 每次任务的运行报告 | `type`、`at`、`report` |
| `Setting` | 用户设置 | `key`、`value`（JSON） |

保留上限：内容 1200 条、信号 400 条、热点 500 条、运行记录 60 条，超出自动删除最旧的，避免数据库无限变大。

### 三个容易混淆的概念

- `Item`：抓到的「原材料」，去重后的每篇文章/项目。
- `Signal`：与你的关键词相关、并经过 AI 核验的「信号」。
- `Hotspot`：按领域汇总、带热度与可信度的「热点」。

---

## 8. 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 同时启动后端（tsx watch）和前端（Vite） |
| `npm run dev:server` | 只启动后端 |
| `npm run dev:web` | 只启动前端 |
| `npm run build` | 构建前端 + 编译服务端 |
| `npm start` | 运行构建后的服务（8787） |
| `npm run typecheck` | 前后端类型检查 |
| `npm run lint` | 代码规范检查 |
| `npm run db:migrate` | 创建/应用数据库迁移 |
| `npm run db:seed` | 导入旧数据 |
| `npm run db:studio` | 图形化查看数据库 |

---

## 9. 主要接口

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/state` | 一次性拿设置、关键词、信号、热点、运行记录、统计 |
| POST | `/api/keywords` | 新增关键词（并回扫已抓内容） |
| DELETE | `/api/keywords/:id` | 删除关键词 |
| POST | `/api/settings` | 保存领域、采集频率、邮件设置 |
| POST | `/api/run` | 手动触发 `collect` / `hotspot` / `all` |
| POST | `/api/test-email` | 测试邮件通道 |
| GET | `/api/health` | 健康检查（是否忙碌、下次任务时间、AI 是否可用） |
| GET | `/api/events` | SSE 实时事件流 |

---

## 10. 配置说明

`.env`（参考 `.env.example`）：

| 变量 | 是否必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `DATABASE_URL` | 是 | `file:./dev.db` | SQLite 文件位置 |
| `OPENROUTER_API_KEY` | 否 | 空 | 不填则 AI 功能降级 |
| `OPENROUTER_MODEL` | 否 | `deepseek/deepseek-chat` | 任意 OpenRouter 模型 |
| `PORT` | 否 | `8787` | 服务端口 |
| `SMTP_HOST/PORT/USER/PASS` | 否 | - | 邮件服务器，也可在页面设置里填 |
| `NOTIFY_EMAIL_TO` | 否 | - | 默认收件人 |

页面「设置」里的内容优先于 `.env`，因为用户可能在界面上改过。

---

## 11. 术语小抄

| 术语 | 一句话解释 |
| --- | --- |
| API | 程序之间约定好的通信接口，比如 `/api/state` |
| RSS / Atom | 网站提供的「新闻订阅文件」，机器容易解析 |
| SSE | 服务器单向实时推送，本项目用它把新信号推到网页 |
| ORM | 用代码操作数据库的工具，Prisma 就是 |
| 迁移（Migration） | 记录「表结构怎么改」的版本化 SQL |
| robots.txt | 网站告诉爬虫「哪些路径可以抓」的文件 |
| UA（User-Agent） | 请求方身份标识，本项目使用固定的 `HotPulseBot` |
| 限频 | 控制请求频率，避免给目标网站造成压力 |
| 去重 | 把同一事件的多篇报道合并成一条 |
| 指纹 | 由标题/URL 计算出的短字符串，用来快速判断是否重复 |
| 降级 | 主方案不可用时切换到保底方案，保证功能可用 |
| 熔断 | 某个源连续失败后暂时不再请求它 |

---

## 12. 常见问题

**Q：页面能打开，但没有新数据？**
看顶栏「下次扫描」时间，或点「立即扫描」。也可以在 `/api/health` 查看是否 `busy`。

**Q：提示 AI 未启用？**
`.env` 里没有 `OPENROUTER_API_KEY`，或 Key 失效。此时系统会降级为规则排序，不影响使用。

**Q：某些源一直报错？**
Google News / Bing News 在当前网络环境可能不可达，属于外部限制；连续失败后会自动熔断 6 小时，其他源不受影响。

**Q：想重置数据？**
停止服务后删除 `prisma/dev.db`，再执行 `npx prisma migrate dev`。注意这会清空所有数据。

**Q：端口 8787 被占用？**
改 `.env` 的 `PORT`，或结束占用进程。开发模式下 Vite 的代理目标也要同步修改 `vite.config.ts`。

**Q：为什么 Windows 下 `npm run dev` 报 `&&` 错误？**
PowerShell 5 不支持 `&&`，但项目脚本由 npm 调用，不受影响；如果你自己在终端串联命令，请分开执行。

---

## 13. 建议的阅读顺序

1. `package.json`：知道有哪些命令、装了哪些依赖。
2. `src/shared/types.ts`：先认识数据长什么样。
3. `src/server/index.ts` → `routes/api.ts`：知道请求怎么进来。
4. `src/server/scheduler.ts`：看业务流程主线。
5. `src/server/sources.ts` + `net.ts` + `dedupe.ts`：看数据怎么抓、怎么合并。
6. `src/server/ai.ts`：看 AI 怎么参与判断。
7. `src/client/App.tsx` → `components/Feed.tsx`：看界面怎么消费数据。

按这个顺序读，基本不会卡住。
