import { Router } from 'express';
import * as store from '../store.js';
import * as scheduler from '../scheduler.js';
import * as notify from '../notify.js';
import * as ai from '../ai.js';
import { id } from '../ids.js';
import type { EmailSettings, Settings } from '../../shared/types.js';

export const api = Router();

function publicSettings(settings: Settings): Settings {
  return {
    ...settings,
    email: { ...settings.email, pass: settings.email.pass ? '******' : '' }
  };
}

api.get('/state', async (_req, res) => {
  const [settings, keywords, signals, hotspots, runs, stats] = await Promise.all([
    store.getSettings(),
    store.listKeywords(),
    store.recentSignals(100),
    store.recentHotspots(120),
    store.recentRuns(8),
    store.getStats()
  ]);
  res.json({ settings: publicSettings(settings), keywords, signals, hotspots, runs, status: scheduler.status(), stats });
});

api.post('/keywords', async (req, res) => {
  const body = (req.body || {}) as { word?: unknown; domain?: unknown; notify?: unknown };
  const word = String(body.word || '').trim();
  const domain = String(body.domain || '').trim() || '未分类';
  const shouldNotify = body.notify !== false;

  if (!word) {
    res.status(400).json({ error: '关键词不能为空' });
    return;
  }
  if (word.length > 40) {
    res.status(400).json({ error: '关键词最长 40 个字符' });
    return;
  }

  const duplicate = await store.findKeywordByWord(word);
  if (duplicate) {
    res.status(409).json({ error: '这个关键词已经在监控列表里了' });
    return;
  }

  const keyword = await store.createKeyword({
    id: id('kw'),
    word,
    domain,
    notify: shouldNotify,
    createdAt: new Date().toISOString()
  });

  // 立即回扫已抓取内容，让用户马上看到结果
  let backfill = { matched: 0, scanned: 0 };
  try {
    backfill = await scheduler.backfillKeyword(keyword);
  } catch {
    // 回扫失败不影响关键词本身
  }

  res.json({ ok: true, keyword, backfill });
});

// 修改关键词分类 / 是否邮件通知
api.patch('/keywords/:id', async (req, res) => {
  const body = (req.body || {}) as { domain?: unknown; notify?: unknown };
  const patch: { domain?: string; notify?: boolean } = {};

  if (body.domain !== undefined) {
    const domain = String(body.domain || '').trim();
    if (!domain) {
      res.status(400).json({ error: '分类不能为空' });
      return;
    }
    if (domain.length > 20) {
      res.status(400).json({ error: '分类名最长 20 个字符' });
      return;
    }
    patch.domain = domain;
  }
  if (body.notify !== undefined) patch.notify = Boolean(body.notify);

  const keyword = await store.updateKeyword(req.params.id, patch);
  if (!keyword) {
    res.status(404).json({ error: '关键词不存在' });
    return;
  }
  res.json({ ok: true, keyword });
});

api.delete('/keywords/:id', async (req, res) => {
  const removed = await store.deleteKeyword(req.params.id);
  res.json({ ok: removed });
});

// 设置：领域、扫描频率、邮件
api.post('/settings', async (req, res) => {
  const body = (req.body || {}) as {
    domains?: unknown[];
    collectIntervalMin?: unknown;
    hotspotIntervalMin?: unknown;
    email?: Partial<EmailSettings>;
  };
  const current = await store.getSettings();

  const domainsRaw = Array.isArray(body.domains) ? body.domains : current.domains;
  const domains = domainsRaw
    .map((d) => String(d).trim())
    .filter(Boolean)
    .slice(0, 5);

  const emailIn = body.email || {};
  const pass =
    emailIn.pass === '******' || emailIn.pass === undefined ? current.email.pass : String(emailIn.pass);

  const next: Settings = {
    domains: domains.length ? domains : current.domains,
    collectIntervalMin: Math.min(180, Math.max(3, Number(body.collectIntervalMin) || current.collectIntervalMin)),
    hotspotIntervalMin: Math.min(360, Math.max(5, Number(body.hotspotIntervalMin) || current.hotspotIntervalMin)),
    email: {
      enabled: Boolean(emailIn.enabled),
      to: String(emailIn.to || '').trim(),
      host: String(emailIn.host || '').trim(),
      port: Number(emailIn.port) || 465,
      secure: emailIn.secure !== false,
      user: String(emailIn.user || '').trim(),
      pass
    }
  };

  const saved = await store.saveSettings(next);
  await scheduler.reschedule();
  res.json({ ok: true, settings: publicSettings(saved) });
});

// 手动触发扫描（后台执行，避免云端网关超时取消长时间请求；进度通过 SSE 推送）
api.post('/run', (req, res) => {
  const type = String((req.body || {}).type || 'collect');
  const task =
    type === 'hotspot' ? scheduler.runHotspots() : type === 'all' ? scheduler.runAll() : scheduler.runCollect();
  res.json({
    ok: true,
    report: {
      type: type === 'hotspot' ? 'hotspot' : 'collect',
      at: new Date().toISOString(),
      emailSent: false,
      aiUsed: false,
      errors: [],
      started: true
    }
  });
  // 响应后再让任务继续跑；scheduler 内部有 busy 互斥
  void task.catch(() => undefined);
});

// 测试邮件通道
api.post('/test-email', async (req, res) => {
  const saved = (await store.getSettings()).email;
  const body = (req.body || {}) as Partial<EmailSettings>;
  const email: EmailSettings = {
    ...saved,
    ...body,
    pass: body.pass && body.pass !== '******' ? String(body.pass) : saved.pass
  };
  try {
    await notify.sendMail({
      to: email.to,
      subject: '[HOTPULSE] 邮件通道测试',
      html: notify.renderTestEmail(),
      email
    });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});

api.get('/health', (_req, res) => {
  res.json({ ok: true, ...scheduler.status(), aiEnabled: ai.enabled(), time: new Date().toISOString() });
});

// SSE 实时通道
api.get('/events', (req, res) => {
  notify.attach(req, res);
});

api.use((_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});
