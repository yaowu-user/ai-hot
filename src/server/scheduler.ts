import * as store from './store.js';
import { collectAll, sourceWeight } from './sources.js';
import * as ai from './ai.js';
import * as notify from './notify.js';
import { id } from './ids.js';
import type { Hotspot, Item, Keyword, RunReport, SchedulerStatus, Signal } from '../shared/types.js';

const runtime = {
  busy: false,
  lastCollectAt: null as string | null,
  nextCollectAt: null as string | null,
  lastHotspotAt: null as string | null,
  nextHotspotAt: null as string | null
};

let timers: Record<string, NodeJS.Timeout> = {};

function matchKeyword(item: Item, word: string): boolean {
  const w = String(word || '').toLowerCase().trim();
  if (!w) return false;
  const hay = `${item.title} ${item.summary}`.toLowerCase();
  return hay.includes(w);
}

// 无 AI 时的降级策略：来源权重 + 时效 + 交叉来源加分，保证热点流始终可用
function fallbackHotspots(
  domain: string,
  items: Item[],
  limit = 6
): Array<{ id: string; score: number; credibility: number; summary: string; tags: string[] }> {
  const now = Date.now();
  return items
    .map((it) => {
      const ageH = Math.max(0, (now - Date.parse(it.publishedAt || '')) / 3600000);
      const recency = Number.isFinite(ageH) ? Math.max(0, 14 - Math.min(14, ageH / 2)) : 0;
      const cross = Math.min(4, Math.max(0, it.refs.length - 1)) * 2;
      const base = sourceWeight(it.source);
      const score = Math.min(100, Math.round(base + recency + cross));
      const credibility = Math.min(
        100,
        Math.round(base * 0.85 + recency * 0.5 + (it.refs.length > 1 ? 8 : 0))
      );
      return {
        id: it.id,
        score,
        credibility,
        summary: String(it.summary || '').slice(0, 60),
        tags: [domain]
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function status(): SchedulerStatus {
  return {
    busy: runtime.busy,
    lastCollectAt: runtime.lastCollectAt,
    nextCollectAt: runtime.nextCollectAt,
    lastHotspotAt: runtime.lastHotspotAt,
    nextHotspotAt: runtime.nextHotspotAt,
    aiEnabled: ai.enabled(),
    model: ai.model(),
    sseClients: notify.clientCount()
  };
}

function clearTimers(): void {
  for (const t of Object.values(timers)) clearInterval(t);
  timers = {};
}

export async function reschedule(): Promise<void> {
  clearTimers();
  const settings = await store.getSettings();
  const collectMs = Math.max(3, Number(settings.collectIntervalMin) || 15) * 60000;
  const hotMs = Math.max(5, Number(settings.hotspotIntervalMin) || 30) * 60000;

  runtime.nextCollectAt = new Date(Date.now() + collectMs).toISOString();
  runtime.nextHotspotAt = new Date(Date.now() + hotMs).toISOString();

  timers.collect = setInterval(() => {
    void runCollect();
    runtime.nextCollectAt = new Date(Date.now() + collectMs).toISOString();
    notify.broadcast('status', status());
  }, collectMs);

  timers.hotspot = setInterval(() => {
    void runHotspots();
    runtime.nextHotspotAt = new Date(Date.now() + hotMs).toISOString();
    notify.broadcast('status', status());
  }, hotMs);
}

// 主流程：抓取 -> 去重入库 -> 关键词匹配（AI 核验） -> 邮件/SSE 通知
export async function runCollect(): Promise<RunReport> {
  if (runtime.busy) return { type: 'collect', at: new Date().toISOString(), emailSent: false, aiUsed: false, errors: [], skipped: true, reason: '已有任务在执行' };
  runtime.busy = true;
  notify.broadcast('scan-start', { type: 'collect' });

  const report: RunReport = {
    type: 'collect',
    at: new Date().toISOString(),
    fetched: 0,
    fresh: 0,
    matched: 0,
    signals: 0,
    fakeBlocked: 0,
    emailSent: false,
    aiUsed: false,
    errors: []
  };

  try {
    const settings = await store.getSettings();
    const { items, errors } = await collectAll(settings.domains);
    report.fetched = items.length;
    report.errors.push(...errors);

    const known = await store.knownItemIds(items.map((i) => i.id));
    const fresh = items.filter((i) => !known.has(i.id));
    report.fresh = fresh.length;

    if (fresh.length) await store.insertItems(fresh);

    const keywords = await store.listKeywords();
    const created: Signal[] = [];
    let blocked = 0;

    for (const kw of keywords) {
      const candidates = fresh.filter((it) => matchKeyword(it, kw.word));
      report.matched = (report.matched || 0) + candidates.length;
      if (!candidates.length) continue;

      const picked = candidates.slice(0, 12);
      let verdicts: ai.SignalVerdict[] = [];
      if (ai.enabled()) {
        try {
          verdicts = await ai.judgeSignals(kw.word, picked);
          report.aiUsed = true;
        } catch (e) {
          report.errors.push(`AI 判定失败（${kw.word}）：${e instanceof Error ? e.message : e}`);
        }
      }

      const verdictMap = new Map(verdicts.map((v) => [v.id, v]));
      const existing = await store.signalKeysForKeyword(
        kw.id,
        picked.map((it) => it.id)
      );
      for (const it of picked) {
        const v = verdictMap.get(it.id);
        const relevant = v ? v.relevant : true; // AI 不可用时降级为字面匹配
        const fake = v ? v.fake : false;
        if (!relevant) continue;
        if (fake) {
          blocked += 1;
          continue;
        }
        if (existing.has(it.id)) continue;
        created.push({
          id: id('sig'),
          keywordId: kw.id,
          keyword: kw.word,
          domain: kw.domain,
          itemId: it.id,
          title: it.title,
          url: it.url,
          source: it.sourceName,
          lang: it.lang,
          score: v ? v.score : 60,
          aiChecked: Boolean(v),
          notify: kw.notify !== false,
          createdAt: new Date().toISOString()
        });
      }
    }

    report.signals = created.length;
    report.fakeBlocked = blocked;

    if (created.length) {
      await store.insertSignals(created);
      notify.broadcast('signals', created);

      const mailList = created.filter((s) => s.notify !== false);
      if (settings.email.enabled && settings.email.to && mailList.length) {
        try {
          await notify.sendMail({
            to: settings.email.to,
            subject: `[HOTPULSE] 捕获 ${mailList.length} 条新信号`,
            html: notify.renderSignalEmail(mailList),
            email: settings.email
          });
          report.emailSent = true;
        } catch (e) {
          report.errors.push(`邮件发送失败：${e instanceof Error ? e.message : e}`);
        }
      }
    }
  } catch (e) {
    report.errors.push(e instanceof Error ? e.message : String(e));
  } finally {
    runtime.lastCollectAt = new Date().toISOString();
    runtime.busy = false;
    await store.insertRun(report);
    notify.broadcast('scan', { report, status: status() });
  }

  return report;
}

// 新增关键词时立即回扫已抓取的内容，避免「刚添加却要等下一轮」
export async function backfillKeyword(
  keyword: Keyword,
  limit = 12
): Promise<{ matched: number; scanned: number }> {
  const recent = await store.recentItems(300);
  const candidates = recent.filter((it) => matchKeyword(it, keyword.word)).slice(0, limit);
  if (!candidates.length) return { matched: 0, scanned: 0 };

  let verdicts: ai.SignalVerdict[] = [];
  if (ai.enabled()) {
    try {
      verdicts = await ai.judgeSignals(keyword.word, candidates);
    } catch (e) {
      // AI 失败时降级为字面匹配，同时记录原因便于排查
      console.warn(
        `[HOTPULSE] 关键词「${keyword.word}」AI 判定失败：${e instanceof Error ? e.message : e}`
      );
    }
  }
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  const existing = await store.signalKeysForKeyword(
    keyword.id,
    candidates.map((it) => it.id)
  );
  const created: Signal[] = [];

  for (const it of candidates) {
    const v = byId.get(it.id);
    if (v && (!v.relevant || v.fake)) continue;
    if (existing.has(it.id)) continue;
    created.push({
      id: id('sig'),
      keywordId: keyword.id,
      keyword: keyword.word,
      domain: keyword.domain,
      itemId: it.id,
      title: it.title,
      url: it.url,
      source: it.sourceName,
      lang: it.lang,
      score: v ? v.score : 60,
      aiChecked: Boolean(v),
      notify: keyword.notify !== false,
      createdAt: new Date().toISOString()
    });
  }

  if (created.length) {
    await store.insertSignals(created);
    notify.broadcast('signals', created);

    // 新增关键词的回扫结果同样按「命中通知」发送邮件，避免用户关掉页面后收不到
    const settings = await store.getSettings();
    const mailList = created.filter((s) => s.notify !== false);
    if (settings.email.enabled && settings.email.to && mailList.length) {
      try {
        await notify.sendMail({
          to: settings.email.to,
          subject: `[HOTPULSE] 「${keyword.word}」回扫到 ${mailList.length} 条信号`,
          html: notify.renderSignalEmail(mailList),
          email: settings.email
        });
      } catch (e) {
        console.warn(
          `[HOTPULSE] 关键词「${keyword.word}」回扫邮件发送失败：${e instanceof Error ? e.message : e}`
        );
      }
    }
  }
  return { matched: created.length, scanned: candidates.length };
}

// 热点聚合：AI 从最近内容中挑选并打分，无 AI 时降级为规则排序
export async function runHotspots(): Promise<RunReport> {
  if (runtime.busy) return { type: 'hotspot', at: new Date().toISOString(), emailSent: false, aiUsed: false, errors: [], skipped: true, reason: '已有任务在执行' };

  const useAI = ai.enabled();
  runtime.busy = true;
  notify.broadcast('scan-start', { type: 'hotspot' });
  const report: RunReport = {
    type: 'hotspot',
    at: new Date().toISOString(),
    created: 0,
    aiUsed: useAI,
    emailSent: false,
    errors: []
  };

  try {
    const settings = await store.getSettings();
    // 关键词所属领域也纳入聚合：否则用户在「未分类」等自建领域下添加的关键词
    // 永远不会出现在热点流里，前端领域筛选会变成空列表
    const keywords = await store.listKeywords();
    const domains = Array.from(
      new Set([...settings.domains, ...keywords.map((k) => k.domain)].filter(Boolean))
    ).slice(0, 5);
    const recent = await store.hotspotCandidates(40);
    const added: Hotspot[] = [];
    const usedFallback = new Set<string>();

    for (const domain of domains) {
      const already = await store.hotspotItemIds(domain);
      // 已入过该领域热点的内容不再重复送审，省下免费模型的每日额度
      let candidates = recent.slice(0, 18).filter((i) => !already.has(i.id));
      if (!useAI) candidates = candidates.filter((i) => !usedFallback.has(i.id));
      if (!candidates.length) continue;

      let verdicts: ai.HotspotVerdict[] = [];
      let aiChecked = false;
      if (useAI) {
        try {
          verdicts = await ai.judgeHotspots(domain, candidates);
          aiChecked = verdicts.length > 0;
        } catch (e) {
          report.errors.push(`AI 热点判定失败（${domain}）：${e instanceof Error ? e.message : e}`);
          verdicts = fallbackHotspots(domain, candidates);
          report.aiUsed = false;
        }
      } else {
        verdicts = fallbackHotspots(domain, candidates);
        verdicts.forEach((v) => usedFallback.add(v.id));
      }

      const byId = new Map(candidates.map((i) => [i.id, i]));
      for (const v of verdicts.slice(0, 8)) {
        const it = byId.get(v.id);
        if (!it) continue;
        if (added.some((h) => h.itemId === it.id && h.domain === domain)) continue;
        // AI 校验时执行可信度门槛：传闻、标题党、单一不可信来源直接淘汰
        if (aiChecked && v.credibility > 0 && v.credibility < 55) continue;
        if (aiChecked && v.score < 60) continue;

        const crossSources = it.refs.length;
        added.push({
          id: id('hot'),
          domain,
          itemId: it.id,
          title: it.title,
          url: it.url,
          source: it.sourceName,
          lang: it.lang,
          summary: v.summary,
          tags: v.tags,
          score: Math.min(100, v.score + (crossSources >= 2 ? 5 : 0)),
          credibility: v.credibility,
          sources: crossSources,
          aiChecked,
          createdAt: new Date().toISOString()
        });
        if (added.filter((h) => h.domain === domain).length >= 6) break;
      }
    }

    if (added.length) {
      await store.insertHotspots(added);
      notify.broadcast('hotspots', added);

      if (settings.email.enabled && settings.email.to) {
        try {
          await notify.sendMail({
            to: settings.email.to,
            subject: `[HOTPULSE] 本期 ${added.length} 条新热点`,
            html: notify.renderHotspotEmail(added),
            email: settings.email
          });
          report.emailSent = true;
        } catch (e) {
          report.errors.push(`热点邮件发送失败：${e instanceof Error ? e.message : e}`);
        }
      }
    }
    report.created = added.length;
  } catch (e) {
    report.errors.push(e instanceof Error ? e.message : String(e));
  } finally {
    runtime.lastHotspotAt = new Date().toISOString();
    runtime.busy = false;
    await store.insertRun(report);
    notify.broadcast('scan', { report, status: status() });
  }

  return report;
}

export async function runAll() {
  const collect = await runCollect();
  const hotspot = await runHotspots();
  return { collect, hotspot };
}

export function start(): void {
  void reschedule();
  // 启动后稍等再跑首轮，避免拖慢服务启动
  setTimeout(() => {
    void runCollect();
  }, 5000);
}
