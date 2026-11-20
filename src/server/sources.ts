import Parser from 'rss-parser';
import * as cheerio from 'cheerio';
import { hash } from './ids.js';
import { politeFetchJSON, politeFetchText } from './net.js';
import { canonicalUrl, mergeItems, splitPublisher, titleFingerprint } from './dedupe.js';
import { AI_RELEVANCE_RE, matchInfo } from './relevance.js';
import { isTrustedHost } from './quality.js';
import type { Item } from '../shared/types.js';

const rss = new Parser();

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
  google_ai: 92,
  nvidia: 90,
  msr: 88,
  techcrunch: 84,
  verge_ai: 82,
  arstechnica: 80,
  mit_tr: 84,
  wired_ai: 78,
  simonwillison: 72,
  marktechpost: 62,
  ifanr: 72,
  tmtpost: 72,
  qbitai: 76,
  geekpark: 70,
  leiphone: 70,
  solidot: 68,
  '36kr': 68,
  ithome: 66,
  zhidx: 66,
  sspai: 64,
  chinanews: 66,
  chinanews_world: 66,
  kyodo_cn: 74,
  hotacg: 56,
  animecorner: 58,
  lobsters: 58,
  bing_search: 56,
  oschina: 70,
  juejin: 60,
  producthunt: 64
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
  metrics?: Item['metrics'];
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
    metrics: raw.metrics || {},
    content: '',
    digest: '',
    digestAi: false,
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

/**
 * 通用新闻池：不预先按 AI 主题过滤。
 * 它们只负责提供各领域的最新新闻，命中与否交给用户关键词判断，
 * 这样「日本」「动漫」这类元词也能找到真实内容。
 */
const NEWS_POOL: RssSource[] = [
  {
    key: 'chinanews',
    name: '中国新闻网',
    lang: 'zh',
    weight: WEIGHT.chinanews,
    tier: 2,
    kind: 'rss',
    url: 'https://www.chinanews.com.cn/rss/scroll-news.xml',
    limit: 30
  },
  {
    key: 'chinanews_world',
    name: '中国新闻网·国际',
    lang: 'zh',
    weight: WEIGHT.chinanews_world,
    tier: 2,
    kind: 'rss',
    url: 'https://www.chinanews.com.cn/rss/world.xml',
    limit: 30
  },
  {
    key: 'kyodo_cn',
    name: '共同网',
    lang: 'zh',
    weight: WEIGHT.kyodo_cn,
    tier: 2,
    kind: 'rss',
    url: 'https://china.kyodonews.net/rss/news.xml',
    limit: 30
  },
  {
    key: 'hotacg',
    name: 'HotACG',
    lang: 'zh',
    weight: WEIGHT.hotacg,
    tier: 3,
    kind: 'rss',
    url: 'https://www.hotacg.com/feed',
    limit: 10
  },
  {
    key: 'animecorner',
    name: 'Anime Corner',
    lang: 'en',
    weight: WEIGHT.animecorner,
    tier: 3,
    kind: 'rss',
    url: 'https://animecorner.me/feed/',
    limit: 20
  }
];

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
    filter: AI_RELEVANCE_RE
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
    filter: AI_RELEVANCE_RE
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
    filter: AI_RELEVANCE_RE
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
    filter: AI_RELEVANCE_RE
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
    filter: AI_RELEVANCE_RE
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
    filter: AI_RELEVANCE_RE
  },
  {
    key: '36kr',
    name: '36氪',
    lang: 'zh',
    weight: WEIGHT['36kr'],
    tier: 2,
    kind: 'rss',
    url: 'https://www.36kr.com/feed',
    limit: 12,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'ithome',
    name: 'IT之家',
    lang: 'zh',
    weight: WEIGHT.ithome,
    tier: 2,
    kind: 'rss',
    url: 'https://www.ithome.com/rss/',
    limit: 15,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'zhidx',
    name: '智东西',
    lang: 'zh',
    weight: WEIGHT.zhidx,
    tier: 2,
    kind: 'rss',
    url: 'https://www.zhidx.com/rss',
    limit: 15,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'sspai',
    name: '少数派',
    lang: 'zh',
    weight: WEIGHT.sspai,
    tier: 2,
    kind: 'rss',
    url: 'https://sspai.com/feed',
    limit: 10,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'oschina',
    name: '开源中国',
    lang: 'zh',
    weight: WEIGHT.oschina,
    tier: 2,
    kind: 'rss',
    url: 'https://www.oschina.net/news/rss',
    limit: 15,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'producthunt',
    name: 'Product Hunt',
    lang: 'en',
    weight: WEIGHT.producthunt,
    tier: 3,
    kind: 'rss',
    url: 'https://www.producthunt.com/feed',
    limit: 10,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'nvidia',
    name: 'NVIDIA Blog',
    lang: 'en',
    weight: WEIGHT.nvidia,
    tier: 1,
    kind: 'rss',
    url: 'https://blogs.nvidia.com/feed/',
    limit: 10
  },
  {
    key: 'google_ai',
    name: 'Google AI Blog',
    lang: 'en',
    weight: WEIGHT.google_ai,
    tier: 1,
    kind: 'rss',
    url: 'https://blog.google/technology/ai/rss/',
    limit: 10
  },
  {
    key: 'msr',
    name: 'Microsoft Research',
    lang: 'en',
    weight: WEIGHT.msr,
    tier: 1,
    kind: 'rss',
    url: 'https://www.microsoft.com/en-us/research/feed/',
    limit: 12,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'wired_ai',
    name: 'WIRED AI',
    lang: 'en',
    weight: WEIGHT.wired_ai,
    tier: 2,
    kind: 'rss',
    url: 'https://www.wired.com/feed/tag/ai/latest/rss',
    limit: 10
  },
  {
    key: 'simonwillison',
    name: 'Simon Willison',
    lang: 'en',
    weight: WEIGHT.simonwillison,
    tier: 2,
    kind: 'rss',
    url: 'https://simonwillison.net/atom/everything/',
    limit: 10,
    filter: AI_RELEVANCE_RE
  },
  {
    key: 'marktechpost',
    name: 'MarkTechPost',
    lang: 'en',
    weight: WEIGHT.marktechpost,
    tier: 2,
    kind: 'rss',
    url: 'https://www.marktechpost.com/feed/',
    limit: 12
  },
  {
    key: 'lobsters',
    name: 'Lobsters',
    lang: 'en',
    weight: WEIGHT.lobsters,
    tier: 3,
    kind: 'rss',
    url: 'https://lobste.rs/rss',
    limit: 12,
    filter: AI_RELEVANCE_RE
  },
  ...NEWS_POOL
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

