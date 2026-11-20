import type { Hotspot, Item, Signal } from '../shared/types.js';
import * as ai from './ai.js';
import { fetchArticle, leadDigest } from './extract.js';
import * as store from './store.js';

/** 单轮最多补多少篇正文，避免拖慢扫描 */
const MAX_PER_RUN = 24;
const CONCURRENCY = 3;

/**
 * 为入选条目抓取正文并生成全文摘要。
 * rows 会补上 content / digest / digestAi，供列表与邮件直接使用。
 * 返回实际抓到的正文数量。
 */
export async function enrichSelection(items: Item[], rows: Array<Signal | Hotspot>): Promise<number> {
  const byId = new Map(items.map((it) => [it.id, it]));
  const targets: Item[] = [];
  for (const row of rows) {
    const it = byId.get(row.itemId);
    if (it && !targets.includes(it)) targets.push(it);
  }
  if (!targets.length) return 0;

  const pending = targets.filter((it) => !it.content).slice(0, MAX_PER_RUN);
  let fetched = 0;
  for (let i = 0; i < pending.length; i += CONCURRENCY) {
    const batch = pending.slice(i, i + CONCURRENCY);
    const texts = await Promise.all(batch.map((it) => fetchArticle(it)));
    batch.forEach((it, idx) => {
      if (texts[idx]) {
        it.content = texts[idx];
        fetched += 1;
      }
    });
  }

  const needDigest = targets.filter((it) => it.content && !it.digest);
  let aiSummaries = new Map<string, string>();
  if (needDigest.length) {
    try {
      aiSummaries = await ai.summarizeArticles(needDigest);
    } catch (e) {
      console.warn(`[HOTPULSE] 全文摘要失败：${e instanceof Error ? e.message : e}`);
    }
  }

  const writes: Array<Pick<Item, 'id' | 'content' | 'digest' | 'digestAi'>> = [];
  for (const it of targets) {
    if (it.content) {
      const summary = aiSummaries.get(it.id);
      if (summary) {
        it.digest = summary;
        it.digestAi = true;
      } else if (!it.digestAi) {
        // 没有 AI 摘要时用正文开头兜底，并覆盖早先仅基于来源摘要的兜底值
        it.digest = leadDigest(it.content, it.summary);
      }
    } else if (!it.digest && it.summary) {
      // 正文抓不到时，至少保留来源摘要，别让列表空着
      it.digest = String(it.summary).slice(0, 220);
      it.digestAi = false;
    }
    if (it.content || it.digest) {
      writes.push({ id: it.id, content: it.content, digest: it.digest, digestAi: it.digestAi });
    }
  }
  await store.setItemEnrichment(writes);

  for (const row of rows) {
    const it = byId.get(row.itemId);
    if (!it) continue;
    row.publishedAt = it.publishedAt;
    row.fetchedAt = it.fetchedAt;
    row.originalSummary = it.summary;
    row.content = it.content;
    row.digest = it.digest;
    row.digestAi = it.digestAi;
  }

  return fetched;
}
