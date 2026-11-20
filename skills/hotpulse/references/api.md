# HTTP 接口参考

服务地址默认 `http://localhost:8787`。所有请求与响应均为 JSON（SSE 除外）。
除 `GET` 外，请求头需带 `Content-Type: application/json`。

## 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/state` | 全量状态：设置、关键词、信号、热点、运行记录、统计 |
| GET | `/api/health` | 健康检查：是否忙碌、下次任务时间、AI 是否可用 |
| GET | `/api/events` | SSE 实时事件流 |
| POST | `/api/keywords` | 新增关键词并立即回扫 |
| PATCH | `/api/keywords/:id` | 修改关键词分类或通知开关 |
| DELETE | `/api/keywords/:id` | 删除关键词 |
| POST | `/api/settings` | 保存领域、采集频率、邮件设置 |
| POST | `/api/run` | 手动触发扫描 |
| POST | `/api/test-email` | 测试邮件通道 |

## GET /api/state

返回结构：

```json
{
  "settings": {
    "domains": ["AI 编程", "大模型", "AI 工具"],
    "collectIntervalMin": 15,
    "hotspotIntervalMin": 30,
    "email": { "enabled": false, "to": "", "host": "", "port": 465, "secure": true, "user": "", "pass": "" }
  },
  "keywords": [{ "id": "kw_x", "word": "Gemini", "domain": "大模型", "notify": true, "createdAt": "..." }],
  "signals": [],
  "hotspots": [],
  "runs": [],
  "status": {
    "busy": false,
    "lastCollectAt": "...",
    "nextCollectAt": "...",
    "lastHotspotAt": "...",
    "nextHotspotAt": "...",
    "aiEnabled": true,
    "model": "deepseek/deepseek-chat",
    "sseClients": 1
  },
  "stats": { "items": 1200, "signals": 400, "hotspots": 500 }
}
```

注意：

- `signals` 最多返回最近 100 条，`hotspots` 最多最近 120 条，`runs` 最多 8 条。
- 邮件密码会脱敏为 `******`。
- 信号与热点都带 `status`（`verified` / `pending`），默认展示策略由调用方决定。

## GET /api/health

```json
{
  "ok": true,
  "busy": false,
  "lastCollectAt": "...",
  "nextCollectAt": "...",
  "lastHotspotAt": "...",
  "nextHotspotAt": "...",
  "aiEnabled": true,
  "model": "...",
  "sseClients": 0,
  "time": "..."
}
```

## POST /api/run

请求体：

```json
{ "type": "collect" }
```

`type` 支持 `collect`、`hotspot`、`all`，缺省为 `collect`。
接口会**等待任务完成**后返回运行报告：

```json
{
  "ok": true,
  "report": {
    "type": "collect",
    "at": "...",
    "fetched": 300,
    "fresh": 20,
    "matched": 8,
    "signals": 3,
    "pending": 5,
    "filtered": 2,
    "emailSent": false,
    "aiUsed": true,
    "errors": []
  }
}
```

如果已有任务在执行，返回的报告包含 `"skipped": true` 和 `reason`。

## 关键词

新增：

```json
POST /api/keywords
{ "word": "Sora 3", "domain": "AI 工具", "notify": true }
```

返回 `{ ok, keyword, backfill }`，`backfill.matched` 是立即回扫命中的条数。
重复关键词返回 409；空关键词或超过 40 字符返回 400。

修改：

```json
PATCH /api/keywords/:id
{ "domain": "大模型", "notify": false }
```

删除：

```http
DELETE /api/keywords/:id
```

## 设置

```json
POST /api/settings
{
  "domains": ["AI 编程", "大模型", "AI 工具"],
  "collectIntervalMin": 15,
  "hotspotIntervalMin": 30,
  "email": { "enabled": false, "to": "", "host": "", "port": 465, "secure": true, "user": "", "pass": "" }
}
```

- 采集间隔限制 3-180 分钟，热点间隔限制 5-360 分钟。
- 领域最多 5 个。
- 密码传 `******` 或省略表示保持原值。
- 保存后会立即重排定时任务。

## 测试邮件

```http
POST /api/test-email
{ "to": "you@example.com" }
```

成功返回 `{ ok: true }`，失败返回 400 与 `error`。

## SSE

```http
GET /api/events
Accept: text/event-stream
```

事件类型：

| 事件 | 数据 |
| --- | --- |
| `status` | 调度器状态 |
| `scan-start` | `{ type: 'collect' \| 'hotspot' }` |
| `signals` | 新创建的信号数组 |
| `hotspots` | 新创建的热点数组 |
| `scan` | `{ report, status }` |

示例（PowerShell）：

```powershell
curl.exe -N http://localhost:8787/api/events
```

## 错误格式

```json
{ "error": "人类可读的原因" }
```

常见状态码：400 参数错误、404 资源不存在、409 关键词重复。
