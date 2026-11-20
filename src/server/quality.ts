import type { Item, Trust } from '../shared/types.js';
import { AI_RELEVANCE_RE, isRecent, looksLowQuality, matchInfo } from './relevance.js';

export interface GateResult {
  status: 'verified' | 'pending' | 'rejected';
  reason: string;
  credibility: number;
}

export interface SignalVerdictLike {
  relevant: boolean;
  fake: boolean;
  score: number;
  credibility?: number;
}

export interface HotspotVerdictLike {
  score: number;
  credibility: number;
}

/** 数据源 key → 信任层级 */
const SOURCE_TRUST: Record<string, Trust> = {
  openai: 'official',
  deepmind: 'official',
  google_ai: 'official',
  nvidia: 'official',
  msr: 'official',
  techcrunch: 'media',
  verge_ai: 'media',
  arstechnica: 'media',
  mit_tr: 'media',
  wired_ai: 'media',
  simonwillison: 'media',
  marktechpost: 'media',
  ifanr: 'media',
  tmtpost: 'media',
  qbitai: 'media',
  geekpark: 'media',
  leiphone: 'media',
  solidot: 'media',
  '36kr': 'media',
  ithome: 'media',
  zhidx: 'media',
  sspai: 'media',
  chinanews: 'media',
  chinanews_world: 'media',
  kyodo_cn: 'media',
  hotacg: 'media',
  animecorner: 'media',
  hn: 'community',
  github: 'community',
  arxiv: 'community',
  lobsters: 'community',
  juejin: 'community',
  producthunt: 'community',
  oschina: 'media',
  bing_search: 'search'
};

const OFFICIAL_HOSTS = [
  'openai.com',
  'deepmind.google',
  'blog.google',
  'anthropic.com',
  'ai.meta.com',
  'blogs.nvidia.com',
  'huggingface.co',
  'microsoft.com',
  'mistral.ai',
  'cohere.com',
  'stability.ai'
];

const MEDIA_HOSTS = [
  'techcrunch.com',
  'theverge.com',
  'arstechnica.com',
  'technologyreview.com',
  'wired.com',
  'venturebeat.com',
  'reuters.com',
  'bloomberg.com',
  'ft.com',
  'wsj.com',
  'nytimes.com',
  'cnbc.com',
  'ifanr.com',
  'tmtpost.com',
  'qbitai.com',
  'geekpark.net',
  'leiphone.com',
  '36kr.com',
  'ithome.com',
  'zhidx.com',
  'sspai.com',
  'solidot.org',
  'simonwillison.net',
  'marktechpost.com',
  // 通用新闻源：用于任意中文关键词的检索命中（日本、动漫等元词）
  'chinanews.com.cn',
  'chinanews.com',
  'news.sina.com.cn',
  'news.163.com',
  'news.qq.com',
  'thepaper.cn',
  'people.com.cn',
  'news.ifeng.com',
  'kyodonews.net',
  'hotacg.com',
  'animecorner.me',
  'animenewsnetwork.com',
  'nhk.or.jp',
  'japantimes.co.jp',
  'asahi.com',
  'oschina.net'
];

const COMMUNITY_HOSTS = [
  'news.ycombinator.com',
  'github.com',
  'arxiv.org',
  'lobste.rs',
  'juejin.cn',
  'producthunt.com'
];

/** 内容农场、百科、SEO 入口页：搜索入口一律拒绝 */
const BLOCKED_HOSTS = [
  'baike.baidu.com',
  'zhidao.baidu.com',
  'wenku.baidu.com',
  'csdn.net',
  'cnblogs.com',
  'jianshu.com',
  'chatgpt-chinese.org',
  'gptchat-cn.org',
  'codex-chinese.com',
  'apifox.com',
  'smapply.org',
  'mp.weixin.qq.com'
];

const RANK: Record<Trust, number> = {
  blocked: -1,
  unknown: 0,
  search: 1,
  community: 2,
  media: 3,
  official: 4
};

const LABEL: Record<Trust, string> = {
  official: '官方一手',
  media: '权威媒体',
  community: '社区/学术',
  search: '搜索结果',
  unknown: '未知来源',
  blocked: '黑名单来源'
};

export function sourceTrust(key: string): Trust {
  return SOURCE_TRUST[key] ?? 'unknown';
}

