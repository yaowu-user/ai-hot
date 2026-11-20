import { prisma } from './db.js';
import type { Hotspot as HotspotRow, Item as ItemRow } from '@prisma/client';
import type {
  EmailSettings,
  Hotspot,
  Item,
  ItemMetrics,
  Keyword,
  RunReport,
  Settings,
  Signal,
  SourceRef
} from '../shared/types.js';
import { displayTrust, trustedPublishers } from './quality.js';

// 各类数据保留上限，避免 SQLite 无限膨胀
export const LIMITS = { items: 1200, signals: 400, hotspots: 500, runs: 60 };

const SETTINGS_KEY = 'app';

function normalizeStatus(value: string): 'verified' | 'pending' {
  return value === 'pending' ? 'pending' : 'verified';
}

const DEFAULT_SETTINGS: Settings = {
  domains: ['AI 编程', '大模型', 'AI 工具'],
  collectIntervalMin: 15,
  hotspotIntervalMin: 30,
  email: { enabled: false, to: '', host: '', port: 465, secure: true, user: '', pass: '' }
};

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function mergeSettings(raw: unknown): Settings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const emailIn = (input.email && typeof input.email === 'object' ? input.email : {}) as Partial<EmailSettings>;
  const domains = Array.isArray(input.domains)
    ? input.domains.map((d) => asString(d).trim()).filter(Boolean).slice(0, 5)
    : [];

  return {
    domains: domains.length ? domains : DEFAULT_SETTINGS.domains,
    collectIntervalMin: asNumber(input.collectIntervalMin, DEFAULT_SETTINGS.collectIntervalMin),
    hotspotIntervalMin: asNumber(input.hotspotIntervalMin, DEFAULT_SETTINGS.hotspotIntervalMin),
    email: {
      enabled: Boolean(emailIn.enabled),
      to: asString(emailIn.to),
      host: asString(emailIn.host),
      port: asNumber(emailIn.port, 465),
      secure: emailIn.secure !== false,
      user: asString(emailIn.user),
      pass: asString(emailIn.pass)
    }
  };
}

/* ── 设置 ─────────────────────────────── */
export async function getSettings(): Promise<Settings> {
  const row = await prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row) return mergeSettings(null);
  try {
    return mergeSettings(JSON.parse(row.value));
  } catch {
    return mergeSettings(null);
  }
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  const value = JSON.stringify(settings);
  await prisma.setting.upsert({
    where: { key: SETTINGS_KEY },
    update: { value },
    create: { key: SETTINGS_KEY, value }
  });
  return settings;
}

/* ── 关键词 ───────────────────────────── */
export async function listKeywords(): Promise<Keyword[]> {
  const rows = await prisma.keyword.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map((k) => ({ ...k, createdAt: k.createdAt.toISOString() }));
}

export async function findKeywordByWord(word: string): Promise<Keyword | null> {
  const rows = await prisma.keyword.findMany();
  const hit = rows.find((k) => k.word.toLowerCase() === word.toLowerCase());
  return hit ? { ...hit, createdAt: hit.createdAt.toISOString() } : null;
}

