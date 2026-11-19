import Parser from 'rss-parser';
import * as cheerio from 'cheerio';
import { hash } from './ids.js';
import { politeFetchJSON, politeFetchText } from './net.js';
import { canonicalUrl, mergeItems, splitPublisher, titleFingerprint } from './dedupe.js';
import type { Item } from '../shared/types.js';

const rss = new Parser();

/** 统一的 AI 相关内容过滤 */
const AI_FILTER =
  /AI|人工智能|大模型|ChatGPT|OpenAI|Anthropic|Claude|Gemini|DeepSeek|智能体|Agent|机器人|算力|GPU|芯片|Copilot|编程|开发|LLM|machine learning|neural network|Nvidia/i;

export interface SourceMeta {
  key: string;
  name: string;
  lang: 'zh' | 'en';
  /** 来源权重：AI 不可用时的降级排序依据，也作为 AI 提示词中的先验 */
  weight: number;
  tier: 1 | 2 | 3 | 4;
  kind: 'rss' | 'search' | 'html' | 'api';
}

const WEIGHT: Record<string, number> = {
  hn: 72,
  github: 70,
  arxiv: 66,
  openai: 95,
  deepmind: 92,
  techcrunch: 84,
  verge_ai: 82,
  arstechnica: 80,
  mit_tr: 84,
  ifanr: 72,
  tmtpost: 72,
  qbitai: 76,
  geekpark: 70,
  leiphone: 70,
  solidot: 68,
  bing_news: 64,
  google_news: 64
};

export function sourceWeight(key: string): number {
  return WEIGHT[key] ?? 60;
}

function clean(html: unknown): string {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

interface RawItem {
  title?: string | null;
  url?: string | null;
  summary?: string | null;
  publishedAt?: string | null;
  publisher?: string | null;
}

function mkItem(meta: SourceMeta, raw: RawItem): Item | null {
  const title = clean(raw.title).slice(0, 200);
  const url = String(raw.url || '').trim();
  if (!title || !url) return null;

  const fingerprint = titleFingerprint(title);
  const canonical = canonicalUrl(url);
  const now = new Date().toISOString();

  return {
    id: hash(canonical || fingerprint || url),
    source: meta.key,
    sourceName: String(raw.publisher || meta.name).slice(0, 40),
    lang: meta.lang,
    title,
    url,
    summary: clean(raw.summary).slice(0, 400),
    fingerprint,
    refs: [{ source: meta.key, sourceName: String(raw.publisher || meta.name).slice(0, 40), url }],
    publishedAt: raw.publishedAt || now,
    fetchedAt: now
  };
}

function toIso(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/** 校验响应确实为订阅格式，避免把被重定向的 HTML 当作 RSS 解析 */
function assertFeed(text: string): void {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 3000))) {
    throw new Error('返回内容不是 RSS（可能被重定向、限流或地区限制）');
  }
}

/* ── 资讯 RSS ─────────────────────────── */
interface RssSource extends SourceMeta {
  url: string;
  limit: number;
  filter?: RegExp;
}