function hostOf(url: string): string {
  try {
    return new URL(String(url || '')).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function hostMatches(host: string, list: string[]): boolean {
  if (!host) return false;
  return list.some((h) => host === h || host.endsWith(`.${h}`));
}

export function hostTrust(host: string): Trust {
  if (!host) return 'unknown';
  if (hostMatches(host, BLOCKED_HOSTS)) return 'blocked';
  if (hostMatches(host, OFFICIAL_HOSTS)) return 'official';
  if (hostMatches(host, MEDIA_HOSTS)) return 'media';
  if (hostMatches(host, COMMUNITY_HOSTS)) return 'community';
  return 'unknown';
}

/** 搜索结果只保留官方与权威媒体域名 */
export function isTrustedHost(url: string): boolean {
  const trust = hostTrust(hostOf(url));
  return trust === 'official' || trust === 'media';
}

/** 综合条目本身与全部引用来源，取最高信任层级 */
export function bestTrust(item: Item): Trust {
  let best = sourceTrust(item.source);
  const selfHost = hostOf(item.url);
  if (selfHost && RANK[hostTrust(selfHost)] > RANK[best]) best = hostTrust(selfHost);
  for (const ref of item.refs || []) {
    const trust = hostTrust(hostOf(ref.url));
    if (RANK[trust] > RANK[best]) best = trust;
  }
  return best;
}

/** 列表展示用：优先按展示来源分级，避免 HN 链接到媒体文章时被标成「权威媒体」 */
export function displayTrust(item: Item): Trust {
  const bySource = sourceTrust(item.source);
  return bySource === 'unknown' ? bestTrust(item) : bySource;
}

/** 独立权威来源数量：官方或权威媒体的不同域名 */
export function trustedPublishers(item: Item): number {
  const hosts = new Set<string>();
  const selfHost = hostOf(item.url);
  if (selfHost && isTrustedHost(item.url)) hosts.add(selfHost);
  for (const ref of item.refs || []) {
    const host = hostOf(ref.url);
    if (host && isTrustedHost(ref.url)) hosts.add(host);
  }
  return hosts.size;
}

/** 规则可信度；有 AI 评分时做加权融合 */
export function credibilityOf(item: Item, aiCredibility = 0): number {
  const trust = bestTrust(item);
  const base = { official: 92, media: 76, community: 58, search: 52, unknown: 40, blocked: 20 }[trust];
  const publishers = trustedPublishers(item);
  const cross = Math.min(3, Math.max(0, publishers - 1)) * 6;
  const ageHours = (Date.now() - Date.parse(item.publishedAt)) / 3600000;
  const recency = Number.isFinite(ageHours) ? (ageHours <= 24 ? 8 : ageHours <= 72 ? 4 : 0) : 0;
  const quality = looksLowQuality(item.title, item.summary) ? 0 : 4;
  const rule = Math.min(100, Math.max(0, base + cross + recency + quality));
  if (aiCredibility > 0) return Math.round(aiCredibility * 0.75 + rule * 0.25);
  return rule;
}

function basicReject(item: Item): GateResult | null {
  if (bestTrust(item) === 'blocked') {
    return { status: 'rejected', reason: '来源在黑名单（百科/内容农场/SEO 站）', credibility: 0 };
  }
  if (looksLowQuality(item.title, item.summary)) {
    return { status: 'rejected', reason: '广告/招聘/低质文本', credibility: 0 };
  }
  if (!isRecent(item.publishedAt)) {
    return { status: 'rejected', reason: '发布时间超过 72 小时', credibility: 0 };
  }
  return null;
}

/** 关键词信号：严格模式，标题命中优先，摘要命中需要 AI 或多源印证 */
export function evaluateSignal(item: Item, keyword: string, verdict?: SignalVerdictLike): GateResult {
  const basic = basicReject(item);
  if (basic) return basic;

  const trust = bestTrust(item);
  const publishers = trustedPublishers(item);
  const credibility = credibilityOf(item, verdict?.credibility ?? 0);
  const match = matchInfo(item, keyword);

  if (!match.matched) return { status: 'rejected', reason: '正文未命中关键词', credibility };
  if (verdict?.fake) return { status: 'rejected', reason: 'AI 判定疑似虚假或标题党', credibility };
  if (verdict && !verdict.relevant) {
    return { status: 'rejected', reason: 'AI 判定与关键词无关', credibility };
  }

  if (verdict) {
    if (verdict.score < 70) {
      return { status: 'pending', reason: `AI 价值分 ${verdict.score} 低于 70`, credibility };
    }
    if (credibility < 65) {
      return { status: 'pending', reason: `可信度 ${credibility} 低于 65`, credibility };
    }
    if (trust === 'search' && publishers < 2) {
      return { status: 'pending', reason: '搜索结果缺少第二个独立来源印证', credibility };
    }
    return { status: 'verified', reason: 'AI 核验通过', credibility };
  }

  // 无 AI：官方一手直接通过（标题或摘要命中均可）；其余必须有 ≥2 个独立权威来源
  if (trust === 'official') {
    return { status: 'verified', reason: '官方一手来源', credibility };
  }
  if (!match.titleHit && publishers < 2) {
    return { status: 'pending', reason: '仅摘要命中，缺少独立来源印证', credibility };
  }
  if (publishers >= 2) {
    return { status: 'verified', reason: `${publishers} 个独立权威来源印证`, credibility };
  }
  return {
    status: 'pending',
    reason: `未核验（${LABEL[trust]}），等待 AI 或多源印证`,
    credibility
  };
}

/** 领域热点：来源先验 + 交叉印证 + AI 可信度 */
export function evaluateHotspot(item: Item, verdict?: HotspotVerdictLike): GateResult {
  const basic = basicReject(item);
  if (basic) return basic;

  const trust = bestTrust(item);
  const publishers = trustedPublishers(item);
  const credibility = credibilityOf(item, verdict?.credibility ?? 0);

  // 没有 AI 时，标题必须体现 AI 主题，避免财报、时政、汽车等泛科技内容混入待确认
  if (!verdict && !AI_RELEVANCE_RE.test(item.title)) {
    return { status: 'rejected', reason: '标题未体现 AI 主题', credibility };
  }

  if (verdict) {
    if (verdict.score < 70) {
      return { status: 'pending', reason: `AI 热度 ${verdict.score} 低于 70`, credibility };
    }
    if (credibility < 65) {
      return { status: 'pending', reason: `可信度 ${credibility} 低于 65`, credibility };
    }
    if (trust === 'search' && publishers < 2) {
      return { status: 'pending', reason: '搜索结果缺少第二个独立来源印证', credibility };
    }
    if (trust === 'unknown') {
      return { status: 'pending', reason: '来源域名不在权威名单内', credibility };
    }
    return { status: 'verified', reason: 'AI 核验通过', credibility };
  }

  if (trust === 'official') {
    return { status: 'verified', reason: '官方一手来源', credibility };
  }
  if (publishers >= 2) {
    return { status: 'verified', reason: `${publishers} 个独立权威来源印证`, credibility };
  }
  return {
    status: 'pending',
    reason: `未核验（${LABEL[trust]}），等待 AI 或多源印证`,
    credibility
  };
}

/**
 * 关键词热点：用户显式监控的主题。
 * 标题命中权威来源即可视为用户想看的消息；只有「摘要命中 / 单一来源」才降级为待确认，
 * 避免用户添加关键词、点击扫描后却看不到任何相关内容。
 */
export function evaluateKeywordHotspot(
  item: Item,
  keyword: string,
  verdict?: HotspotVerdictLike
): GateResult {
  const basic = basicReject(item);
  if (basic) return basic;

  const trust = bestTrust(item);
  const publishers = trustedPublishers(item);
  const credibility = credibilityOf(item, verdict?.credibility ?? 0);
  const match = matchInfo(item, keyword);

  if (!match.matched) {
    return { status: 'rejected', reason: '未命中监控关键词', credibility };
  }
  if (trust === 'blocked') {
    return { status: 'rejected', reason: '来源在黑名单（百科/内容农场/SEO 站）', credibility };
  }

  if (verdict) {
    if (verdict.score < 50) {
      return { status: 'pending', reason: `AI 热度 ${verdict.score} 偏低`, credibility };
    }
    if (credibility < 55) {
      return { status: 'pending', reason: `可信度 ${credibility} 偏低`, credibility };
    }
    return { status: 'verified', reason: 'AI 核验通过', credibility };
  }

  if (trust === 'official') {
    return { status: 'verified', reason: '官方一手来源', credibility };
  }
  if (match.titleHit && (trust === 'media' || publishers >= 2)) {
    return { status: 'verified', reason: `权威来源标题命中「${keyword}」`, credibility };
  }
  if (publishers >= 2) {
    return { status: 'verified', reason: `${publishers} 个独立权威来源印证`, credibility };
  }
  return {
    status: 'pending',
    reason: `仅摘要命中或来源单一（${LABEL[trust]}），等待 AI 或多源印证`,
    credibility
  };
}