/**
 * Bing 网页搜索的 RSS 输出可用，但结果里 SEO 站很多。
 * 因此只保留官方与权威媒体域名的结果，其余直接丢弃。
 */
const SEARCH_SOURCES: SearchSource[] = [
  {
    key: 'bing_search',
    name: 'Bing 搜索',
    lang: 'zh',
    weight: WEIGHT.bing_search,
    tier: 4,
    kind: 'search',
    build: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&setlang=zh-CN&count=20`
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

/** 百科、频道、标签页不是新闻正文，直接丢弃 */
const PORTAL_PATH_RE = /\/(tag|tags|category|categories|list|lists|channel|channels|topic|topics|search)(\/|$)/i;

function looksLikePortal(url: string): boolean {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, '');
    if (!path) return true;
    if (PORTAL_PATH_RE.test(path)) return true;
    if (/\/index(\.(html?|php|aspx?))?$/i.test(path)) return true;
    return false;
  } catch {
    return true;
  }
}

async function fetchSearchSource(src: SearchSource, query: string): Promise<Item[]> {
  const xml = await politeFetchText(src.build(query), {
    kind: 'feed',
    headers: { Accept: 'application/rss+xml, application/xml, text/xml' }
  });
  assertFeed(xml);
  const feed = await rss.parseString(xml);
  return (feed.items || [])
    .slice(0, 20)
    .map((it) => {
      const url = unwrapSearchUrl(it.link || '');
      // 白名单外（百科、内容农场、SEO 站）与门户首页一律不进库
      if (!isTrustedHost(url) || looksLikePortal(url)) return null;
      const split = splitPublisher(it.title || '');
      return mkItem(src, {
        title: split.title,
        url,
        summary: it.contentSnippet || it.content || '',
        publishedAt: toIso(it.isoDate) || toIso(it.pubDate),
        publisher: split.publisher
      });
    })
    .filter((it): it is Item => Boolean(it));
}

/* ── 按关键词检索（用户加词后立即有内容）───── */
/**
 * 单个关键词的外部检索：搜索结果 + 通用新闻池。
 * 只返回标题或摘要真正命中关键词的条目，保证「用户搜什么就得到什么」。
 */
export async function searchKeyword(word: string): Promise<{ items: Item[]; errors: string[] }> {
  const term = word.trim();
  if (!term) return { items: [], errors: [] };

  const tasks: Array<{ name: string; run: () => Promise<Item[]> }> = [
    ...SEARCH_SOURCES.map((src) => ({
      name: `${src.name}（${term}）`,
      run: () => fetchSearchSource(src, term)
    })),
    ...NEWS_POOL.map((src) => ({
      name: `${src.name}（${term}）`,
      run: () => fetchRssSource(src)
    }))
  ];

  const results = await Promise.allSettled(tasks.map((task) => task.run()));
  const items: Item[] = [];
  const errors: string[] = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    } else {
      const reason = result.reason instanceof Error ? result.reason.message : '抓取失败';
      errors.push(`${tasks[i].name}: ${reason}`);
    }
  });

  const matched = items.filter((it) => matchInfo(it, term).matched);
  const merged = mergeItems(matched);
  for (const item of merged) {
    item.id = hash(canonicalUrl(item.url) || item.fingerprint || item.url);
  }
  merged.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return { items: merged, errors };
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
    filter: AI_RELEVANCE_RE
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
    .filter(
      (it) =>
        it.type === 'story' &&
        it.title &&
        it.url &&
        (it.score || 0) >= 100 &&
        (it.descendants || 0) >= 20
    )
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, limit)
    .map((it) =>
      mkItem(meta, {
        title: it.title,
        url: it.url,
        summary: `HN 热度 ${it.score} · 评论 ${it.descendants || 0}`,
        publishedAt: toIso(new Date((it.time || 0) * 1000).toISOString()),
        metrics: { points: it.score || 0, comments: it.descendants || 0 }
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
  forks_count?: number;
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
        // 严格模式：星标不足或没有像样描述的仓库视为玩具项目
        if ((repo.stargazers_count || 0) < 200) continue;
        if (!repo.description || repo.description.trim().length < 10) continue;
        const item = mkItem(meta, {
          title: `${repo.full_name} · ${repo.description || '开源项目'}`,
          url: repo.html_url,
          summary: `${repo.language || '未知语言'} · ★${repo.stargazers_count || 0} · ${repo.description || ''}`,
          publishedAt: toIso(repo.created_at),
          metrics: {
            stars: repo.stargazers_count || 0,
            forks: repo.forks_count || 0,
            language: repo.language || ''
          }
        });
        if (item) items.push(item);
      }
    } catch {
      // 单个查询失败不影响整体
    }
  }
  return items;
}

interface JuejinEntry {
  item_info?: {
    article_info?: {
      article_id?: string;
      title?: string;
      brief_content?: string;
      ctime?: string | number;
    };
  };
}

/**
 * 掘金没有 RSS，用公开推荐流接口的「最新」排序。
 * 只保留 72 小时内且标题/摘要命中 AI 主题的文章，过滤掉前后端泛技术内容。
 */
async function fetchJuejin(): Promise<Item[]> {
  const meta: SourceMeta = { key: 'juejin', name: '掘金', lang: 'zh', weight: WEIGHT.juejin, tier: 3, kind: 'api' };
  const data = await politeFetchJSON<{ err_no?: number; data?: JuejinEntry[] }>(
    'https://api.juejin.cn/recommend_api/v1/article/recommend_all_feed',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id_type: 2, client_type: 2608, sort_type: 300, cursor: '0', limit: 20 }),
      timeoutMs: 15000
    }
  );

  const items: Item[] = [];
  for (const entry of data.data || []) {
    const article = entry.item_info?.article_info;
    if (!article?.article_id || !article.title) continue;
    if (!AI_RELEVANCE_RE.test(`${article.title} ${article.brief_content || ''}`)) continue;
    const time = Number(article.ctime) * 1000;
    if (!Number.isFinite(time) || Date.now() - time > 72 * 3600 * 1000) continue;
    const item = mkItem(meta, {
      title: article.title,
      url: `https://juejin.cn/post/${article.article_id}`,
      summary: article.brief_content || '',
      publishedAt: new Date(time).toISOString()
    });
    if (item) items.push(item);
  }
  return items.slice(0, 12);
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
  { key: 'juejin', name: '掘金', lang: 'zh' },
  { key: 'oschina', name: '开源中国', lang: 'zh' },
  { key: 'producthunt', name: 'Product Hunt', lang: 'en' },
  { key: 'arxiv', name: 'arXiv', lang: 'en' },
  { key: 'openai', name: 'OpenAI', lang: 'en' },
  { key: 'deepmind', name: 'Google DeepMind', lang: 'en' },
  { key: 'google_ai', name: 'Google AI Blog', lang: 'en' },
  { key: 'nvidia', name: 'NVIDIA Blog', lang: 'en' },
  { key: 'msr', name: 'Microsoft Research', lang: 'en' },
  { key: 'techcrunch', name: 'TechCrunch', lang: 'en' },
  { key: 'verge_ai', name: 'The Verge', lang: 'en' },
  { key: 'arstechnica', name: 'Ars Technica', lang: 'en' },
  { key: 'mit_tr', name: 'MIT Technology Review', lang: 'en' },
  { key: 'wired_ai', name: 'WIRED AI', lang: 'en' },
  { key: 'simonwillison', name: 'Simon Willison', lang: 'en' },
  { key: 'marktechpost', name: 'MarkTechPost', lang: 'en' },
  { key: 'ifanr', name: '爱范儿', lang: 'zh' },
  { key: 'tmtpost', name: '钛媒体', lang: 'zh' },
  { key: 'qbitai', name: '量子位', lang: 'zh' },
  { key: 'geekpark', name: '极客公园', lang: 'zh' },
  { key: 'leiphone', name: '雷锋网', lang: 'zh' },
  { key: 'solidot', name: 'Solidot', lang: 'zh' },
  { key: '36kr', name: '36氪', lang: 'zh' },
  { key: 'ithome', name: 'IT之家', lang: 'zh' },
  { key: 'zhidx', name: '智东西', lang: 'zh' },
  { key: 'sspai', name: '少数派', lang: 'zh' },
  { key: 'chinanews', name: '中国新闻网', lang: 'zh' },
  { key: 'chinanews_world', name: '中国新闻网·国际', lang: 'zh' },
  { key: 'kyodo_cn', name: '共同网', lang: 'zh' },
  { key: 'hotacg', name: 'HotACG', lang: 'zh' },
  { key: 'animecorner', name: 'Anime Corner', lang: 'en' },
  { key: 'lobsters', name: 'Lobsters', lang: 'en' },
  { key: 'bing_search', name: 'Bing 搜索', lang: 'zh' }
];