const RSS_SOURCES: RssSource[] = [
  {
    key: 'openai',
    name: 'OpenAI',
    lang: 'en',
    weight: WEIGHT.openai,
    tier: 1,
    kind: 'rss',
    url: 'https://openai.com/news/rss.xml',
    limit: 8
  },
  {
    key: 'deepmind',
    name: 'Google DeepMind',
    lang: 'en',
    weight: WEIGHT.deepmind,
    tier: 1,
    kind: 'rss',
    url: 'https://deepmind.google/blog/rss.xml',
    limit: 8
  },
  {
    key: 'techcrunch',
    name: 'TechCrunch',
    lang: 'en',
    weight: WEIGHT.techcrunch,
    tier: 2,
    kind: 'rss',
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    limit: 15
  },
  {
    key: 'verge_ai',
    name: 'The Verge',
    lang: 'en',
    weight: WEIGHT.verge_ai,
    tier: 2,
    kind: 'rss',
    url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    limit: 12
  },
  {
    key: 'arstechnica',
    name: 'Ars Technica',
    lang: 'en',
    weight: WEIGHT.arstechnica,
    tier: 2,
    kind: 'rss',
    url: 'https://feeds.arstechnica.com/arstechnica/technology-lab',
    limit: 12,
    filter: AI_FILTER
  },
  {
    key: 'mit_tr',
    name: 'MIT Technology Review',
    lang: 'en',
    weight: WEIGHT.mit_tr,
    tier: 2,
    kind: 'rss',
    url: 'https://www.technologyreview.com/feed/',
    limit: 12,
    filter: AI_FILTER
  },
  {
    key: 'ifanr',
    name: '爱范儿',
    lang: 'zh',
    weight: WEIGHT.ifanr,
    tier: 2,
    kind: 'rss',
    url: 'https://www.ifanr.com/feed',
    limit: 12,
    filter: AI_FILTER
  },
  {
    key: 'tmtpost',
    name: '钛媒体',
    lang: 'zh',
    weight: WEIGHT.tmtpost,
    tier: 2,
    kind: 'rss',
    url: 'https://www.tmtpost.com/rss.xml',
    limit: 12,
    filter: AI_FILTER
  },
  {
    key: 'qbitai',
    name: '量子位',
    lang: 'zh',
    weight: WEIGHT.qbitai,
    tier: 2,
    kind: 'rss',
    url: 'https://www.qbitai.com/feed',
    limit: 15
  },
  {
    key: 'geekpark',
    name: '极客公园',
    lang: 'zh',
    weight: WEIGHT.geekpark,
    tier: 2,
    kind: 'rss',
    url: 'https://www.geekpark.net/rss',
    limit: 12,
    filter: AI_FILTER
  },
  {
    key: 'leiphone',
    name: '雷锋网',
    lang: 'zh',
    weight: WEIGHT.leiphone,
    tier: 2,
    kind: 'rss',
    url: 'https://www.leiphone.com/feed',
    limit: 12,
    filter: AI_FILTER
  }
];

async function fetchRssSource(src: RssSource): Promise<Item[]> {
  const xml = await politeFetchText(src.url, {
    kind: 'feed',
    headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }
  });
  assertFeed(xml);
  const feed = await rss.parseString(xml);
  return (feed.items || [])
    .filter((it) => {
      const text = `${it.title || ''} ${it.contentSnippet || ''}`;
      return src.filter ? src.filter.test(text) : true;
    })
    .slice(0, src.limit)
    .map((it) =>
      mkItem(src, {
        title: it.title,
        url: it.link,
        summary: it.contentSnippet || it.content || '',
        publishedAt: toIso(it.isoDate) || toIso(it.pubDate)
      })
    )
    .filter((it): it is Item => Boolean(it));
}

/* ── 搜索入口（公开 RSS，无需 API Key）──── */
interface SearchSource extends SourceMeta {
  build: (query: string) => string;
}

