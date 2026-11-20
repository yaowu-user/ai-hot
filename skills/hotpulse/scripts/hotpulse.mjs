#!/usr/bin/env node
/**
 * HOTPULSE Agent CLI
 * 供任意 AI Agent / 脚本调用本地热点服务，输出稳定 JSON。
 * 零第三方依赖，要求 Node.js 18+（使用内置 fetch）。
 */

import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = resolve(HERE, '..');

/* ── 参数解析 ─────────────────────────── */
const argv = process.argv.slice(2);
const command = argv[0] || 'help';
const flags = Object.create(null);
const positionals = [];

for (let i = 1; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--') {
    positionals.push(...argv.slice(i + 1));
    break;
  }
  if (!arg.startsWith('--')) {
    positionals.push(arg);
    continue;
  }
  const key = arg.slice(2);
  if (key === 'no-notify') {
    flags.notify = false;
    continue;
  }
  if (key === 'include-pending') {
    flags['include-pending'] = true;
    continue;
  }
  const next = argv[i + 1];
  if (next === undefined || next.startsWith('--')) {
    flags[key] = true;
    continue;
  }
  flags[key] = next;
  i += 1;
}

const BASE = String(flags.url || process.env.HOTPULSE_URL || 'http://localhost:8787').replace(/\/+$/, '');

/* ── 基础工具 ─────────────────────────── */
function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function fail(message, hints = []) {
  print({ ok: false, error: message, hints });
  process.exitCode = 1;
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function has(value) {
  return String(value ?? '').toLowerCase().includes(String(flags.q ?? '').toLowerCase());
}

function includesCI(haystack, needle) {
  return String(haystack ?? '').toLowerCase().includes(String(needle ?? '').toLowerCase());
}

/** 时间过滤：24h / 90m / 7d / 纯数字按小时 / ISO 日期，默认不过滤 */
function sinceMs(value) {
  if (!value) return 0;
  const m = /^(\d+)(m|h|d)$/i.exec(String(value));
  if (m) {
    const unit = { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2].toLowerCase()];
    return Date.now() - Number(m[1]) * unit;
  }
  if (/^\d+$/.test(String(value))) return Date.now() - Number(value) * 3_600_000;
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? t : 0;
}

/** 优先按发布时间，其次按入库时间 */
function stamp(x) {
  return Date.parse(x?.publishedAt || x?.createdAt || '') || 0;
}

function iso(value) {
  const t = Date.parse(String(value || ''));
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}