export async function createKeyword(keyword: Keyword): Promise<Keyword> {
  const row = await prisma.keyword.create({
    data: { ...keyword, createdAt: new Date(keyword.createdAt) }
  });
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function updateKeyword(
  id: string,
  patch: { domain?: string; notify?: boolean }
): Promise<Keyword | null> {
  const data: { domain?: string; notify?: boolean } = {};
  if (typeof patch.domain === 'string') data.domain = patch.domain;
  if (typeof patch.notify === 'boolean') data.notify = patch.notify;

  try {
    const existing = await prisma.keyword.findUnique({ where: { id } });
    if (!existing) return null;

    const row = Object.keys(data).length
      ? await prisma.keyword.update({ where: { id }, data })
      : existing;

    // 改分类时，已生成的信号与关键词热点同步迁移，避免历史内容留在旧分类下
    if (patch.domain && patch.domain !== existing.domain) {
      await prisma.signal.updateMany({ where: { keywordId: id }, data: { domain: patch.domain } });
      await prisma.hotspot.updateMany({
        where: { tags: { contains: JSON.stringify(existing.word) } },
        data: { domain: patch.domain }
      });
    }

    return { ...row, createdAt: row.createdAt.toISOString() };
  } catch {
    return null;
  }
}

export async function deleteKeyword(id: string): Promise<boolean> {
  const result = await prisma.keyword.deleteMany({ where: { id } });
  return result.count > 0;
}

/* ── 抓取内容 ─────────────────────────── */
export async function knownItemIds(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await prisma.item.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

function toItemData(item: Item) {
  return {
    ...item,
    refs: JSON.stringify(item.refs || []),
    metrics: JSON.stringify(item.metrics || {}),
    publishedAt: new Date(item.publishedAt),
    fetchedAt: new Date(item.fetchedAt)
  };
}

function parseMetrics(raw: string): ItemMetrics {
  try {
    const parsed = JSON.parse(raw || '{}') as Record<string, unknown>;
    const out: ItemMetrics = {};
    for (const key of ['points', 'comments', 'stars', 'forks'] as const) {
      const n = Number(parsed[key]);
      if (Number.isFinite(n) && n >= 0) out[key] = Math.round(n);
    }
    if (typeof parsed.language === 'string' && parsed.language) out.language = parsed.language;
    return out;
  } catch {
    return {};
  }
}

function parseRefs(raw: string): SourceRef[] {
  try {
    const parsed: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is SourceRef => Boolean(r) && typeof r === 'object')
      .map((r) => ({
        source: String(r.source || ''),
        sourceName: String(r.sourceName || ''),
        url: String(r.url || '')
      }));
  } catch {
    return [];
  }
}

function mapItem(row: ItemRow): Item {
  return {
    ...row,
    refs: parseRefs(row.refs),
    metrics: parseMetrics(row.metrics),
    publishedAt: row.publishedAt.toISOString(),
    fetchedAt: row.fetchedAt.toISOString()
  };
}

export async function itemsById(ids: string[]): Promise<Map<string, Item>> {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return new Map();
  const rows = await prisma.item.findMany({ where: { id: { in: unique } } });
  return new Map(rows.map((r) => [r.id, mapItem(r)]));
}

/** 列表展示所需的关联信息：时间、原文摘要、多源、可信度、互动数据 */
function extrasOf(item?: Item) {
  if (!item) return {};
  return {
    publishedAt: item.publishedAt,
    fetchedAt: item.fetchedAt,
    originalSummary: item.summary,
    content: item.content,
    digest: item.digest,
    digestAi: item.digestAi,
    refs: item.refs,
    trust: displayTrust(item),
    publishers: trustedPublishers(item),
    metrics: item.metrics
  };
}

export async function insertItems(items: Item[]): Promise<void> {
  if (!items.length) return;
  for (let i = 0; i < items.length; i += 80) {
    const batch = items.slice(i, i + 80).map(toItemData);
    await prisma.item.createMany({ data: batch });
  }
  await trimItems();
}

/** 已入库条目的互动数据会变化（HN 点数、GitHub stars），每轮采集刷新一次 */
export async function refreshItemMetrics(items: Item[]): Promise<void> {
  const targets = items.filter((it) => Object.keys(it.metrics || {}).length);
  if (!targets.length) return;
  for (let i = 0; i < targets.length; i += 40) {
    const batch = targets.slice(i, i + 40);
    await prisma.$transaction(
      batch.map((it) =>
        prisma.item.update({ where: { id: it.id }, data: { metrics: JSON.stringify(it.metrics) } })
      )
    );
  }
}

/** 保存正文节选与全文摘要 */
export async function setItemEnrichment(
  entries: Array<Pick<Item, 'id' | 'content' | 'digest' | 'digestAi'>>
): Promise<void> {
  if (!entries.length) return;
  for (let i = 0; i < entries.length; i += 40) {
    const batch = entries.slice(i, i + 40);
    await prisma.$transaction(
      batch.map((it) =>
        prisma.item.update({
          where: { id: it.id },
          data: { content: it.content, digest: it.digest, digestAi: it.digestAi }
        })
      )
    );
  }
}

async function trimTable(
  findIds: (skip: number) => Promise<string[]>,
  del: (ids: string[]) => Promise<unknown>,
  limit: number
): Promise<void> {
  const stale = await findIds(limit);
  if (stale.length) await del(stale);
}

export async function trimItems(): Promise<void> {
  await trimTable(
    async (skip) => {
      const rows = await prisma.item.findMany({
        orderBy: { fetchedAt: 'desc' },
        skip,
        select: { id: true }
      });
      return rows.map((r) => r.id);
    },
    (ids) => prisma.item.deleteMany({ where: { id: { in: ids } } }),
    LIMITS.items
  );
}

export async function recentItems(limit: number): Promise<Item[]> {
  const rows = await prisma.item.findMany({ orderBy: { fetchedAt: 'desc' }, take: limit });
  return rows.map(mapItem);
}

/**
 * 热点候选：最近 72 小时内发布的内容。
 * 先按来源各取 perSource 条再合并，避免高频媒体（如中国新闻网）占满候选池，
 * 把新接入的社区来源（掘金、Product Hunt）挤出去。
 */
export async function hotspotCandidates(limit: number, perSource = 15): Promise<Item[]> {
  const cutoff = new Date(Date.now() - 72 * 3600 * 1000);
  const groups = await prisma.item.groupBy({
    by: ['source'],
    where: { publishedAt: { gt: cutoff } }
  });
  const lists = await Promise.all(
    groups.map(({ source }) =>
      prisma.item.findMany({
        where: { source, publishedAt: { gt: cutoff } },
        orderBy: { publishedAt: 'desc' },
        take: perSource
      })
    )
  );
  return lists
    .flat()
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .slice(0, limit)
    .map(mapItem);
}

/* ── 信号 ─────────────────────────────── */
/** 关键词下每个已入库条目的核验状态（verified / pending） */
export async function signalStatesForKeyword(
  keywordId: string,
  itemIds: string[]
): Promise<Map<string, string>> {
  if (!itemIds.length) return new Map();
  const rows = await prisma.signal.findMany({
    where: { keywordId, itemId: { in: itemIds } },
    orderBy: { createdAt: 'desc' },
    select: { itemId: true, status: true }
  });
  const map = new Map<string, string>();
  for (const row of rows) if (!map.has(row.itemId)) map.set(row.itemId, row.status);
  return map;
}

/** 待确认条目升级为已验证前，先删掉旧的 pending 记录 */
export async function deletePendingSignal(keywordId: string, itemId: string): Promise<void> {
  await prisma.signal.deleteMany({ where: { keywordId, itemId, status: 'pending' } });
}

export async function insertSignals(signals: Signal[]): Promise<void> {
  if (!signals.length) return;
  for (let i = 0; i < signals.length; i += 80) {
    // 只取表字段：内存里的 Signal 还挂着 FeedExtras（原文、时间、来源等），不能直接写库
    const batch = signals.slice(i, i + 80).map((s) => ({
      id: s.id,
      keywordId: s.keywordId,
      keyword: s.keyword,
      domain: s.domain,
      itemId: s.itemId,
      title: s.title,
      url: s.url,
      source: s.source,
      lang: s.lang,
      score: s.score,
      credibility: s.credibility,
      aiReason: s.aiReason,
      aiChecked: s.aiChecked,
      notify: s.notify,
      status: s.status,
      reason: s.reason,
      createdAt: new Date(s.createdAt)
    }));
    await prisma.signal.createMany({ data: batch });
  }
  await trimTable(
    async (skip) => {
      const rows = await prisma.signal.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        select: { id: true }
      });
      return rows.map((r) => r.id);
    },
    (ids) => prisma.signal.deleteMany({ where: { id: { in: ids } } }),
    LIMITS.signals
  );
}