const SEARCH_SOURCES: SearchSource[] = [
  {
    key: 'bing_news',
    name: 'Bing 新闻',
    lang: 'zh',
    weight: WEIGHT.bing_news,
    tier: 4,
    kind: 'search',
    build: (q) => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=zh-CN`
  },
  {
    key: 'google_news',
    name: 'Google 新闻',
    lang: 'zh',
    weight: WEIGHT.google_news,
    tier: 4,
    kind: 'search',
    build: (q) =>
      `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`
  }
];

/** 部分搜索结果会包一层跳转链接，尽量还原真实文章地址 */
function unwrapSearchUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (/(^|\.)bing\.com$/i.test(u.hostname) && /\/news\/apiclick/i.test(u.pathname)) {
      return u.searchParams.get('url') || raw;
    }
  } catch {
    // 非法 URL 原样返回，交由 canonicalUrl 处理
  }
  return raw;
}

async function fetchSearchSource(src: SearchSource, query: string): Promise<Item[]> {
  const xml = await politeFetchText(src.build(query), {
    kind: 'feed',
    headers: { Accept: 'application/rss+xml, application/xml, text/xml' }
  });
  assertFeed(xml);
  const feed = await rss.parseString(xml);
  return (feed.items || [])
    .slice(0, 15)
    .map((it) => {
      const split = splitPublisher(it.title || '');
      return mkItem(src, {
        title: split.title,
        url: unwrapSearchUrl(it.link || ''),
        summary: it.contentSnippet || it.content || '',
        publishedAt: toIso(it.isoDate) || toIso(it.pubDate),
        publisher: split.publisher
      });
    })
    .filter((it): it is Item => Boolean(it));
}

/* ── HTML 抓取（无稳定 RSS 的站点）───────────────── */
interface HtmlSource extends SourceMeta {
  url: string;
  selector: string;
  base: string;
  limit: number;
  filter?: RegExp;
}

const HTML_SOURCES: HtmlSource[] = [
  {
    key: 'solidot',
    name: 'Solidot',
    lang: 'zh',
    weight: WEIGHT.solidot,
    tier: 2,
    kind: 'html',
    url: 'https://www.solidot.org/',
    selector: '.bg_htit h2 a[href*="/story?sid="]',
    base: 'https://www.solidot.org',
    limit: 15,
    filter: AI_FILTER
  }
];

async function fetchHtmlSource(src: HtmlSource): Promise<Item[]> {
  const html = await politeFetchText(src.url, {
    kind: 'html',
    headers: { Accept: 'text/html,application/xhtml+xml' }
  });
  const $ = cheerio.load(html);
  const items: Item[] = [];

  $(src.selector).each((_, el) => {
    if (items.length >= src.limit) return;
    const title = $(el).text().trim();
    const href = $(el).attr('href');
    if (!title || !href) return;
    if (src.filter && !src.filter.test(title)) return;

    let url: string;
    try {
      url = new URL(href, src.base).toString();
    } catch {
      return;
    }

    const item = mkItem(src, { title, url, summary: '' });
    if (item) items.push(item);
  });

  return items;
}

/* ── 官方接口（无需密钥）───────────────── */
interface HNStory {
  id: number;
  type?: string;
  title?: string;
  url?: string;
  score?: number;
  descendants?: number;
  time?: number;
}

async function fetchHN(limit = 20): Promise<Item[]> {
  const meta: SourceMeta = { key: 'hn', name: 'Hacker News', lang: 'en', weight: WEIGHT.hn, tier: 3, kind: 'api' };
  const ids = await politeFetchJSON<number[]>('https://hacker-news.firebaseio.com/v0/topstories.json');
  const picked = ids.slice(0, 30);
  const rows = await Promise.all(
    picked.map((storyId) =>
      politeFetchJSON<HNStory | null>(`https://hacker-news.firebaseio.com/v0/item/${storyId}.json`).catch(
        () => null
      )
    )
  );
  return rows
    .filter((it): it is HNStory => Boolean(it))
    .filter((it) => it.type === 'story' && it.title && it.url && (it.score || 0) >= 30)
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, limit)
    .map((it) =>
      mkItem(meta, {
        title: it.title,
        url: it.url,
        summary: `HN 热度 ${it.score} · 评论 ${it.descendants || 0}`,
        publishedAt: toIso(new Date((it.time || 0) * 1000).toISOString())
      })
    )
    .filter((it): it is Item => Boolean(it));
}

interface GitHubRepo {
  full_name: string;
  description?: string | null;
  html_url: string;
  language?: string | null;
  stargazers_count?: number;
  created_at?: string;
}

async function fetchGitHub(): Promise<Item[]> {
  const meta: SourceMeta = { key: 'github', name: 'GitHub', lang: 'en', weight: WEIGHT.github, tier: 3, kind: 'api' };
  const since = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  const items: Item[] = [];

  for (const query of ['llm', 'ai agent']) {
    const url =
      'https://api.github.com/search/repositories?q=' +
      encodeURIComponent(`${query} created:>${since}`) +
      '&sort=stars&order=desc&per_page=12';
    try {
      const data = await politeFetchJSON<{ items?: GitHubRepo[] }>(url);
      for (const repo of data.items || []) {
        const item = mkItem(meta, {
          title: `${repo.full_name} · ${repo.description || '开源项目'}`,
          url: repo.html_url,
          summary: `${repo.language || '未知语言'} · ★${repo.stargazers_count || 0} · ${repo.description || ''}`,
          publishedAt: toIso(repo.created_at)
        });
        if (item) items.push(item);
      }
    } catch {
      // 单个查询失败不影响整体
    }
  }
  return items;
}

async function fetchArxiv(): Promise<Item[]> {
  const meta: SourceMeta = { key: 'arxiv', name: 'arXiv', lang: 'en', weight: WEIGHT.arxiv, tier: 3, kind: 'api' };
  const url =
    'https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.CL+OR+cat:cs.LG' +
    '&sortBy=submittedDate&sortOrder=descending&max_results=15';
  const xml = await politeFetchText(url, {
    kind: 'api',
    headers: { Accept: 'application/atom+xml, application/xml, text/xml' }
  });
  const feed = await rss.parseString(xml);
  return (feed.items || [])
    .map((it) =>
      mkItem(meta, {
        title: it.title,
        url: it.link,
        summary: it.contentSnippet || it.content || '',
        publishedAt: toIso(it.isoDate) || toIso(it.pubDate)
      })
    )
    .filter((it): it is Item => Boolean(it));
}