interface Job {
  key: string;
  name: string;
  run: () => Promise<Item[]>;
}

/**
 * 并发抓取全部数据源：单源失败降级为警告，连续失败的源熔断 6 小时。
 * 搜索引擎入口优先使用用户关键词（用户想看什么就搜什么），其次才是领域名。
 */
export async function collectAll(
  domains: string[] = [],
  keywords: string[] = []
): Promise<{ items: Item[]; errors: string[] }> {
  const queries = Array.from(
    new Set([...keywords, ...domains].map((q) => q.trim()).filter(Boolean))
  ).slice(0, 8);

  const jobs: Job[] = [
    { key: 'hn', name: 'Hacker News', run: () => fetchHN() },
    { key: 'github', name: 'GitHub', run: () => fetchGitHub() },
    { key: 'juejin', name: '掘金', run: () => fetchJuejin() },
    { key: 'arxiv', name: 'arXiv', run: () => fetchArxiv() },
    ...RSS_SOURCES.map((src): Job => ({ key: src.key, name: src.name, run: () => fetchRssSource(src) })),
    ...HTML_SOURCES.map((src): Job => ({ key: src.key, name: src.name, run: () => fetchHtmlSource(src) })),
    ...SEARCH_SOURCES.flatMap((src): Job[] =>
      queries.map((query) => ({
        key: src.key,
        name: `${src.name}（${query}）`,
        run: () => fetchSearchSource(src, query)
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