function local(value) {
  const t = Date.parse(String(value || ''));
  if (!Number.isFinite(t)) return '—';
  return new Date(t).toLocaleString('zh-CN', { hour12: false });
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function statusFilter() {
  const raw = String(flags.status || '').toLowerCase();
  if (raw === 'all' || raw === 'pending' || raw === 'verified') return raw;
  return flags['include-pending'] ? 'all' : 'verified';
}

/* ── HTTP ─────────────────────────────── */
async function request(path, options = {}) {
  const timeoutSec = num(flags.timeout, options.timeout ?? 120);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutSec * 1000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const raw = await res.text();
    let data;
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = { raw };
    }
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.hints = data.hints || [];
      throw err;
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') {
      throw new Error(`请求超时（${timeoutSec}s）：${path}。扫描类命令可加 --timeout 300`);
    }
    if (e.cause && e.cause.code === 'ECONNREFUSED') {
      throw new Error(`HOTPULSE 服务未启动（${BASE}）。请在项目根目录执行 npm start 后重试`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ── 视图裁剪：默认只给 Agent 必要字段，--full 才带正文 ── */
function signalView(s, full = false) {
  const view = {
    id: s.id,
    status: s.status,
    keyword: s.keyword,
    domain: s.domain,
    title: s.title,
    url: s.url,
    source: s.source,
    lang: s.lang,
    score: s.score,
    credibility: s.credibility,
    aiChecked: Boolean(s.aiChecked),
    aiReason: s.aiReason || '',
    publishedAt: iso(s.publishedAt),
    fetchedAt: iso(s.fetchedAt),
    trust: s.trust || 'unknown',
    publishers: s.publishers ?? (Array.isArray(s.refs) ? s.refs.length : 0),
    digest: s.digest || '',
    digestAi: Boolean(s.digestAi),
    summary: s.originalSummary || '',
    metrics: s.metrics || {}
  };
  if (full) {
    view.reason = s.reason || '';
    view.notify = s.notify !== false;
    view.content = s.content || '';
    view.refs = s.refs || [];
  }
  return view;
}

function hotspotView(h, full = false) {
  const view = {
    id: h.id,
    status: h.status,
    domain: h.domain,
    title: h.title,
    url: h.url,
    source: h.source,
    lang: h.lang,
    score: h.score,
    credibility: h.credibility,
    aiChecked: Boolean(h.aiChecked),
    aiReason: h.aiReason || '',
    publishedAt: iso(h.publishedAt),
    fetchedAt: iso(h.fetchedAt),
    trust: h.trust || 'unknown',
    publishers: h.publishers ?? h.sources ?? (Array.isArray(h.refs) ? h.refs.length : 0),
    summary: h.summary || h.originalSummary || '',
    digest: h.digest || '',
    digestAi: Boolean(h.digestAi),
    tags: h.tags || [],
    metrics: h.metrics || {}
  };
  if (full) {
    view.reason = h.reason || '';
    view.content = h.content || '';
    view.refs = h.refs || [];
  }
  return view;
}

function applyFilters(list, kind, status) {
  const since = sinceMs(flags.since);
  let out = (list || []).filter((x) => status === 'all' || x.status === status);
  if (since) out = out.filter((x) => stamp(x) >= since);
  const minScore = num(flags['min-score'], 0);
  if (minScore > 0) out = out.filter((x) => Number(x.score) >= minScore);
  if (flags.source) out = out.filter((x) => includesCI(x.source, flags.source));
  if (flags.q) out = out.filter((x) => [x.title, x.summary, x.originalSummary, x.digest, x.aiReason].some((v) => has(v)));
  if (flags.domain) out = out.filter((x) => includesCI(x.domain, flags.domain));
  if (kind === 'signals' && flags.keyword) out = out.filter((x) => includesCI(x.keyword, flags.keyword));
  if (kind === 'hotspots' && flags.tag) out = out.filter((x) => (x.tags || []).some((t) => includesCI(t, flags.tag)));
  return out;
}

function sortList(list, kind) {
  const sort = String(flags.sort || (kind === 'hotspots' ? 'score' : 'time'));
  const copy = [...list];
  if (sort === 'score') return copy.sort((a, b) => Number(b.score) - Number(a.score) || stamp(b) - stamp(a));
  return copy.sort((a, b) => stamp(b) - stamp(a) || Number(b.score) - Number(a.score));
}

function queryHints(state, kind, rawList, status) {
  const hints = [];
  if (!state.status || !state.status.aiEnabled) {
    hints.push('AI 未启用或额度不可用：score 来自来源权重与时效规则，aiReason 为空');
  }
  const pending = (rawList || []).filter((x) => x.status === 'pending').length;
  if (pending > 0 && status === 'verified') {
    hints.push(`另有 ${pending} 条待确认内容未显示，需要时加 --include-pending`);
  }
  if (!(rawList || []).length) hints.push('暂无数据：先运行 scan --type all 抓取最新内容');
  return hints;
}

/* ── 命令 ─────────────────────────────── */
async function cmdStatus() {
  const state = await request('/api/state', { timeout: 30 });
  print({
    ok: true,
    service: BASE,
    status: state.status,
    stats: state.stats,
    settings: {
      domains: state.settings?.domains || [],
      collectIntervalMin: state.settings?.collectIntervalMin,
      hotspotIntervalMin: state.settings?.hotspotIntervalMin,
      emailEnabled: Boolean(state.settings?.email?.enabled),
      emailTo: state.settings?.email?.to || ''
    },
    keywords: (state.keywords || []).length,
    latest: {
      signal: state.signals?.[0]?.createdAt || '',
      hotspot: state.hotspots?.[0]?.createdAt || ''
    }
  });
}

async function cmdDoctor() {
  const checks = [];
  let health;
  try {
    health = await request('/api/health', { timeout: 10 });
    checks.push({ name: '服务连通', ok: true, critical: true, detail: BASE });
  } catch (e) {
    checks.push({ name: '服务连通', ok: false, critical: true, detail: e.message });
    return finishDoctor(checks);
  }

  checks.push({
    name: 'AI 核验',
    ok: Boolean(health.aiEnabled),
    critical: false,
    detail: health.aiEnabled ? `已启用（${health.model || '未知模型'}）` : '未启用，当前为规则排序'
  });
  checks.push({
    name: '空闲状态',
    ok: !health.busy,
    critical: false,
    detail: health.busy ? '正在执行任务，查询到的可能是上一轮数据' : '空闲'
  });

  let state = null;
  try {
    state = await request('/api/state', { timeout: 30 });
    checks.push({ name: '状态读取', ok: true, critical: true, detail: '/api/state 正常' });
  } catch (e) {
    checks.push({ name: '状态读取', ok: false, critical: true, detail: e.message });
    return finishDoctor(checks, health);
  }

  const interval = num(state.settings?.collectIntervalMin, 15);
  const last = Date.parse(health.lastCollectAt || '');
  const ageMin = Number.isFinite(last) ? Math.round((Date.now() - last) / 60_000) : null;
  if (ageMin === null && health.busy) {
    checks.push({ name: '采集新鲜度', ok: true, critical: false, detail: '正在执行首次采集' });
  } else {
    checks.push({
      name: '采集新鲜度',
      ok: ageMin !== null && ageMin <= interval * 2,
      critical: false,
      detail: ageMin === null ? '还没有采集记录' : `上次采集 ${ageMin} 分钟前（阈值 ${interval * 2} 分钟）`
    });
  }

  const lastRun = (state.runs || [])[0];
  const runErrors = lastRun?.errors || [];
  checks.push({
    name: '最近一轮任务',
    ok: runErrors.length === 0,
    critical: false,
    detail: lastRun
      ? `${lastRun.type} @ ${local(lastRun.at)}${runErrors.length ? `，错误：${runErrors.slice(0, 2).join('；')}` : '，无错误'}`
      : '暂无运行记录'
  });
  checks.push({
    name: '关键词',
    ok: (state.keywords || []).length > 0,
    critical: false,
    detail: `${(state.keywords || []).length} 个`
  });
  checks.push({
    name: '数据量',
    ok: (state.stats?.items || 0) > 0,
    critical: false,
    detail: `内容 ${state.stats?.items || 0} / 信号 ${state.stats?.signals || 0} / 热点 ${state.stats?.hotspots || 0}`
  });

  return finishDoctor(checks, health);
}

function finishDoctor(checks, health) {
  const hints = [];
  for (const check of checks) {
    if (check.ok) continue;
    if (check.name === '服务连通') hints.push(`先启动服务：在项目根目录执行 npm start（默认 ${BASE}）`);
    if (check.name === 'AI 核验') hints.push('没有 AI 也能用，但分数来自规则排序；需要 AI 理由请在 .env 配置 OPENROUTER_API_KEY 后重启');
    if (check.name === '采集新鲜度') hints.push('数据可能过旧：运行 scan --type all 立即采集');
    if (check.name === '最近一轮任务') hints.push('查看 report.errors 定位具体来源；网络类错误会自动熔断 6 小时');
    if (check.name === '关键词') hints.push('没有监控词时只能看热点；用 add "关键词" --domain "领域" 添加');
    if (check.name === '数据量') hints.push('数据库为空：运行 scan --type all 抓取首批内容');
  }
  const ok = checks.filter((c) => c.critical).every((c) => c.ok);
  print({ ok, service: BASE, checks, hints });
  if (!ok) process.exitCode = 1;
}

async function cmdScan() {
  const type = String(flags.type || 'all');
  if (!['collect', 'hotspot', 'all'].includes(type)) {
    return fail(`不支持的 type：${type}`, ['可选：collect / hotspot / all']);
  }
  const data = await request('/api/run', {
    method: 'POST',
    body: JSON.stringify({ type }),
    timeout: num(flags.timeout, 300)
  });
  const report = data.report || data;
  const hints = [];
  if (report.skipped) hints.push(`任务被跳过：${report.reason || '已有任务在执行'}`);
  if (report.errors?.length) hints.push(`本轮有 ${report.errors.length} 条错误，见 report.errors`);
  if (!report.aiUsed) hints.push('本轮未使用 AI，结果由规则排序');
  print({ ok: true, report, hints });
}

async function cmdSignals() {
  const state = await request('/api/state', { timeout: 30 });
  const status = statusFilter();
  const filtered = applyFilters(state.signals, 'signals', status);
  const sorted = sortList(filtered, 'signals');
  const limit = Math.max(1, Math.min(100, num(flags.limit, 20)));
  const items = sorted.slice(0, limit).map((s) => signalView(s, Boolean(flags.full)));
  print({
    ok: true,
    total: filtered.length,
    returned: items.length,
    filters: { status, since: flags.since || null, keyword: flags.keyword || null },
    items,
    hints: queryHints(state, 'signals', state.signals, status)
  });
}

async function cmdHotspots() {
  const state = await request('/api/state', { timeout: 30 });
  const status = statusFilter();
  const filtered = applyFilters(state.hotspots, 'hotspots', status);
  const sorted = sortList(filtered, 'hotspots');
  const limit = Math.max(1, Math.min(120, num(flags.limit, 10)));
  const items = sorted.slice(0, limit).map((h) => hotspotView(h, Boolean(flags.full)));
  print({
    ok: true,
    total: filtered.length,
    returned: items.length,
    filters: { status, since: flags.since || null, domain: flags.domain || null },
    items,
    hints: queryHints(state, 'hotspots', state.hotspots, status)
  });
}

async function cmdDetail() {
  const target = positionals.join(' ').trim();
  if (!target) return fail('用法：detail <id|url>', ['先从 signals / hotspots 结果里取 id 或 url']);
  const state = await request('/api/state', { timeout: 30 });
  const pool = [
    ...(state.signals || []).map((x) => ({ kind: 'signal', record: x })),
    ...(state.hotspots || []).map((x) => ({ kind: 'hotspot', record: x }))
  ];
  const hit =
    pool.find(({ record }) => record.id === target || record.itemId === target || record.url === target) ||
    pool.find(({ record }) => includesCI(record.url, target));
  if (!hit) {
    return fail(`没找到：${target}`, ['状态接口只返回最近 100 条信号 / 120 条热点，较旧内容请直接在页面查看']);
  }
  const view = hit.kind === 'signal' ? signalView(hit.record, true) : hotspotView(hit.record, true);
  print({ ok: true, kind: hit.kind, item: view });
}

async function cmdKeywords() {
  const state = await request('/api/state', { timeout: 30 });
  const items = (state.keywords || []).map((k) => ({
    id: k.id,
    word: k.word,
    domain: k.domain,
    notify: k.notify !== false,
    createdAt: k.createdAt
  }));
  print({ ok: true, total: items.length, items });
}

async function cmdAdd() {
  const word = String(flags.word || positionals.join(' ')).trim();
  if (!word) return fail('用法：add "关键词" [--domain 领域] [--no-notify]');
  const data = await request('/api/keywords', {
    method: 'POST',
    body: JSON.stringify({
      word,
      domain: flags.domain || '未分类',
      notify: flags.notify !== false
    })
  });
  const hints = [];
  if (data.backfill && data.backfill.matched === 0) {
    hints.push('已添加，但历史内容暂未命中；下一轮采集后会出现新结果');
  }
  print({ ok: true, keyword: data.keyword, backfill: data.backfill, hints });
}

async function findKeyword(target) {
  const state = await request('/api/state', { timeout: 30 });
  return (
    (state.keywords || []).find((k) => k.id === target) ||
    (state.keywords || []).find((k) => k.word === target) ||
    null
  );
}

async function cmdRemove() {
  const target = positionals.join(' ').trim();
  if (!target) return fail('用法：remove <id|关键词> --yes', ['先用 keywords 查看列表']);
  const kw = await findKeyword(target);
  if (!kw) return fail(`未找到关键词：${target}`, ['先用 keywords 查看列表']);
  if (!flags.yes) return fail(`将要删除「${kw.word}」，确认后加 --yes 重试`);
  const data = await request(`/api/keywords/${encodeURIComponent(kw.id)}`, { method: 'DELETE' });
  print({ ok: true, removed: { id: kw.id, word: kw.word }, result: data });
}

async function cmdUpdate() {
  const target = positionals.join(' ').trim();
  if (!target) return fail('用法：update <id|关键词> [--domain 领域] [--notify|--no-notify]');
  const kw = await findKeyword(target);
  if (!kw) return fail(`未找到关键词：${target}`, ['先用 keywords 查看列表']);
  const body = {};
  if (flags.domain !== undefined) body.domain = String(flags.domain);
  if (flags.notify !== undefined) body.notify = Boolean(flags.notify);
  if (!Object.keys(body).length) return fail('至少提供 --domain 或 --notify / --no-notify');
  const data = await request(`/api/keywords/${encodeURIComponent(kw.id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body)
  });
  print({ ok: true, keyword: data.keyword });
}

async function cmdSettings() {
  const state = await request('/api/state', { timeout: 30 });
  print({
    ok: true,
    domains: state.settings?.domains || [],
    collectIntervalMin: state.settings?.collectIntervalMin,
    hotspotIntervalMin: state.settings?.hotspotIntervalMin,
    email: {
      enabled: Boolean(state.settings?.email?.enabled),
      to: state.settings?.email?.to || '',
      host: state.settings?.email?.host || ''
    }
  });
}

async function cmdWatch() {
  const type = String(flags.type || 'both');
  if (!['signals', 'hotspots', 'both'].includes(type)) {
    return fail(`不支持的 type：${type}`, ['可选：signals / hotspots / both']);
  }
  const interval = Math.max(5, num(flags.interval, 60)) * 1000;
  const seen = new Set();
  const keyOf = (kind, x) => `${kind}:${x.id}`;

  const init = await request('/api/state', { timeout: 30 });
  for (const s of init.signals || []) seen.add(keyOf('signals', s));
  for (const h of init.hotspots || []) seen.add(keyOf('hotspots', h));

  process.stderr.write(`[hotpulse] 监听 ${BASE}，每 ${interval / 1000}s 轮询，Ctrl+C 退出\n`);

  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const state = await request('/api/state', { timeout: 30 });
      const emit = (kind, list) => {
        for (const record of list || []) {
          const key = keyOf(kind, record);
          if (seen.has(key)) continue;
          seen.add(key);
          if (record.status !== 'verified') continue;
          const view = kind === 'signals' ? signalView(record) : hotspotView(record);
          process.stdout.write(`${JSON.stringify({ type: kind, ...view })}\n`);
        }
      };
      if (type !== 'hotspots') emit('signals', state.signals);
      if (type !== 'signals') emit('hotspots', state.hotspots);
    } catch (e) {
      process.stderr.write(`[hotpulse] ${e.message}\n`);
    } finally {
      running = false;
    }
  }, interval);

  const stop = () => {
    clearInterval(timer);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await new Promise(() => {});
}

/* ── 日报 ─────────────────────────────── */
function hotspotSection(list) {
  if (!list.length) return '_暂无已核验热点。_';
  return list
    .map((h, i) =>
      [
        `### ${i + 1}. ${h.title}`,
        '',
        `- 领域：${h.domain} ｜ 价值分：${h.score} ｜ 可信度：${h.credibility || '—'} ｜ 来源：${h.source}（${h.publishers ?? h.sources ?? 1} 源）`,
        `- 发布：${local(h.publishedAt)} ｜ 抓取：${local(h.fetchedAt)}`,
        `- 摘要：${h.digest || h.summary || h.originalSummary || '（暂无摘要）'}`,
        `- 链接：${h.url}`
      ].join('\n')
    )
    .join('\n\n');
}

function signalSection(list) {
  if (!list.length) return '_暂无已核验信号。_';
  return list
    .map((s) =>
      [
        `- **${s.title}**`,
        `  - 关键词：${s.keyword} ｜ 价值分：${s.score} ｜ 可信度：${s.credibility} ｜ 来源：${s.source}`,
        `  - 发布：${local(s.publishedAt)} ｜ 抓取：${local(s.fetchedAt)}`,
        `  - ${s.digest || s.originalSummary || '（暂无摘要）'}`,
        `  - ${s.url}`
      ].join('\n')
    )
    .join('\n');
}

async function cmdDigest() {
  const state = await request('/api/state', { timeout: 30 });
  const days = Math.max(1, num(flags.days, 1));
  const limit = Math.max(1, num(flags.limit, 10));
  const status = statusFilter();
  const cutoff = Date.now() - days * 86_400_000;
  const inRange = (x) => stamp(x) >= cutoff;
  const keep = (x) => inRange(x) && (status === 'all' || x.status === status);

  const hotspots = sortList(
    applyFilters((state.hotspots || []).filter(keep), 'hotspots', status),
    'hotspots'
  ).slice(0, limit);
  const signals = sortList(
    applyFilters((state.signals || []).filter(keep), 'signals', status),
    'signals'
  ).slice(0, limit);

  const pendingCount = [...(state.signals || []), ...(state.hotspots || [])].filter(
    (x) => inRange(x) && x.status === 'pending'
  ).length;

  const now = new Date();
  const notes = [
    `- 数据来自 HOTPULSE 本地服务：${BASE}`,
    `- 只统计已核验内容${pendingCount ? `；另有 ${pendingCount} 条待确认未列入` : ''}`,
    state.status?.aiEnabled
      ? `- AI 核验：已启用（${state.status.model || '未知模型'}）`
      : '- AI 核验：未启用或额度不可用，分数由规则排序'
  ].join('\n');

  let template = '';
  try {
    template = await readFile(join(SKILL_DIR, 'assets', 'digest-template.md'), 'utf8');
  } catch {
    template =
      '# {{DATE}} AI 热点日报\n\n> 生成时间：{{GENERATED_AT}}\n> 范围：{{RANGE}}\n\n## 热点\n\n{{HOTSPOT_SECTION}}\n\n## 信号\n\n{{SIGNAL_SECTION}}\n\n## 说明\n\n{{NOTES}}\n';
  }

  const markdown = template
    .replaceAll('{{DATE}}', `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`)
    .replaceAll('{{GENERATED_AT}}', local(now.toISOString()))
    .replaceAll('{{RANGE}}', `最近 ${days} 天`)
    .replaceAll('{{SERVICE}}', BASE)
    .replaceAll('{{DOMAINS}}', (state.settings?.domains || []).join('、') || '—')
    .replaceAll('{{HOTSPOT_COUNT}}', String(hotspots.length))
    .replaceAll('{{SIGNAL_COUNT}}', String(signals.length))
    .replaceAll('{{HOTSPOT_SECTION}}', hotspotSection(hotspots))
    .replaceAll('{{SIGNAL_SECTION}}', signalSection(signals))
    .replaceAll('{{NOTES}}', notes);

  if (flags.out) {
    const outPath = resolve(process.cwd(), String(flags.out));
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, markdown, 'utf8');
    print({ ok: true, out: outPath, hotspots: hotspots.length, signals: signals.length, days });
    return;
  }
  if (flags.json) {
    print({ ok: true, days, hotspots: hotspots.length, signals: signals.length, markdown });
    return;
  }
  process.stdout.write(markdown.endsWith('\n') ? markdown : `${markdown}\n`);
}

