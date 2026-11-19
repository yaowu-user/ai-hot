#!/usr/bin/env node
'use strict';

/**
 * HOTPULSE 命令行工具
 * 供 AI Agent / 脚本调用，输出统一为 JSON，便于程序解析。
 */

const BASE = process.env.HOTPULSE_URL || 'http://localhost:8787';
const [, , command, ...args] = process.argv;

function flag(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

function positional() {
  return args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
  } catch (e) {
    const hint = e.cause && e.cause.code === 'ECONNREFUSED'
      ? `HOTPULSE 服务未启动。请先在 d:\\Trae\\ai_hot 执行 npm start`
      : e.message;
    throw new Error(hint);
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function out(obj) {
  process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
}

async function main() {
  switch (command) {
    case 'status': {
      return out(await request('/api/health'));
    }

    case 'scan': {
      const type = flag('type', 'all');
      const data = await request('/api/run', { method: 'POST', body: JSON.stringify({ type }) });
      return out(data);
    }

    case 'signals': {
      const state = await request('/api/state');
      const limit = Number(flag('limit', 20));
      const keyword = flag('keyword', '');
      let list = state.signals || [];
      if (keyword) list = list.filter((s) => s.keyword.toLowerCase().includes(keyword.toLowerCase()));
      return out({
        total: list.length,
        signals: list.slice(0, limit).map((s) => ({
          id: s.id,
          keyword: s.keyword,
          domain: s.domain,
          title: s.title,
          url: s.url,
          source: s.source,
          score: s.score,
          aiChecked: s.aiChecked,
          createdAt: s.createdAt
        }))
      });
    }

    case 'hotspots': {
      const state = await request('/api/state');
      const limit = Number(flag('limit', 10));
      const domain = flag('domain', '');
      const minScore = Number(flag('min-score', 0));
      let list = state.hotspots || [];
      if (domain) list = list.filter((h) => h.domain === domain);
      list = list.filter((h) => h.score >= minScore).sort((a, b) => b.score - a.score);
      return out({
        total: list.length,
        domains: state.settings.domains,
        aiEnabled: state.status.aiEnabled,
        hotspots: list.slice(0, limit).map((h) => ({
          title: h.title,
          url: h.url,
          domain: h.domain,
          source: h.source,
          summary: h.summary,
          tags: h.tags,
          score: h.score,
          createdAt: h.createdAt
        }))
      });
    }

    case 'keywords': {
      const state = await request('/api/state');
      return out({
        total: state.keywords.length,
        keywords: state.keywords.map((k) => ({ id: k.id, word: k.word, domain: k.domain, notify: k.notify }))
      });
    }

    case 'add': {
      const word = positional()[0];
      if (!word) throw new Error('用法：hotpulse add "关键词" --domain "领域"');
      const body = {
        word,
        domain: flag('domain', '未分类'),
        notify: args.includes('--no-notify') ? false : true
      };
      return out(await request('/api/keywords', { method: 'POST', body: JSON.stringify(body) }));
    }

    case 'remove': {
      const target = positional()[0];
      if (!target) throw new Error('用法：hotpulse remove <关键词id|关键词>');
      const state = await request('/api/state');
      const kw = state.keywords.find((k) => k.id === target || k.word === target);
      if (!kw) throw new Error(`未找到关键词：${target}`);
      return out(await request(`/api/keywords/${encodeURIComponent(kw.id)}`, { method: 'DELETE' }));
    }

    case 'watch': {
      const interval = Math.max(5, Number(flag('interval', 30))) * 1000;
      const seen = new Set();
      let first = true;
      process.stderr.write(`[hotpulse] 开始监听 ${BASE}，每 ${interval / 1000}s 检查一次新信号\n`);
      // 首次运行不输出历史信号，避免刷屏
      const init = await request('/api/state');
      (init.signals || []).forEach((s) => seen.add(s.id));
      first = false;
      setInterval(async () => {
        try {
          const state = await request('/api/state');
          const fresh = (state.signals || []).filter((s) => !seen.has(s.id));
          if (!fresh.length && first) return;
          for (const s of fresh) {
            seen.add(s.id);
            process.stdout.write(
              `${JSON.stringify({
                type: 'signal',
                keyword: s.keyword,
                title: s.title,
                url: s.url,
                source: s.source,
                score: s.score,
                createdAt: s.createdAt
              })}\n`
            );
          }
        } catch (e) {
          process.stderr.write(`[hotpulse] ${e.message}\n`);
        }
      }, interval);
      return;
    }

    default:
      process.stderr.write(
        [
          'HOTPULSE CLI',
          '',
          '用法：node scripts/hotpulse.js <command>',
          '',
          '  status                        查看服务与 AI 状态',
          '  scan [--type collect|hotspot|all]  立即扫描（默认 all）',
          '  hotspots [--domain 领域] [--limit 10] [--min-score 80]  查看热点',
          '  signals [--keyword 关键词] [--limit 20]                 查看命中信号',
          '  keywords                      列出监控关键词',
          '  add "关键词" [--domain 领域] [--no-notify]               添加监控',
          '  remove <id|关键词>             删除监控',
          '  watch [--interval 30]         持续监听新信号（JSON Lines）',
          ''
        ].join('\n')
      );
      process.exitCode = 1;
  }
}

main().catch((e) => {
  process.stderr.write(`[hotpulse] 错误：${e.message}\n`);
  process.exitCode = 1;
});
