# HOTPULSE · AI 热点雷达

一个自托管的 AI 热点监控面板：后台定时从 Hacker News、GitHub、掘金、arXiv 以及多个 RSS / HTML / 搜索引擎源抓取内容，按你设置的关键词和领域做去重、相关性过滤与 AI 核验，再由 AI 聚合出跨来源的「热点」。

前端用 React 实时展示信号流与热点流，新命中通过 SSE 即时推送，也能通过 SMTP 发邮件提醒。服务端与前端同进程运行，一条命令即可在本地跑起来。

## 功能特性

- 多源采集：Hacker News、GitHub、掘金、arXiv、Product Hunt、Lobsters、Solidot、OpenAI、Google DeepMind、36氪、IT之家、少数派等 20+ 信息源，外加 Bing 搜索
- 关键词监控：按领域分组管理关键词，支持逐词通知开关，新增关键词立即回扫历史内容
- 双流视图：信号流展示单条命中，热点流展示跨来源 AI 聚合后的事件
- AI 核验：由 OpenRouter 模型判定相关性与可信度，输出评分与理由；不可用时自动降级为规则打分
- AI 聚合：同主题的跨来源报道合并为一条热点，减少重复信息
- 正文增强：入选条目自动抓取原文并生成中文摘要
- 实时推送：SSE 推送新信号与热点，支持浏览器桌面通知
- 邮件预警：SMTP 发送已核验信号，按邮箱域名自动识别 SMTP 服务器（QQ / 163 / Gmail / Outlook 等）
- 定时调度：采集与聚合间隔可配置，也支持在面板内手动触发扫描
- 单进程部署：同一个 Express 进程同时提供 API 与前端静态页面

## 技术栈

### 前端

- React 19 + TypeScript + Vite 7
- Tailwind CSS 4 + lucide-react 图标 + motion 动效
- react-router-dom 路由，EventSource 接收实时推送

### 后端

- Node.js 20 + Express 5
- Prisma 6 + SQLite 持久化
- rss-parser + cheerio 抓取 RSS 与 HTML 页面
- nodemailer 发送邮件预警
- OpenRouter（OpenAI 兼容接口）负责相关性判定、热点聚合与摘要生成

## 快速开始

```bash
npm install
npm run db:migrate      # 初始化 SQLite 数据库
cp .env.example .env    # 按需填写 AI Key 与邮箱配置
npm run dev             # 同时启动 API(:8787) 与前端(:5173)
```

生产模式：

```bash
npm run build
npm start               # 访问 http://localhost:8787
```

## 环境变量

| 变量 | 说明 |
|-|-|
| `PORT` | 服务端口，默认 `8787` |
| `DATABASE_URL` | SQLite 连接串，默认 `file:./dev.db` |
| `OPENROUTER_API_KEY` | OpenRouter API Key，缺省时 AI 能力自动降级 |
| `OPENROUTER_MODEL` | 使用的模型名称 |
| `SMTP_HOST` / `SMTP_PORT` | 邮件服务器，留空时按收件邮箱域名推断 |
| `SMTP_USER` / `SMTP_PASS` | SMTP 账号与授权码 |
| `NOTIFY_EMAIL_TO` | 默认收件邮箱 |

邮箱配置也可以在面板「设置」中填写，保存在数据库里。

## 目录结构

```
src/
  client/     React 前端（页面、组件、状态）
  server/     Express API、采集器、AI 与调度
  shared/     前后端共用类型
prisma/       数据模型与 SQLite 数据库
```

## 部署

项目可作为单个 Node.js 20 服务部署（前端静态资源由 Express 同进程托管）。云端构建时需要：

- 构建命令依次执行 `prisma generate` 与 `npm run build`
- Prisma 的 `binaryTargets` 需包含目标运行环境（如 `debian-openssl-1.1.x` / `debian-openssl-3.0.x`）
- 运行入口 `node dist/server/index.js`，并设置 `DATABASE_URL` 指向可写路径
