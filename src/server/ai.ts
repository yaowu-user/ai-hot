import type { Item } from '../shared/types.js';
import { sourceWeight } from './sources.js';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export function model(): string {
  return process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat';
}

export function enabled(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 免费模型常有瞬时 429 / 空输出（推理 token 吃满），这里做有限重试，避免整批判定丢失
async function chat(system: string, user: string, maxTokens = 1000): Promise<string> {
  if (!enabled()) throw new Error('未配置 OPENROUTER_API_KEY');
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
      '对每条候选内容做三项判断：',
      '1. relevant：是否真的围绕该关键词。排除同名不同义、仅顺带提及、纯广告软文。',
      '2. fake：是否存在虚假迹象。包括编造新闻、标题党、AI 生成的假消息、旧闻翻炒、营销号夸大、来源不可信。',
      '3. score：信息价值 0-100。官方发布、一手信源最高；二手转载居中；无来源最低。',
      'weight 是来源先验权重，sources 是交叉来源数，可作为参考但不要机械套用。',
      '只输出 JSON 数组，不要任何解释文字。格式：',
      '[{"id":"条目id","relevant":true,"fake":false,"fakeReason":"","score":80}]'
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
        score: Math.max(0, Math.min(100, Number(r.score) || 0))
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
      '- tags：最多 3 个中文标签。',
      '只输出 JSON 数组，不要任何解释文字。格式：',
      '[{"id":"条目id","score":88,"credibility":86,"summary":"一句话说清这条热点","tags":["大模型","开源"]}]'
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
        tags: Array.isArray(r.tags) ? r.tags.slice(0, 3).map((t) => String(t).slice(0, 12)) : []
      });
    }
  }
  // 全批次失败时抛错，让 runHotspots 进入规则降级；返回空数组会被误判为「AI 认为没有热点」
  if (batches > 0 && failed === batches) {
    throw new Error(`AI 调用全部失败（${failed} 批），请检查额度或网络`);
  }
  return results;
}
