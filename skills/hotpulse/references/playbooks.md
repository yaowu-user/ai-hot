# Agent 工作流手册

以下场景都假设在项目根目录执行，服务地址为默认 `http://localhost:8787`。

## 场景 1：用户问「最近 AI 圈有什么热点」

```powershell
node skills/hotpulse/scripts/hotpulse.mjs doctor
node skills/hotpulse/scripts/hotpulse.mjs hotspots --limit 10 --since 48h
```

回答建议：

1. 先给 3-5 条最重要的，按 `score` 排序。
2. 每条包含：标题、一句话摘要、来源、发布时间、链接。
3. 如果 `doctor` 显示 AI 未启用，补一句「当前为规则排序」。
4. 有 `pending` 时单独说明「另有 N 条待确认」，不要混进主列表。

## 场景 2：用户要盯一个关键词

```powershell
node skills/hotpulse/scripts/hotpulse.mjs add "Sora 3" --domain "AI 工具"
node skills/hotpulse/scripts/hotpulse.mjs signals --keyword "Sora 3" --since 7d
```

说明：

- `add` 返回的 `backfill.matched` 是历史内容中立即命中的条数。
- 之后每轮定时采集都会自动匹配；需要邮件提醒时确认关键词的 `notify` 为 true。
- 添加前先检查 `keywords`，避免重复或覆盖用户已有配置。

## 场景 3：用户要「有新东西就告诉我」

```powershell
node skills/hotpulse/scripts/hotpulse.mjs watch --type both --interval 60
```

- 输出是 JSON Lines，每行一个新增的已核验条目。
- 适合在后台运行；把新条目及时转述给用户。
- 首次启动不会输出历史内容。
- 用户不需要时按 `Ctrl+C` 停止。

## 场景 4：生成每日简报或周报

```powershell
node skills/hotpulse/scripts/hotpulse.mjs digest --days 1 --limit 10 --out reports/ai-daily.md
node skills/hotpulse/scripts/hotpulse.mjs digest --days 7 --limit 15 --out reports/ai-weekly.md
```

- 文件生成后，把路径告诉用户，并给出 3-5 条要点。
- 周报可只保留 `score >= 80`：先 `hotspots --min-score 80 --since 7d` 预览。
- 不要伪造日报里没有的条目或数字。

## 场景 5：深读一条内容

```powershell
node skills/hotpulse/scripts/hotpulse.mjs detail <id>
```

- 优先使用 `digest`，其次 `summary`，最后才摘录 `content`。
- 引用 `refs` 说明「哪些来源也报道了」，但不要列出无关来源。
- `aiReason` 可用于解释相关性；为空时不要编造理由。

## 场景 6：服务异常

```powershell
node skills/hotpulse/scripts/hotpulse.mjs doctor
```

按 `hints` 处理：

- 连接失败：提示用户在项目根目录执行 `npm start`。
- 数据过旧：跑 `scan --type all`。
- 最近任务有错误：查看 `report.errors`，说明可能是外部源网络问题或反爬。
- AI 不可用：说明当前为规则排序，配置 `OPENROUTER_API_KEY` 后重启即可恢复。

## 回答风格约定

- 中文回答，先结论后细节。
- 每条内容都带来源和链接。
- 区分「已核验」和「待确认」。
- 不编造标题、摘要、分数和链接。
- 用户没问技术细节时，不要解释内部实现。