export async function recentSignals(limit: number): Promise<Signal[]> {
  const rows = await prisma.signal.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  const items = await itemsById(rows.map((s) => s.itemId));
  return rows.map((s) => ({
    ...s,
    ...extrasOf(items.get(s.itemId)),
    status: normalizeStatus(s.status),
    createdAt: s.createdAt.toISOString()
  }));
}

export async function countSignals(): Promise<number> {
  return prisma.signal.count();
}

/* ── 热点 ─────────────────────────────── */
/** 全局热点状态：同一个 itemId 只关心是否已经验证过 */
export async function hotspotStates(): Promise<Map<string, string>> {
  const rows = await prisma.hotspot.findMany({
    orderBy: { createdAt: 'desc' },
    select: { itemId: true, status: true }
  });
  const map = new Map<string, string>();
  for (const row of rows) if (!map.has(row.itemId)) map.set(row.itemId, row.status);
  return map;
}

export async function deletePendingHotspot(itemId: string): Promise<void> {
  await prisma.hotspot.deleteMany({ where: { itemId, status: 'pending' } });
}

export async function insertHotspots(list: Hotspot[]): Promise<void> {
  if (!list.length) return;
  for (let i = 0; i < list.length; i += 80) {
    const batch = list.slice(i, i + 80).map((h) => ({
      id: h.id,
      domain: h.domain,
      itemId: h.itemId,
      title: h.title,
      url: h.url,
      source: h.source,
      lang: h.lang,
      summary: h.summary,
      tags: JSON.stringify(h.tags),
      score: h.score,
      credibility: h.credibility,
      sources: h.sources,
      aiReason: h.aiReason,
      aiChecked: h.aiChecked,
      status: h.status,
      reason: h.reason,
      createdAt: new Date(h.createdAt)
    }));
    await prisma.hotspot.createMany({ data: batch });
  }
  await trimTable(
    async (skip) => {
      const rows = await prisma.hotspot.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        select: { id: true }
      });
      return rows.map((r) => r.id);
    },
    (ids) => prisma.hotspot.deleteMany({ where: { id: { in: ids } } }),
    LIMITS.hotspots
  );
}

