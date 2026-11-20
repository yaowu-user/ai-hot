import * as store from './store.js';
import { collectAll, searchKeyword } from './sources.js';
import * as ai from './ai.js';
import * as notify from './notify.js';
import { enrichSelection } from './enrich.js';
import { id } from './ids.js';
import { isRecent, looksLowQuality, matchInfo } from './relevance.js';
import { bestTrust, evaluateHotspot, evaluateKeywordHotspot, evaluateSignal } from './quality.js';
import type { Hotspot, Item, Keyword, RunReport, SchedulerStatus, Signal } from '../shared/types.js';

const runtime = {
  busy: false,
  lastCollectAt: null as string | null,
  nextCollectAt: null as string | null,
  lastHotspotAt: null as string | null,
  nextHotspotAt: null as string | null
};

let timers: Record<string, NodeJS.Timeout> = {};

/** 进入关键词/热点候选前的基础过滤：时效 + 低质文本 */
function candidateOk(item: Item): boolean {
  return isRecent(item.publishedAt) && !looksLowQuality(item.title, item.summary);
}

/** 给入选条目补正文与全文摘要；失败只记错误，不影响扫描主流程 */
async function enrichRows(
  items: Item[],
  rows: Array<Signal | Hotspot>,
  report: RunReport
): Promise<void> {
  if (!rows.length) return;
  try {
    await enrichSelection(items, rows);
  } catch (e) {
    report.errors.push(`正文抓取失败：${e instanceof Error ? e.message : e}`);
  }
}

