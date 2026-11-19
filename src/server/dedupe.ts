import type { Item, SourceRef } from '../shared/types.js';

/** 常见跟踪参数，参与 URL 规范化时剔除 */
const TRACKING_PARAMS = [
  /^utm_/i,
  /^fbclid$/i,
  /^gclid$/i,
  /^spm$/i,
  /^from$/i,
  /^ref$/i,
  /^source$/i,
  /^share_/i,
  /^mc_cid$/i,
  /^mc_eid$/i
];

/**
 * URL 规范化：去跟踪参数、去 hash、去尾部斜杠、query 排序。
 * 搜索引擎的跳转链接无法在不额外请求的情况下还原，返回空串表示不参与 URL 去重。
 */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(String(raw || '').trim());
    if (/^news\.google\.com$/i.test(u.hostname)) return '';
    u.hash = '';
    u.host = u.hostname.toLowerCase().replace(/^www\./, '');
    const params = [...u.searchParams.entries()]
      .filter(([key]) => !TRACKING_PARAMS.some((re) => re.test(key)))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const query = new URLSearchParams(params).toString();
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.host}${path}${query ? `?${query}` : ''}`;
  } catch {
    return '';
  }
}

/** 标题指纹：去媒体后缀、去标点空白、统一小写 */
export function titleFingerprint(title: string): string {
  const text = String(title || '')
    .replace(/&[a-z]+;/gi, ' ')
    // 去掉 "标题 - 媒体名" / "标题｜媒体名" 这类聚合站后缀
    .replace(/\s+[-–—|｜]\s+[^-–—|｜]{2,24}$/u, ' ')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\p{Z}\s]+/gu, '');
  return text.replace(/[^\p{L}\p{N}]/gu, '');
}

/** 搜索引擎 RSS 的标题通常是「标题 - 媒体名」，拆出出版商名称 */
export function splitPublisher(title: string): { title: string; publisher: string } {
  const text = String(title || '').trim();
  const match = /^(.*\S)\s+[-–—]\s+([^-–—]{2,24})$/u.exec(text);
  if (match) return { title: match[1].trim(), publisher: match[2].trim() };
  return { title: text, publisher: '' };
}

function bigrams(text: string): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i < text.length - 1; i += 1) set.add(text.slice(i, i + 2));
  return set;
}

/** 字符二元组 Dice 系数，0-1 */
export function titleSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
  if (ratio < 0.6) return 0;
  const setB = bigrams(b);
  let hit = 0;
  for (const gram of bigrams(a)) if (setB.has(gram)) hit += 1;
  return (2 * hit) / (bigrams(a).size + setB.size || 1);
}

function sameStory(a: Item, b: Item, fp: string): boolean {
  const afp = a.fingerprint || titleFingerprint(a.title);
  if (afp && fp && afp === fp) return true;
  const au = canonicalUrl(a.url);
  const bu = canonicalUrl(b.url);
  if (au && bu && au === bu) return true;
  if (afp.length < 8 || fp.length < 8) return false;
  return titleSimilarity(afp, fp) >= 0.82;
}

function unionRefs(a: SourceRef[], b: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  const out: SourceRef[] = [];
  for (const ref of [...a, ...b]) {
    const key = `${ref.source}|${ref.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
    if (out.length >= 8) break;
  }
  return out;
}

function mergeTwo(a: Item, b: Item): Item {
  // 有真实文章地址的记录优先作为主记录（搜索引擎跳转链接让位）
  const preferB = !canonicalUrl(a.url) && Boolean(canonicalUrl(b.url));
  const primary = preferB ? b : a;
  const secondary = preferB ? a : b;
  const earliest =
    Date.parse(primary.publishedAt) <= Date.parse(secondary.publishedAt)
      ? primary.publishedAt
      : secondary.publishedAt;

  return {
    ...primary,
    fingerprint: primary.fingerprint || secondary.fingerprint,
    summary: primary.summary.length >= secondary.summary.length ? primary.summary : secondary.summary,
    publishedAt: Number.isFinite(Date.parse(earliest)) ? earliest : primary.publishedAt,
    refs: unionRefs(primary.refs, secondary.refs)
  };
}

/** 同轮采集结果的多源合并：URL 规范化 + 标题指纹 + 近似标题三路判重 */
export function mergeItems(items: Item[]): Item[] {
  const out: Item[] = [];
  const index = new Map<string, number>();

  for (const item of items) {
    const fp = item.fingerprint || titleFingerprint(item.title);
    const cu = canonicalUrl(item.url);
    let pos = -1;

    for (const key of [fp && `f:${fp}`, cu && `u:${cu}`]) {
      if (!key) continue;
      const found = index.get(key);
      if (found !== undefined) {
        pos = found;
        break;
      }
    }

    if (pos === -1 && out.length < 500) {
      for (let i = 0; i < out.length; i += 1) {
        // 近似标题只用于跨源合并；同源条目仅按 URL/指纹精确判重，避免相似仓库名被误合并
        if (out[i].source === item.source) continue;
        if (sameStory(out[i], item, fp)) {
          pos = i;
          break;
        }
      }
    }

    if (pos === -1) {
      out.push(item);
      if (fp) index.set(`f:${fp}`, out.length - 1);
      if (cu) index.set(`u:${cu}`, out.length - 1);
      continue;
    }

    const merged = mergeTwo(out[pos], item);
    out[pos] = merged;
    const mergedFp = merged.fingerprint || titleFingerprint(merged.title);
    const mergedUrl = canonicalUrl(merged.url);
    if (mergedFp) index.set(`f:${mergedFp}`, pos);
    if (mergedUrl) index.set(`u:${mergedUrl}`, pos);
  }

  return out;
}
