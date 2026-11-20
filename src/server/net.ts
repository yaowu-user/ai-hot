/**
 * 礼貌抓取层：所有对外请求统一走这里。
 * - 同 host 串行 + 最小间隔（API 150ms / RSS 1000ms / HTML 1200ms，可被 robots 的 Crawl-delay 抬高）
 * - 全局并发上限、超时、429/5xx 指数退避
 * - HTML 抓取前检查 robots.txt（RFC 9309 子集：最长匹配优先、平局允许、4xx 允许、5xx 全禁、缓存 24h）
 */

import http from 'node:http';
import https from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

const UA = 'HotPulseBot/2.1 (+https://github.com/hotpulse; contact: local)';

const MAX_CONCURRENCY = 4;
const TIMEOUT_MS = 12000;
const MIN_INTERVAL = { api: 150, feed: 1000, html: 1200 } as const;
const ROBOTS_TTL = 24 * 3600 * 1000;

export type FetchKind = 'api' | 'feed' | 'html';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ── 并发控制 ─────────────────────────── */
let active = 0;
const waiters: Array<() => void> = [];

async function acquire(): Promise<void> {
  if (active < MAX_CONCURRENCY) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
}

function release(): void {
  const next = waiters.shift();
  // 直接把名额交给等待者，避免与新的调用者竞争
  if (next) next();
  else active -= 1;
}

/* ── 单 host 限频 ─────────────────────── */
const hostChain = new Map<string, Promise<void>>();
const hostState = new Map<string, { at: number; interval: number }>();

function gate(host: string, interval: number): Promise<void> {
  const prev = hostChain.get(host) ?? Promise.resolve();
  const run = prev.then(async () => {
    const state = hostState.get(host) ?? { at: 0, interval };
    state.interval = Math.max(state.interval, interval);
    const wait = state.at + state.interval * (1 + Math.random() * 0.35) - Date.now();
    if (wait > 0) await sleep(wait);
    state.at = Date.now();
    hostState.set(host, state);
  });
  hostChain.set(host, run.catch(() => undefined));
  return run;
}

/* ── robots.txt ───────────────────────── */
interface RobotsRule {
  allow: boolean;
  path: string;
}

interface RobotsRules {
  disallowAll: boolean;
  rules: RobotsRule[];
  crawlDelayMs: number;
}

const ALLOW_ALL: RobotsRules = { disallowAll: false, rules: [], crawlDelayMs: 0 };
const DISALLOW_ALL: RobotsRules = { disallowAll: true, rules: [], crawlDelayMs: 0 };
const robotsCache = new Map<string, { at: number; rules: RobotsRules }>();