export async function recentHotspots(limit: number): Promise<Hotspot[]> {
  const rows = await prisma.hotspot.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  const items = await itemsById(rows.map((h) => h.itemId));
  return rows.map((h: HotspotRow) => {
    let tags: string[];
    try {
      const parsed: unknown = JSON.parse(h.tags);
      tags = Array.isArray(parsed) ? parsed.map((t) => String(t)) : [];
    } catch {
      tags = [];
    }
    return {
      ...h,
      ...extrasOf(items.get(h.itemId)),
      tags,
      status: normalizeStatus(h.status),
      createdAt: h.createdAt.toISOString()
    };
  });
}

export async function countHotspots(): Promise<number> {
  return prisma.hotspot.count();
}

/* ── 运行记录 ─────────────────────────── */
export async function insertRun(report: RunReport): Promise<void> {
  await prisma.run.create({
    data: { type: report.type, at: new Date(report.at), report: JSON.stringify(report) }
  });
  const stale = await prisma.run.findMany({ orderBy: { at: 'desc' }, skip: LIMITS.runs, select: { id: true } });
  if (stale.length) {
    await prisma.run.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
  }
}

export async function recentRuns(limit: number): Promise<RunReport[]> {
  const rows = await prisma.run.findMany({ orderBy: { at: 'desc' }, take: limit });
  return rows
    .map((r) => {
      try {
        return JSON.parse(r.report) as RunReport;
      } catch {
        return null;
      }
    })
    .filter((r): r is RunReport => Boolean(r));
}

export async function getStats() {
  const [items, signals, hotspots] = await Promise.all([
    prisma.item.count(),
    prisma.signal.count(),
    prisma.hotspot.count()
  ]);
  return { items, signals, hotspots };
}
