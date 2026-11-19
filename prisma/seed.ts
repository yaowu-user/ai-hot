import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface LegacyState {
  settings?: {
    domains?: string[];
    collectIntervalMin?: number;
    hotspotIntervalMin?: number;
    email?: Record<string, unknown>;
  };
  keywords?: Array<Record<string, unknown>>;
  items?: Array<Record<string, unknown>>;
  signals?: Array<Record<string, unknown>>;
  hotspots?: Array<Record<string, unknown>>;
  runs?: Array<Record<string, unknown>>;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const LEGACY_FILE = path.join(ROOT, 'data', 'store.json');

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function date(value: unknown): Date {
  const d = new Date(String(value || ''));
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

async function main(): Promise<void> {
  if (!fs.existsSync(LEGACY_FILE)) {
    console.log('[seed] 未找到 data/store.json，跳过旧数据迁移');
    return;
  }

  const legacy = JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8')) as LegacyState;

  // 幂等：每次 seed 前清空业务表
  await prisma.$transaction([
    prisma.signal.deleteMany(),
    prisma.hotspot.deleteMany(),
    prisma.run.deleteMany(),
    prisma.item.deleteMany(),
    prisma.keyword.deleteMany()
  ]);

  const settings = {
    domains: Array.isArray(legacy.settings?.domains) ? legacy.settings.domains : ['AI 编程', '大模型', 'AI 工具'],
    collectIntervalMin: num(legacy.settings?.collectIntervalMin, 15),
    hotspotIntervalMin: num(legacy.settings?.hotspotIntervalMin, 30),
    email: {
      enabled: Boolean(legacy.settings?.email?.enabled),
      to: str(legacy.settings?.email?.to),
      host: str(legacy.settings?.email?.host),
      port: num(legacy.settings?.email?.port, 465),
      secure: legacy.settings?.email?.secure !== false,
      user: str(legacy.settings?.email?.user),
      pass: str(legacy.settings?.email?.pass)
    }
  };

  await prisma.setting.upsert({
    where: { key: 'app' },
    update: { value: JSON.stringify(settings) },
    create: { key: 'app', value: JSON.stringify(settings) }
  });

  const dedupe = <T extends { id: unknown }>(list: T[] | undefined): T[] => {
    const map = new Map<string, T>();
    for (const row of list || []) {
      const key = String(row.id || '');
      if (key) map.set(key, row);
    }
    return [...map.values()];
  };

  const keywords = dedupe(legacy.keywords);
  const items = dedupe(legacy.items);
  const signals = dedupe(legacy.signals);
  const hotspots = dedupe(legacy.hotspots);

  if (keywords.length) {
    await prisma.keyword.createMany({
      data: keywords.map((k) => ({
        id: str(k.id),
        word: str(k.word),
        domain: str(k.domain, '未分类'),
        notify: k.notify !== false,
        createdAt: date(k.createdAt)
      }))
    });
  }

  if (items.length) {
    await prisma.item.createMany({
      data: items.map((it) => ({
        id: str(it.id),
        source: str(it.source),
        sourceName: str(it.sourceName),
        lang: str(it.lang),
        title: str(it.title),
        url: str(it.url),
        summary: str(it.summary),
        publishedAt: date(it.publishedAt),
        fetchedAt: date(it.fetchedAt)
      }))
    });
  }

  if (signals.length) {
    await prisma.signal.createMany({
      data: signals.map((s) => ({
        id: str(s.id),
        keywordId: str(s.keywordId),
        keyword: str(s.keyword),
        domain: str(s.domain),
        itemId: str(s.itemId),
        title: str(s.title),
        url: str(s.url),
        source: str(s.source),
        lang: str(s.lang),
        score: num(s.score, 60),
        aiChecked: Boolean(s.aiChecked),
        notify: s.notify !== false,
        createdAt: date(s.createdAt)
      }))
    });
  }

  if (hotspots.length) {
    await prisma.hotspot.createMany({
      data: hotspots.map((h) => ({
        id: str(h.id),
        domain: str(h.domain),
        itemId: str(h.itemId),
        title: str(h.title),
        url: str(h.url),
        source: str(h.source),
        lang: str(h.lang),
        summary: str(h.summary),
        tags: JSON.stringify(Array.isArray(h.tags) ? h.tags : []),
        score: num(h.score, 0),
        createdAt: date(h.createdAt)
      }))
    });
  }

  const runs = (legacy.runs || []).slice(0, 60);
  if (runs.length) {
    await prisma.run.createMany({
      data: runs.map((r) => ({
        type: str(r.type, 'collect'),
        at: date(r.at),
        report: JSON.stringify(r)
      }))
    });
  }

  console.log(
    `[seed] 已迁移 keyword=${keywords.length} item=${items.length} signal=${signals.length} hotspot=${hotspots.length} run=${runs.length}`
  );
}

main()
  .catch((e) => {
    console.error('[seed] 迁移失败：', e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
