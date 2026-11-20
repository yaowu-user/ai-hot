/**
 * 关键词匹配与内容质量的基础规则：
 * - 英文按词边界匹配，避免 AI 命中 Airlines / email / training
 * - 中文按短语匹配
 * - 负向词与低质文本识别
 * - 时效窗口
 */

const CJK = /[\u3400-\u9fff]/;

/** 用于 RSS 源侧过滤的 AI 相关性正则（英文词边界 + 中文短语） */
const ASCII_AI_TERMS = [
  'ai',
  'agi',
  'llm',
  'gpt',
  'chatgpt',
  'openai',
  'anthropic',
  'claude',
  'gemini',
  'deepseek',
  'copilot',
  'agent',
  'gpu',
  'nvidia',
  'machine learning',
  'neural network',
  'transformer'
];
const CJK_AI_TERMS = [
  '人工智能',
  '大模型',
  '智能体',
  '机器人',
  '算力',
  '芯片',
  '编程',
  '提示词',
  '多模态',
  '开源模型',
  '具身智能'
];

export const AI_RELEVANCE_RE = new RegExp(
  `(?:^|[^a-z0-9])(?:${ASCII_AI_TERMS.join('|')})(?:[^a-z0-9]|$)|(?:${CJK_AI_TERMS.join('|')})`,
  'i'
);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 常见监控词的近义词：用户盯「动漫」时，动画 / 漫画 / 新番 同样是他要的内容。
 * 只做少量明确映射，避免泛化过度。
 */
const TERM_ALIASES: Record<string, string[]> = {
  动漫: ['动画', '漫画', '番剧', '新番', '二次元', 'acg'],
  日本: ['日媒', '日方', '东京', '自民党', '日本首相'],
  智能体: ['agent', 'agentic', 'ai agent', 'ai代理', 'ai 代理'],
  大模型: ['llm', '基础模型'],
  芯片: ['半导体', 'gpu'],
  机器人: ['具身智能', 'robot']
};

function termsOf(term: string): string[] {
  const base = term.trim();
  if (!base) return [];
  const extra = TERM_ALIASES[base.toLowerCase()];
  return extra ? Array.from(new Set([base, ...extra])) : [base];
}

/** 垂直来源天然对应某个主题：共同网都是日本新闻，HotACG 都是动漫资讯 */
const SOURCE_TOPICS: Record<string, string[]> = {
  kyodo_cn: ['日本', '日本新闻'],
  hotacg: ['动漫', '二次元', '动画'],
  animecorner: ['动漫', '二次元', '动画']
};

/** 单个关键词的匹配正则：英文词边界，中文直接短语 */
function termRegex(term: string): RegExp | null {
  const text = term.trim();
  if (!text) return null;
  if (CJK.test(text)) return new RegExp(escapeRegExp(text), 'i');
  const body = escapeRegExp(text).replace(/\s+/g, '[\\s-]+');
  return new RegExp(`(^|[^a-z0-9])${body}([^a-z0-9]|$)`, 'i');
}

export function hasTerm(text: string, term: string): boolean {
  const re = termRegex(term);
  if (!re) return false;
  return re.test(String(text || ''));
}

export interface MatchInfo {
  titleHit: boolean;
  summaryHit: boolean;
  matched: boolean;
}

export function matchInfo(
  item: { title: string; summary: string; source?: string },
  term: string
): MatchInfo {
  let titleHit = false;
  let summaryHit = false;
  for (const word of termsOf(term)) {
    if (!titleHit && hasTerm(item.title, word)) titleHit = true;
    if (!summaryHit && hasTerm(item.summary, word)) summaryHit = true;
    if (titleHit && summaryHit) break;
  }
  // 垂直来源的主题命中：来源本身就是该主题的新闻源
  if (!titleHit && item.source) {
    const topics = SOURCE_TOPICS[item.source];
    if (topics && topics.includes(term.trim().toLowerCase())) titleHit = true;
  }
  return { titleHit, summaryHit, matched: titleHit || summaryHit };
}

/** 明显的广告、招聘、SEO 入口页等与情报无关的内容 */
const NEGATIVE_RE =
  /招聘|求职|校招|内推|面经|课程|训练营|培训班|优惠|折扣|促销|领取|免费领|薅羊毛|广告|软文|推广|带货|团购|官网入口|使用指南|注册教程|代充|账号出售|充值|加群|扫码|私信|公众号/i;

const SPAM_RE = /点击(阅读原文|关注)|关注公众号|微信(群|号)|QQ\s*群|回复关键词|领取资料/i;

export function looksLowQuality(title: string, summary = ''): boolean {
  const text = `${title} ${summary}`;
  if (String(title || '').trim().length < 6) return true;
  if (NEGATIVE_RE.test(text)) return true;
  if (SPAM_RE.test(text)) return true;
  return false;
}

/** 默认只收最近 72 小时的内容，避免旧闻翻炒 */
export function isRecent(publishedAt: string, hours = 72): boolean {
  const time = Date.parse(publishedAt);
  if (!Number.isFinite(time)) return true;
  return Date.now() - time <= hours * 3600 * 1000;
}