/* ── 帮助 ─────────────────────────────── */
function help() {
  process.stdout.write(
    [
      'HOTPULSE Agent CLI',
      '',
      '用法：node skills/hotpulse/scripts/hotpulse.mjs <command> [flags]',
      '',
      '  doctor                         服务、AI、数据新鲜度自检',
      '  status                         服务状态、设置、数据量',
      '  scan [--type collect|hotspot|all] [--timeout 300]',
      '                                 立即扫描（默认 all，会阻塞到完成）',
      '  hotspots [--limit 10] [--domain 领域] [--min-score 80]',
      '           [--since 24h] [--tag 标签] [--source 来源]',
      '           [--sort score|time] [--include-pending] [--full]',
      '  signals [--limit 20] [--keyword 词] [--min-score 70]',
      '          [--since 24h] [--source 来源] [--full]',
      '  detail <id|url>                查看单条完整信息（含正文、理由、多源）',
      '  keywords                       列出监控词',
      '  add "关键词" [--domain 领域] [--no-notify]',
      '  update <id|词> [--domain 领域] [--notify|--no-notify]',
      '  remove <id|词> --yes           删除监控词（必须确认）',
      '  watch [--type signals|hotspots|both] [--interval 60]',
      '                                 持续输出新内容（JSON Lines）',
      '  digest [--days 1] [--limit 10] [--domain 领域]',
      '         [--out reports/ai-daily.md] [--include-pending]',
      '                                 生成中文 Markdown 日报',
      '  settings                       只读查看领域、频率、邮件开关',
      '  help                           显示本帮助',
      '',
      '全局参数：--url http://host:port  --timeout 120',
      '默认只返回已核验内容；--include-pending 或 --status all 才包含待确认。',
      ''
    ].join('\n')
  );
}

/* ── 入口 ─────────────────────────────── */
async function main() {
  switch (command) {
    case 'doctor':
      return cmdDoctor();
    case 'status':
      return cmdStatus();
    case 'scan':
      return cmdScan();
    case 'signals':
      return cmdSignals();
    case 'hotspots':
      return cmdHotspots();
    case 'detail':
      return cmdDetail();
    case 'keywords':
      return cmdKeywords();
    case 'add':
      return cmdAdd();
    case 'remove':
      return cmdRemove();
    case 'update':
      return cmdUpdate();
    case 'watch':
      return cmdWatch();
    case 'digest':
      return cmdDigest();
    case 'settings':
      return cmdSettings();
    case 'help':
    case '--help':
    case '-h':
      return help();
    default:
      help();
      process.exitCode = 1;
  }
}

main().catch((e) => {
  fail(e.message || String(e), e.hints || []);
});