function pathMatches(pattern: string, path: string): boolean {
  if (!pattern) return false;
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regexBody = body
    .split('*')
    .map((seg) => seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${regexBody}${anchored ? '$' : ''}`).test(path);
}

function selectGroup(text: string, botToken: string): RobotsRules {
  interface Group {
    agents: string[];
    rules: RobotsRule[];
    crawlDelayMs: number;
  }
  const groups: Group[] = [];
  let current: Group = { agents: [], rules: [], crawlDelayMs: 0 };

  const flush = () => {
    if (current.agents.length) groups.push(current);
    current = { agents: [], rules: [], crawlDelayMs: 0 };
  };

  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === 'user-agent') {
      if (current.rules.length || current.crawlDelayMs) flush();
      current.agents.push(value.toLowerCase());
    } else if (key === 'disallow' || key === 'allow') {
      if (current.agents.length) current.rules.push({ allow: key === 'allow', path: value });
    } else if (key === 'crawl-delay') {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) current.crawlDelayMs = Math.round(n * 1000);
    }
  }
  flush();

  const specific = groups.find((g) => g.agents.some((a) => a !== '*' && botToken.includes(a)));
  const wildcard = groups.find((g) => g.agents.includes('*'));
  const chosen = specific ?? wildcard;
  if (!chosen) return ALLOW_ALL;

  return {
    disallowAll: false,
    rules: chosen.rules.filter((r) => r.path),
    crawlDelayMs: chosen.crawlDelayMs
  };
}

function allowedBy(rules: RobotsRules, path: string): boolean {
  let best: RobotsRule | null = null;
  for (const rule of rules.rules) {
    if (!pathMatches(rule.path, path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

interface RawResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  location?: string;
}

/**
 * 用 Node 原生 http/https 发起请求。
 * 不使用全局 fetch（undici）：Node 24 在超时中断连接时会触发
 * Parser.finish 断言并直接杀死进程。
 */
function requestOnce(
  target: string,
  headers: Record<string, string>,
  timeoutMs: number,
  init?: { method?: string; body?: string }
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const method = init?.method || 'GET';
    const body = init?.body;
    const lib = target.startsWith('https:') ? https : http;
    const req = lib.request(
      target,
      {
        method,
        headers: {
          'User-Agent': UA,
          'Accept-Encoding': 'gzip, deflate, br',
          ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}),
          ...headers
        }
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location) {
          res.resume();
          finish(() =>
            resolve({
              status,
              headers: res.headers,
              body: Buffer.alloc(0),
              location: new URL(location, target).toString()
            })
          );
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 8 * 1024 * 1024) {
            res.destroy(new Error('响应内容过大'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => finish(() => resolve({ status, headers: res.headers, body: Buffer.concat(chunks) })));
        res.on('error', (err) => finish(() => reject(err)));
      }
    );

    req.setTimeout(timeoutMs, () => req.destroy(new Error(`请求超时（${timeoutMs}ms）`)));
    req.on('error', (err) => finish(() => reject(err)));
    req.end(body);
  });
}

function decompress(buf: Buffer, encoding: string): Buffer {
  const enc = encoding.toLowerCase();
  try {
    if (enc.includes('br')) return brotliDecompressSync(buf);
    if (enc.includes('gzip')) return gunzipSync(buf);
    if (enc.includes('deflate')) return inflateSync(buf);
  } catch {
    // 压缩头与实际内容不符时退回原始字节
  }
  return buf;
}

async function send(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  init?: { method?: string; body?: string }
): Promise<{ status: number; text: string; url: string; contentType: string }> {
  let current = url;
  for (let hop = 0; hop < 4; hop += 1) {
    const res = await requestOnce(current, headers, timeoutMs, init);
    if (res.location) {
      current = res.location;
      continue;
    }
    const contentType = String(res.headers['content-type'] || '');
    const raw = decompress(res.body, String(res.headers['content-encoding'] || ''));
    return { status: res.status, text: decode(raw, contentType), url: current, contentType };
  }
  throw new Error('重定向次数过多');
}

function decode(buf: Uint8Array, contentType: string): string {
  const match = /charset=([^;]+)/i.exec(contentType);
  const charset = (match?.[1] || 'utf-8').trim().replace(/["']/g, '').toLowerCase();
  try {
    return new TextDecoder(charset).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

async function getRobots(origin: string): Promise<RobotsRules> {
  const cached = robotsCache.get(origin);
  if (cached && Date.now() - cached.at < ROBOTS_TTL) return cached.rules;

  let rules: RobotsRules;
  try {
    await gate(new URL(origin).hostname, MIN_INTERVAL.feed);
    await acquire();
    try {
      const res = await send(`${origin}/robots.txt`, {}, 8000);
      if (res.status >= 500) rules = DISALLOW_ALL;
      else if (res.status >= 400) rules = ALLOW_ALL;
      else rules = selectGroup(res.text, 'hotpulsebot');
    } finally {
      release();
    }
  } catch {
    rules = DISALLOW_ALL;
  }
  robotsCache.set(origin, { at: Date.now(), rules });
  return rules;
}

/* ── 对外接口 ─────────────────────────── */
export interface FetchOptions {
  kind?: FetchKind;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  /** 少数公开接口（如掘金推荐流）只接受 POST */
  method?: 'GET' | 'POST';
  body?: string;
}

export interface FetchResult {
  status: number;
  text: string;
  url: string;
  contentType: string;
}

export async function politeFetch(url: string, options: FetchOptions = {}): Promise<FetchResult> {
  const kind = options.kind ?? 'feed';
  const retries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const target = new URL(url);

  let robots: RobotsRules | null = null;
  if (kind === 'html') {
    robots = await getRobots(target.origin);
    if (robots.disallowAll) throw new Error(`robots.txt 不可用，跳过 ${target.hostname}`);
    if (!allowedBy(robots, target.pathname + target.search)) {
      throw new Error(`robots.txt 禁止抓取 ${target.pathname}`);
    }
  }

  const interval = Math.max(MIN_INTERVAL[kind], robots?.crawlDelayMs ?? 0);
  let lastErr: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    await gate(target.hostname, interval);
    await acquire();
    let result: FetchResult | null = null;
    try {
      result = await send(
        url,
        { Accept: '*/*', ...options.headers },
        timeoutMs,
        options.method || options.body ? { method: options.method, body: options.body } : undefined
      );
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e));
    } finally {
      release();
    }

    if (result) {
      if ((result.status === 429 || result.status >= 500) && attempt < retries) {
        await sleep(800 * 2 ** attempt + Math.random() * 300);
        continue;
      }
      return result;
    }
    if (attempt < retries) await sleep(800 * 2 ** attempt + Math.random() * 300);
  }

  throw lastErr ?? new Error(`请求失败：${url}`);
}

export async function politeFetchText(url: string, options: FetchOptions = {}): Promise<string> {
  const res = await politeFetch(url, options);
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  return res.text;
}

export async function politeFetchJSON<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const text = await politeFetchText(url, { kind: 'api', ...options });
  return JSON.parse(text) as T;
}
