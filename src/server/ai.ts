import type { Item } from '../shared/types.js';
import { sourceWeight } from './sources.js';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export function model(): string {
  return process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat';
}

// 免费额度耗尽后继续请求只会拖慢整轮扫描，命中后暂停 AI 30 分钟
let cooldownUntil = 0;

export function enabled(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY) && Date.now() >= cooldownUntil;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 免费模型常有瞬时 429 / 空输出（推理 token 吃满），这里做有限重试，避免整批判定丢失
async function chat(system: string, user: string, maxTokens = 1000): Promise<string> {
  if (!enabled()) throw new Error('AI 不可用（未配置 Key 或额度冷却中）');
  let lastErr: Error | null = null;
  let tokens = maxTokens;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let res: Response;
    try {
      res = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'HTTP-Referer': 'http://localhost:8787',
          'X-Title': 'HotPulse'
        },
        body: JSON.stringify({
          model: model(),
          temperature: 0.2,
          max_tokens: tokens,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user }
          ]
        }),
        signal: AbortSignal.timeout(90000)
      });
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e));
      if (attempt < 3) {
        await sleep(attempt * 1200);
        continue;
      }
      throw lastErr;
    }

    if (!res.ok) {
      const text = await res.text();
      lastErr = new Error(`OpenRouter ${res.status}: ${text.slice(0, 200)}`);
      // 免费额度按天重置，重试没有意义
      if (res.status === 429 && /free-models-per-day|credits/i.test(text)) {
        cooldownUntil = Date.now() + 30 * 60 * 1000;
        throw new Error('OpenRouter 429：免费额度已用尽，AI 暂停 30 分钟');
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await sleep(attempt * 1500);
        continue;
      }
      throw lastErr;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content || '';
    if (content.trim()) return content;

    lastErr = new Error('AI 返回空内容');
    tokens = Math.round(tokens * 1.6);
    if (attempt < 3) await sleep(800);
  }

  throw lastErr || new Error('AI 请求失败');
}

