import { prisma } from './db.js';
import type { Hotspot as HotspotRow, Item as ItemRow } from '@prisma/client';
import type {
  EmailSettings,
  Hotspot,
  Item,
  Keyword,
  RunReport,
  Settings,
  Signal,
  SourceRef
} from '../shared/types.js';

// 各类数据保留上限，避免 SQLite 无限膨胀
export const LIMITS = { items: 1200, signals: 400, hotspots: 500, runs: 60 };

const SETTINGS_KEY = 'app';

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
    publishedAt: new Date(item.publishedAt),
    fetchedAt: new Date(item.fetchedAt)
  };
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
    publishedAt: row.publishedAt.toISOString(),
    fetchedAt: row.fetchedAt.toISOString()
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

/** 热点候选：最近 24 小時内发布的内容（不足时按发布时间倒序补齐） */
export async function hotspotCandidates(limit: number): Promise<Item[]> {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
  const rows = await prisma.item.findMany({
    where: { publishedAt: { gt: cutoff } },
    orderBy: { publishedAt: 'desc' },
    take: limit
  });
  return rows.map(mapItem);
}

/* ── 信号 ─────────────────────────────── */
export async function signalKeysForKeyword(keywordId: string, itemIds: string[]): Promise<Set<string>> {
  if (!itemIds.length) return new Set();
  const rows = await prisma.signal.findMany({
    where: { keywordId, itemId: { in: itemIds } },
    select: { itemId: true }
  });
  return new Set(rows.map((r) => r.itemId));
}

export async function insertSignals(signals: Signal[]): Promise<void> {
  if (!signals.length) return;
  for (let i = 0; i < signals.length; i += 80) {
    const batch = signals.slice(i, i + 80).map((s) => ({ ...s, createdAt: new Date(s.createdAt) }));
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
  return rows.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() }));
}

export async function countSignals(): Promise<number> {
  return prisma.signal.count();
}

/* ── 热点 ─────────────────────────────── */
export async function hotspotItemIds(domain: string): Promise<Set<string>> {
  const rows = await prisma.hotspot.findMany({ where: { domain }, select: { itemId: true } });
  return new Set(rows.map((r) => r.itemId));
}

export async function insertHotspots(list: Hotspot[]): Promise<void> {
  if (!list.length) return;
  for (let i = 0; i < list.length; i += 80) {
    const batch = list.slice(i, i + 80).map((h) => ({
      ...h,
      tags: JSON.stringify(h.tags),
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
  return rows.map((h: HotspotRow) => {
    let tags: string[];
    try {
      const parsed: unknown = JSON.parse(h.tags);
      tags = Array.isArray(parsed) ? parsed.map((t) => String(t)) : [];
    } catch {
      tags = [];
    }
    return { ...h, tags, createdAt: h.createdAt.toISOString() };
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