/** 回扫流程没有 RunReport，失败只打日志 */
async function enrichForBackfill(
  items: Item[],
  rows: Array<Signal | Hotspot>,
  label: string
): Promise<void> {
  if (!rows.length) return;
  try {
    await enrichSelection(items, rows);
  } catch (e) {
    console.warn(`[HOTPULSE] 「${label}」正文抓取失败：${e instanceof Error ? e.message : e}`);
  }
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
    pending: 0,
    filtered: 0,
    emailSent: false,
    aiUsed: false,
    errors: []
  };

  try {
    const settings = await store.getSettings();
    // 关键词优先进入搜索引擎入口：用户盯什么，就搜什么
    const keywords = await store.listKeywords();
    const { items, errors } = await collectAll(
      settings.domains,
      keywords.map((k) => k.word)
    );
    report.fetched = items.length;
    report.errors.push(...errors);

    const known = await store.knownItemIds(items.map((i) => i.id));
    const fresh = items.filter((i) => !known.has(i.id));
    report.fresh = fresh.length;

    if (fresh.length) await store.insertItems(fresh);
    // HN 点数、GitHub stars 会变化，已入库条目也要刷新
    await store.refreshItemMetrics(items.filter((i) => known.has(i.id)));

    const created: Signal[] = [];
    let blocked = 0;
    let pending = 0;

    for (const kw of keywords) {
      const picked = fresh
        .filter((it) => candidateOk(it) && matchInfo(it, kw.word).matched)
        .slice(0, 12);
      report.matched = (report.matched || 0) + picked.length;
      if (!picked.length) continue;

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
      const states = await store.signalStatesForKeyword(
        kw.id,
        picked.map((it) => it.id)
      );

      for (const it of picked) {
        const v = verdictMap.get(it.id);
        const gate = evaluateSignal(it, kw.word, v);
        if (gate.status === 'rejected') {
          blocked += 1;
          continue;
        }

        const previous = states.get(it.id);
        if (previous === 'verified') continue;
        if (previous === 'pending' && gate.status === 'pending') continue;
        if (previous === 'pending' && gate.status === 'verified') {
          await store.deletePendingSignal(kw.id, it.id);
        }

        if (gate.status === 'pending') pending += 1;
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
          score: v ? v.score : Math.round(gate.credibility),
          credibility: Math.round(gate.credibility),
          aiReason: v?.reason || '',
          aiChecked: Boolean(v),
          notify: kw.notify !== false && gate.status === 'verified',
          status: gate.status,
          reason: gate.reason,
          createdAt: new Date().toISOString()
        });
      }
    }

    await enrichRows(fresh, created, report);

    const verified = created.filter((s) => s.status === 'verified');
    report.signals = verified.length;
    report.pending = pending;
    report.fakeBlocked = blocked;

    if (created.length) {
      await store.insertSignals(created);
      notify.broadcast('signals', created);

      const mailList = verified.filter((s) => s.notify !== false);
      if (settings.email.enabled && settings.email.to && mailList.length) {
        try {
          await notify.sendMail({
            to: settings.email.to,
            subject: `[HOTPULSE] 捕获 ${mailList.length} 条已核验信号`,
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
): Promise<{ matched: number; scanned: number; hotspots: number }> {
  // 先按关键词做一次外部检索，把常驻信息流之外的内容也带进来
  try {
    const found = await searchKeyword(keyword.word);
    if (found.items.length) {
      const known = await store.knownItemIds(found.items.map((i) => i.id));
      const fresh = found.items.filter((i) => !known.has(i.id));
      if (fresh.length) await store.insertItems(fresh);
    }
  } catch (e) {
    console.warn(
      `[HOTPULSE] 关键词「${keyword.word}」外部检索失败：${e instanceof Error ? e.message : e}`
    );
  }

  const recent = await store.recentItems(300);
  const candidates = recent
    .filter((it) => candidateOk(it) && matchInfo(it, keyword.word).matched)
    .slice(0, limit);
  if (!candidates.length) return { matched: 0, scanned: 0, hotspots: 0 };

  let verdicts: ai.SignalVerdict[] = [];
  if (ai.enabled()) {
    try {
      verdicts = await ai.judgeSignals(keyword.word, candidates);
    } catch (e) {
      // AI 失败时降级为规则判定，同时记录原因便于排查
      console.warn(
        `[HOTPULSE] 关键词「${keyword.word}」AI 判定失败：${e instanceof Error ? e.message : e}`
      );
    }
  }
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  const states = await store.signalStatesForKeyword(
    keyword.id,
    candidates.map((it) => it.id)
  );
  const created: Signal[] = [];

  for (const it of candidates) {
    const v = byId.get(it.id);
    const gate = evaluateSignal(it, keyword.word, v);
    if (gate.status === 'rejected') continue;

    const previous = states.get(it.id);
    if (previous === 'verified') continue;
    if (previous === 'pending' && gate.status === 'pending') continue;
    if (previous === 'pending' && gate.status === 'verified') {
      await store.deletePendingSignal(keyword.id, it.id);
    }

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
      score: v ? v.score : Math.round(gate.credibility),
      credibility: Math.round(gate.credibility),
      aiReason: v?.reason || '',
      aiChecked: Boolean(v),
      notify: keyword.notify !== false && gate.status === 'verified',
      status: gate.status,
      reason: gate.reason,
      createdAt: new Date().toISOString()
    });
  }

  if (created.length) {
    await enrichForBackfill(candidates, created, keyword.word);
    await store.insertSignals(created);
    notify.broadcast('signals', created);

    // 新增关键词的回扫结果同样按「命中通知」发送邮件，避免用户关掉页面后收不到
    const settings = await store.getSettings();
    const mailList = created.filter((s) => s.status === 'verified' && s.notify !== false);
    if (settings.email.enabled && settings.email.to && mailList.length) {
      try {
        await notify.sendMail({
          to: settings.email.to,
          subject: `[HOTPULSE] 「${keyword.word}」回扫到 ${mailList.length} 条已核验信号`,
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

  // 关键词热点：让用户添加词后立刻能在热点流看到对应内容
  const hotStates = await store.hotspotStates();
  const hot = await buildKeywordHotspots(keyword, candidates, hotStates, 8);
  if (hot.rows.length) {
    await enrichForBackfill(candidates, hot.rows, keyword.word);
    await store.insertHotspots(hot.rows);
    notify.broadcast('hotspots', hot.rows);
  }

  return {
    matched: created.length,
    scanned: candidates.length,
    hotspots: hot.rows.filter((h) => h.status === 'verified').length
  };
}

interface KeywordHotspots {
  rows: Hotspot[];
  filtered: number;
  aiUsed: boolean;
  errors: string[];
}

/**
 * 关键词热点：用户显式监控的主题优先。
 * 每个关键词最多产出 6 条已验证 + 4 条待确认，避免一次扫描刷屏。
 */
async function buildKeywordHotspots(
  keyword: Keyword,
  candidates: Item[],
  states: Map<string, string>,
  limit = 12
): Promise<KeywordHotspots> {
  const picked = candidates.slice(0, limit);
  if (!picked.length) return { rows: [], filtered: 0, aiUsed: false, errors: [] };

  let verdicts: ai.HotspotVerdict[] = [];
  let aiUsed = false;
  const errors: string[] = [];
  if (ai.enabled()) {
    try {
      verdicts = await ai.judgeHotspots(keyword.word, picked);
      aiUsed = true;
    } catch (e) {
      errors.push(
        `AI 热点判定失败（${keyword.word}）：${e instanceof Error ? e.message : e}`
      );
    }
  }

  const byId = new Map(verdicts.map((v) => [v.id, v]));
  const rows: Hotspot[] = [];
  let filtered = 0;
  let pending = 0;
  let verified = 0;

  for (const it of picked) {
    if (states.get(it.id) === 'verified') continue;

    const v = byId.get(it.id);
    const gate = evaluateKeywordHotspot(it, keyword.word, v);
    if (gate.status === 'rejected') {
      filtered += 1;
      continue;
    }

    const previous = states.get(it.id);
    if (previous === 'pending' && gate.status === 'pending') continue;
    if (previous === 'pending' && gate.status === 'verified') {
      await store.deletePendingHotspot(it.id);
      states.set(it.id, 'verified');
    }

    if (gate.status === 'pending') {
      if (pending >= 4) continue;
      pending += 1;
    } else {
      if (verified >= 6) continue;
      verified += 1;
    }

    const tags = Array.from(new Set([keyword.word, ...(v?.tags || [])])).slice(0, 4);
    rows.push({
      id: id('hot'),
      domain: keyword.domain,
      itemId: it.id,
      title: it.title,
      url: it.url,
      source: it.sourceName,
      lang: it.lang,
      summary: v ? v.summary : String(it.summary || '').slice(0, 80),
      tags,
      score: v ? Math.min(100, v.score + (it.refs.length >= 2 ? 5 : 0)) : Math.round(gate.credibility),
      credibility: gate.credibility,
      sources: it.refs.length,
      aiReason: v?.reason || '',
      aiChecked: Boolean(v),
      status: gate.status,
      reason: gate.reason,
      createdAt: new Date().toISOString()
    });
    states.set(it.id, gate.status);
  }

  return { rows, filtered, aiUsed, errors };
}

// 热点聚合：AI 从最近内容中挑选并打分；无 AI 时只放行官方一手或多源印证
export async function runHotspots(): Promise<RunReport> {
  if (runtime.busy) return { type: 'hotspot', at: new Date().toISOString(), emailSent: false, aiUsed: false, errors: [], skipped: true, reason: '已有任务在执行' };

  runtime.busy = true;
  notify.broadcast('scan-start', { type: 'hotspot' });
  const report: RunReport = {
    type: 'hotspot',
    at: new Date().toISOString(),
    created: 0,
    pending: 0,
    filtered: 0,
    aiUsed: false,
    emailSent: false,
    errors: []
  };

  try {
    const settings = await store.getSettings();
    const keywords = await store.listKeywords();
    // 每个来源最多取 15 条再合并，保证新接入来源不会因发布频率低而缺席
    const pool = (await store.hotspotCandidates(480)).filter(candidateOk);
    const states = await store.hotspotStates();
    const added: Hotspot[] = [];
    let filtered = 0;
    let aiCalls = 0;

    /* ① 关键词驱动：用户盯什么，就先产出什么 */
    if (keywords.length) {
      const assigned = new Map<string, Item[]>();
      for (const it of pool) {
        if (states.get(it.id) === 'verified') continue;
        let best: Keyword | null = null;
        let bestScore = -1;
        for (const kw of keywords) {
          const match = matchInfo(it, kw.word);
          if (!match.matched) continue;
          // 标题命中优先，其次匹配更长的关键词（更具体）
          const score = kw.word.length + (match.titleHit ? 100 : 0);
          if (score > bestScore) {
            bestScore = score;
            best = kw;
          }
        }
        if (!best) continue;
        const list = assigned.get(best.id) ?? [];
        list.push(it);
        assigned.set(best.id, list);
      }

      for (const kw of keywords) {
        const candidates = assigned.get(kw.id) || [];
        if (!candidates.length) continue;
        candidates.sort(
          (a, b) =>
            Number(matchInfo(b, kw.word).titleHit) - Number(matchInfo(a, kw.word).titleHit)
        );
        const result = await buildKeywordHotspots(kw, candidates, states, 12);
        if (result.rows.length) added.push(...result.rows);
        filtered += result.filtered;
        if (result.aiUsed) aiCalls += 1;
        report.errors.push(...result.errors);
      }
    }

    /* ② 领域聚合：作为补充，已分配给关键词的条目不再重复 */
    // 每个来源最多取 3 条，避免高频中文媒体把官方一手内容挤出候选
    const perSource = new Map<string, number>();
    const recent = pool.filter((it) => {
      const used = perSource.get(it.source) || 0;
      if (used >= 3) return false;
      perSource.set(it.source, used + 1);
      return true;
    });

    // 官方一手优先，其次权威媒体，最后社区/学术，避免官方内容被高频媒体挤掉
    const buckets: Record<string, Item[]> = { official: [], media: [], community: [], other: [] };
    for (const it of recent) {
      const trust = bestTrust(it);
      if (trust === 'official') buckets.official.push(it);
      else if (trust === 'media') buckets.media.push(it);
      else if (trust === 'community') buckets.community.push(it);
      else buckets.other.push(it);
    }
    const ordered = [
      ...buckets.official.slice(0, 8),
      ...buckets.media.slice(0, 10),
      ...buckets.community.slice(0, 6),
      ...buckets.other.slice(0, 4)
    ];

    for (const domain of settings.domains) {
      const candidates = ordered
        .filter((it) => states.get(it.id) !== 'verified')
        .filter((it) => !added.some((h) => h.itemId === it.id))
        // 官方 8 + 媒体 10 + 社区 6：社区来源不能被权威媒体整体挤出
        .slice(0, 24);
      if (!candidates.length) continue;

      let verdicts: ai.HotspotVerdict[] = [];
      if (ai.enabled()) {
        try {
          verdicts = await ai.judgeHotspots(domain, candidates);
          aiCalls += 1;
        } catch (e) {
          report.errors.push(`AI 热点判定失败（${domain}）：${e instanceof Error ? e.message : e}`);
        }
      }

      const byId = new Map(verdicts.map((v) => [v.id, v]));

      for (const it of candidates) {
        const v = byId.get(it.id);
        const gate = evaluateHotspot(it, v);
        if (gate.status === 'rejected') {
          filtered += 1;
          continue;
        }

        const previous = states.get(it.id);
        if (previous === 'pending' && gate.status === 'pending') continue;
        if (previous === 'pending' && gate.status === 'verified') {
          await store.deletePendingHotspot(it.id);
          states.set(it.id, 'verified');
        }

        const inDomainBefore = added.filter((h) => h.domain === domain);
        // 待确认区只保留少量样本，避免右侧列表被低置信内容淹没
        if (
          gate.status === 'pending' &&
          inDomainBefore.filter((h) => h.status === 'pending').length >= 4
        ) {
          continue;
        }
        if (inDomainBefore.length >= 8) break;
        if (inDomainBefore.filter((h) => h.status === 'verified').length >= 6) break;

        const publishers = it.refs.length;
        added.push({
          id: id('hot'),
          domain,
          itemId: it.id,
          title: it.title,
          url: it.url,
          source: it.sourceName,
          lang: it.lang,
          summary: v ? v.summary : String(it.summary || '').slice(0, 60),
          tags: v ? v.tags : [domain],
          score: v ? Math.min(100, v.score + (publishers >= 2 ? 5 : 0)) : Math.round(gate.credibility),
          credibility: gate.credibility,
          sources: publishers,
          aiReason: v?.reason || '',
          aiChecked: Boolean(v),
          status: gate.status,
          reason: gate.reason,
          createdAt: new Date().toISOString()
        });
      }
    }

    await enrichRows(pool, added, report);

    const verified = added.filter((h) => h.status === 'verified');
    report.created = verified.length;
    report.pending = added.filter((h) => h.status === 'pending').length;
    report.filtered = filtered;
    report.aiUsed = aiCalls > 0;

    if (added.length) {
      await store.insertHotspots(added);
      notify.broadcast('hotspots', added);

      if (settings.email.enabled && settings.email.to && verified.length) {
        try {
          await notify.sendMail({
            to: settings.email.to,
            subject: `[HOTPULSE] 本期 ${verified.length} 条已核验热点`,
            html: notify.renderHotspotEmail(verified),
            email: settings.email
          });
          report.emailSent = true;
        } catch (e) {
          report.errors.push(`热点邮件发送失败：${e instanceof Error ? e.message : e}`);
        }
      }
    }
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