function parseJSON(text: string): Array<Record<string, unknown>> {
  if (!text) return [];
  const s = String(text)
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) return [];
  try {
    const arr: unknown = JSON.parse(s.slice(start, end + 1));
    return Array.isArray(arr) ? (arr as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export interface SignalVerdict {
  id: string;
  relevant: boolean;
  fake: boolean;
  fakeReason: string;
  score: number;
  credibility: number;
  reason: string;
}

/** 关键词信号判定：相关性 + 真伪 + 价值分 */
export async function judgeSignals(keyword: string, items: Item[]): Promise<SignalVerdict[]> {
  const results: SignalVerdict[] = [];
  const today = new Date().toISOString().slice(0, 10);
  let batches = 0;
  let failed = 0;
  for (const batch of chunk(items, 8)) {
    batches += 1;
    const payload = batch.map((it) => ({
      id: it.id,
      title: it.title.slice(0, 120),
      summary: (it.summary || '').slice(0, 180),
      source: it.sourceName,
      weight: sourceWeight(it.source),
      sources: it.refs.length,
      time: it.publishedAt
    }));
    const system = [
      '你是严谨的 AI 科技情报审核员，帮助博主甄别信息真伪。',
      `当前日期：${today}。不要仅因发布日期靠后或超出你的训练数据就判定为假。`,
      `用户正在监控关键词：「${keyword}」。`,
      '对每条候选内容做四项判断：',
      '1. relevant：是否真的围绕该关键词。排除同名不同义、仅顺带提及、纯广告软文。标题未提及、只在摘要里带过的一律从严。',
      '2. fake：是否存在虚假迹象。包括编造新闻、标题党、AI 生成的假消息、旧闻翻炒、营销号夸大、来源不可信。',
      '3. score：信息价值 0-100。官方发布、一手信源最高；二手转载居中；无来源最低。',
      '4. credibility：可信度 0-100。官方一手、多源独立报道高分；单一来源的爆料、传闻、夸张标题低分。',
      '5. reason：用一句中文说明判断依据，30-50 字，讲清为什么相关、价值在哪；不相关时说明原因。',
      '原则是宁缺毋滥：拿不准就判 relevant=false，或把 credibility 打低。',
      'weight 是来源先验权重，sources 是交叉来源数，可作为参考但不要机械套用。',
      '只输出 JSON 数组，不要任何解释文字。格式：',
      '[{"id":"条目id","relevant":true,"fake":false,"fakeReason":"","score":80,"credibility":85,"reason":"官方发布新模型，信息一手且细节完整，值得关注"}]'
    ].join('\n');
    let text: string;
    try {
      text = await chat(system, JSON.stringify(payload), 3500);
    } catch (e) {
      // 单批失败不影响其他批，未判定的条目走降级逻辑
      failed += 1;
      console.warn(
        `[HOTPULSE] 信号判定批次失败（${keyword}）：${e instanceof Error ? e.message : e}`
      );
      continue;
    }
    for (const r of parseJSON(text)) {
      if (!r || !r.id) continue;
      results.push({
        id: String(r.id),
        relevant: Boolean(r.relevant),
        fake: Boolean(r.fake),
        fakeReason: String(r.fakeReason || '').slice(0, 120),
        score: Math.max(0, Math.min(100, Number(r.score) || 0)),
        credibility: Math.max(0, Math.min(100, Number(r.credibility) || 0)),
        reason: String(r.reason || '').slice(0, 160)
      });
    }
  }
  // 全部批次失败时必须抛出，调用方才能感知并切换到降级排序；
  // 返回空数组会被误认为「AI 认为没有值得收录的内容」
  if (batches > 0 && failed === batches) {
    throw new Error(`AI 调用全部失败（${failed} 批），请检查额度或网络`);
  }
  return results;
}

export interface HotspotVerdict {
  id: string;
  score: number;
  credibility: number;
  summary: string;
  tags: string[];
  reason: string;
}

/** 领域热点判定：挑出值得关注的内容，生成中文摘要、标签与可信度 */
export async function judgeHotspots(domain: string, items: Item[]): Promise<HotspotVerdict[]> {
  const results: HotspotVerdict[] = [];
  const today = new Date().toISOString().slice(0, 10);
  let batches = 0;
  let failed = 0;
  for (const batch of chunk(items, 10)) {
    batches += 1;
    const payload = batch.map((it) => ({
      id: it.id,
      title: it.title.slice(0, 120),
      summary: (it.summary || '').slice(0, 200),
      source: it.sourceName,
      weight: sourceWeight(it.source),
      sources: it.refs.length,
      publishers: it.refs.map((r) => r.sourceName).slice(0, 4),
      time: it.publishedAt
    }));
    const system = [
      '你是 AI 领域的热点编辑，服务对象是 AI 编程博主。',
      `当前日期：${today}。不要仅因发布日期靠后或超出你的训练数据就判定为假。`,
      `当前监控领域：「${domain}」。`,
      '从候选内容中挑出真正值得关注的条目：模型发布与更新、新产品与新工具、重要论文与开源项目、行业大事。',
      '忽略：无关内容、纯营销稿、低价值讨论、重复报道。',
      '对每条入选内容输出：',
      '- score：热度与重要度 0-100；',
      '- credibility：可信度 0-100。综合来源层级（weight）、交叉来源数（sources）、是否官方一手、措辞是否像传闻或标题党。多源独立报道应显著加分；单一来源的爆料、传闻、夸张标题应显著减分；',
      '- summary：不超过 40 字的中文摘要；',
      '- tags：最多 3 个中文标签；',
      '- reason：用一句中文说明为什么值得看，30-50 字。',
      '只输出 JSON 数组，不要任何解释文字。格式：',
      '[{"id":"条目id","score":88,"credibility":86,"summary":"一句话说清这条热点","tags":["大模型","开源"],"reason":"官方发布且多源印证，直接影响 AI 编程工作流"}]'
    ].join('\n');
    let text: string;
    try {
      text = await chat(system, JSON.stringify(payload), 4500);
    } catch (e) {
      failed += 1;
      console.warn(
        `[HOTPULSE] 热点判定批次失败（${domain}）：${e instanceof Error ? e.message : e}`
      );
      continue;
    }
    for (const r of parseJSON(text)) {
      if (!r || !r.id) continue;
      results.push({
        id: String(r.id),
        score: Math.max(0, Math.min(100, Number(r.score) || 0)),
        credibility: Math.max(0, Math.min(100, Number(r.credibility) || 0)),
        summary: String(r.summary || '').slice(0, 120),
        tags: Array.isArray(r.tags) ? r.tags.slice(0, 3).map((t) => String(t).slice(0, 12)) : [],
        reason: String(r.reason || '').slice(0, 160)
      });
    }
  }
  // 全批次失败时抛错，让 runHotspots 进入规则降级；返回空数组会被误判为「AI 认为没有热点」
  if (batches > 0 && failed === batches) {
    throw new Error(`AI 调用全部失败（${failed} 批），请检查额度或网络`);
  }
  return results;
}

/**
 * 全文摘要：给入选条目生成 100-150 字总结，让用户不跳转原文也能判断价值。
 * 失败时返回空 Map，调用方用正文开头兜底。
 */
export async function summarizeArticles(items: Item[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!items.length || !enabled()) return out;

  for (const batch of chunk(items, 4)) {
    const payload = batch.map((it) => ({
      id: it.id,
      title: it.title.slice(0, 120),
      text: (it.content || it.summary || '').slice(0, 2600)
    }));
    const system = [
      '你是科技情报编辑，服务对象是 AI 行业从业者。',
      '下面每条包含文章标题与正文节选，请为每条写一段中文摘要，100-150 字。',
      '要求：',
      '1. 只陈述正文里的关键信息：发生了什么、涉及哪家公司或产品、关键数字与时间、影响是什么；',
      '2. 不评论、不推测、不使用标题党措辞；',
      '3. 信息不足时按已知内容概括，不要编造；',
      '只输出 JSON 数组，不要任何解释文字。格式：',
      '[{"id":"条目id","summary":"一百字左右的中文摘要"}]'
    ].join('\n');

    let text: string;
    try {
      text = await chat(system, JSON.stringify(payload), 2600);
    } catch (e) {
      console.warn(`[HOTPULSE] 全文摘要失败：${e instanceof Error ? e.message : e}`);
      continue;
    }
    for (const r of parseJSON(text)) {
      if (!r || !r.id) continue;
      const summary = String(r.summary || '').trim();
      if (summary) out.set(String(r.id), summary.slice(0, 220));
    }
  }
  return out;
}
