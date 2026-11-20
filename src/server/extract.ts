import * as cheerio from 'cheerio';
import type { Item } from '../shared/types.js';
import { politeFetch } from './net.js';

const MAX_CONTENT = 6000;
const MIN_CONTENT = 160;

/** 这些地址本身不是文章正文，抓了也没意义 */
const SKIP_HOSTS = [
  /^news\.ycombinator\.com$/,
  /^twitter\.com$/,
  /^x\.com$/,
  /^youtube\.com$/,
  /^youtu\.be$/,
  /^news\.google\.com$/
];

function normalize(text: string): string {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** 按句子或段落边界截断，避免半句话 */
function clip(text: string, max = MAX_CONTENT): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const marks = ['。', '！', '？', '\n'].map((m) => cut.lastIndexOf(m));
  const dotSpace = cut.lastIndexOf('. ');
  if (dotSpace > 0) marks.push(dotSpace + 1);
  const end = Math.max(...marks);
  return (end > max * 0.6 ? cut.slice(0, end + 1) : cut).trim();
}

/** 从 HTML 中提取正文段落 */
function fromPage(html: string, url: string): string {
  const $ = cheerio.load(html);
  $(
    'script, style, noscript, svg, iframe, form, nav, header, footer, aside, button, .ad, .ads, .advert, .share, .comments, .comment'
  ).remove();

  const host = new URL(url).hostname.replace(/^www\./, '');
  // arXiv 摘要页结构固定
  if (/(^|\.)arxiv\.org$/.test(host)) {
    return clip(normalize($('#abstract, blockquote.abstract').first().text()));
  }

  const selectors = [
    'article',
    'main',
    '[role="main"]',
    '.article-content',
    '.post-content',
    '.entry-content',
    '.article-body',
    '#articleContent',
    '#content',
    '.content',
    'body'
  ];

  let best = '';
  for (const sel of selectors) {
    const el = $(sel).first();
    if (!el.length) continue;
    const paragraphs = el
      .find('p')
      .map((_, p) => normalize($(p).text()))
      .get()
      .filter((t) => t.length >= 24);
    const text = paragraphs.length >= 2 ? paragraphs.join('\n') : normalize(el.text());
    if (text.length > best.length) best = text;
    if (best.length >= 1500) break;
  }
  return clip(best);
}

/** GitHub 仓库页没有正文，直接取 README 原文 */
async function githubReadme(url: string): Promise<string> {
  const match = /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/?#]+)/i.exec(url);
  if (!match) return '';
  const base = `https://raw.githubusercontent.com/${match[1]}/${match[2]}/HEAD/`;
  for (const file of ['README.md', 'README.rst', 'readme.md']) {
    try {
      const res = await politeFetch(base + file, { kind: 'api', timeoutMs: 12000, retries: 0 });
      if (res.status !== 200 || res.text.trim().length < 80) continue;
      const text = res.text
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/^#{1,6}\s*/gm, '');
      return clip(normalize(text));
    } catch {
      // 换下一个候选文件名
    }
  }
  return '';
}

/** 抓取条目对应文章的正文节选；失败或内容过短时返回空串 */
export async function fetchArticle(item: Item): Promise<string> {
  const url = String(item.url || '');
  if (!/^https?:\/\//i.test(url)) return '';

  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
  if (SKIP_HOSTS.some((re) => re.test(host))) return '';
  if (host === 'github.com') return githubReadme(url);

  try {
    const res = await politeFetch(url, { kind: 'html', timeoutMs: 15000, retries: 1 });
    if (res.status >= 400) return '';
    if (/json|image|pdf|octet-stream/i.test(res.contentType || '')) return '';
    const text = fromPage(res.text, res.url || url);
    return text.length >= MIN_CONTENT ? text : '';
  } catch {
    return '';
  }
}

/** 正文开头作为摘要兜底，保证摘要短于正文 */
export function leadDigest(content: string, fallback = ''): string {
  const text = normalize(content).replace(/\n+/g, ' ');
  if (!text) return String(fallback || '').slice(0, 220);
  if (text.length <= 220) return text;
  const cut = text.slice(0, 220);
  const end = Math.max(
    cut.lastIndexOf('。'),
    cut.lastIndexOf('！'),
    cut.lastIndexOf('？'),
    cut.lastIndexOf('. ')
  );
  return end > 80 ? cut.slice(0, end + 1).trim() : `${cut.trim()}…`;
}