/* ── 源健康状态：连续失败的源短暂熔断，避免每轮都打不可达地址 ── */
const FAIL_COOLDOWN = 6 * 3600 * 1000;
const health = new Map<string, { fails: number; until: number }>();

function usable(key: string): boolean {
  const state = health.get(key);
  return !state || Date.now() >= state.until;
}

function markFail(key: string): void {
  const state = health.get(key) ?? { fails: 0, until: 0 };
  state.fails += 1;
  if (state.fails >= 2) state.until = Date.now() + FAIL_COOLDOWN;
  health.set(key, state);
}

function markOk(key: string): void {
  health.delete(key);
}

export const SOURCE_LIST = [
  { key: 'hn', name: 'Hacker News', lang: 'en' },
  { key: 'github', name: 'GitHub', lang: 'en' },
  { key: 'arxiv', name: 'arXiv', lang: 'en' },
  { key: 'openai', name: 'OpenAI', lang: 'en' },
  { key: 'deepmind', name: 'Google DeepMind', lang: 'en' },
  { key: 'techcrunch', name: 'TechCrunch', lang: 'en' },
  { key: 'verge_ai', name: 'The Verge', lang: 'en' },
  { key: 'arstechnica', name: 'Ars Technica', lang: 'en' },
  { key: 'mit_tr', name: 'MIT Technology Review', lang: 'en' },
  { key: 'ifanr', name: '爱范儿', lang: 'zh' },
  { key: 'tmtpost', name: '钛媒体', lang: 'zh' },
  { key: 'qbitai', name: '量子位', lang: 'zh' },
  { key: 'geekpark', name: '极客公园', lang: 'zh' },
  { key: 'leiphone', name: '雷锋网', lang: 'zh' },
  { key: 'solidot', name: 'Solidot', lang: 'zh' },
  { key: 'bing_news', name: 'Bing 新闻', lang: 'zh' },
  { key: 'google_news', name: 'Google 新闻', lang: 'zh' }
];

interface Job {
  key: string;
  name: string;
  run: () => Promise<Item[]>;
}

/**
 * 并发抓取全部数据源：单源失败降级为警告，连续失败的源熔断 6 小时。
 * domains 用于搜索引擎入口的查询词。
 */
export async function collectAll(domains: string[] = []): Promise<{ items: Item[]; errors: string[] }> {
  const jobs: Job[] = [
    { key: 'hn', name: 'Hacker News', run: () => fetchHN() },
    { key: 'github', name: 'GitHub', run: () => fetchGitHub() },
    { key: 'arxiv', name: 'arXiv', run: () => fetchArxiv() },
    ...RSS_SOURCES.map((src): Job => ({ key: src.key, name: src.name, run: () => fetchRssSource(src) })),
    ...HTML_SOURCES.map((src): Job => ({ key: src.key, name: src.name, run: () => fetchHtmlSource(src) })),
    ...SEARCH_SOURCES.flatMap((src): Job[] =>
      domains.slice(0, 5).map((domain) => ({
        key: src.key,
        name: `${src.name}（${domain}）`,
        run: () => fetchSearchSource(src, domain)
      }))
    )
  ];

  const results = await Promise.allSettled(
    jobs.map(async (job) => {
      if (!usable(job.key)) throw new Error('连续失败，已熔断跳过（6 小时内不再请求）');
      return job.run();
    })
  );

  const items: Item[] = [];
  const errors: string[] = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
      markOk(jobs[i].key);
    } else {
      markFail(jobs[i].key);
      const reason = result.reason instanceof Error ? result.reason.message : '抓取失败';
      errors.push(`${jobs[i].name}: ${reason}`);
    }
  });

  // 多源合并：URL 规范化 + 标题指纹 + 近似标题
  const merged = mergeItems(items);
  for (const item of merged) {
    item.id = hash(canonicalUrl(item.url) || item.fingerprint || item.url);
  }
  merged.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  return { items: merged, errors };
}
