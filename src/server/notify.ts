import nodemailer from 'nodemailer';
import type { Request, Response } from 'express';
import type { EmailSettings, Hotspot, Signal } from '../shared/types.js';

const clients = new Set<Response>();

// SSE：浏览器实时接收信号
export function attach(req: Request, res: Response): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  clients.add(res);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clients.delete(res);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
}

export function broadcast(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

export function clientCount(): number {
  return clients.size;
}

// 根据邮箱域名推断 SMTP 服务器，减少配置项
export function guessHost(address = ''): string {
  const domain = String(address).split('@')[1] || '';
  const map: Record<string, string> = {
    'qq.com': 'smtp.qq.com',
    'foxmail.com': 'smtp.qq.com',
    '163.com': 'smtp.163.com',
    '126.com': 'smtp.126.com',
    'yeah.net': 'smtp.yeah.net',
    'gmail.com': 'smtp.gmail.com',
    'outlook.com': 'smtp.office365.com',
    'hotmail.com': 'smtp.office365.com',
    'sina.com': 'smtp.sina.com',
    'aliyun.com': 'smtp.mxhichina.com'
  };
  return map[domain] || (domain ? `smtp.${domain}` : '');
}

export function smtpConfig(email: Partial<EmailSettings> = {}) {
  const account = email.user || process.env.SMTP_USER || email.to || process.env.NOTIFY_EMAIL_TO || '';
  return {
    host: email.host || process.env.SMTP_HOST || guessHost(account),
    port: Number(email.port || process.env.SMTP_PORT || 465),
    secure: email.secure !== false,
    auth: { user: account, pass: email.pass || process.env.SMTP_PASS || '' }
  };
}

interface MailOptions {
  to?: string;
  subject: string;
  html: string;
  email?: Partial<EmailSettings>;
}

export async function sendMail({ to, subject, html, email = {} }: MailOptions): Promise<void> {
  const cfg = smtpConfig(email);
  const target = to || email.to || process.env.NOTIFY_EMAIL_TO;
  if (!target) throw new Error('未填写收件邮箱');
  if (!cfg.host) throw new Error('无法确定 SMTP 服务器，请手动填写');
  if (!cfg.auth.pass) throw new Error('缺少 SMTP 授权码（QQ/163 邮箱需要在设置里开启 SMTP 并获取授权码）');
  const transport = nodemailer.createTransport({
    ...cfg,
    connectionTimeout: 15000,
    greetingTimeout: 15000
  });
  await transport.sendMail({
    from: `HOTPULSE <${cfg.auth.user || target}>`,
    to: target,
    subject,
    html
  });
}

function escapeHtml(s: unknown): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 邮件里的摘要：优先全文摘要，其次 AI 一句话摘要，最后回退原文摘要 */
function pickSummary(x: {
  digest?: string;
  digestAi?: boolean;
  aiChecked?: boolean;
  summary?: string;
  originalSummary?: string;
}): string {
  return (
    (x.digestAi && x.digest) ||
    (x.aiChecked && x.summary) ||
    x.digest ||
    x.summary ||
    x.originalSummary ||
    ''
  ).trim();
}

/** 原文内容：默认折叠；不支持 <details> 的客户端会直接展开显示 */
function excerptHtml(content?: string): string {
  const body = String(content || '').trim();
  if (body.length < 200) return '';
  return `
    <details style="margin-top:8px;">
      <summary style="cursor:pointer;font:11px/1.8 monospace;color:#7cffb2;letter-spacing:.08em;">原文内容</summary>
      <div style="margin-top:6px;padding:10px 12px;border:1px solid #1d2b24;background:#060d09;color:#8fb3a2;font-size:12.5px;line-height:1.75;white-space:pre-wrap;">${escapeHtml(body.slice(0, 1200))}</div>
    </details>`;
}

export function renderSignalEmail(signals: Signal[]): string {
  const rows = signals
    .map((s) => {
      const summary = pickSummary(s);
      return `
      <tr>
        <td style="padding:12px 0;border-bottom:1px solid #1d2b24;">
          <div style="font:11px/1.6 monospace;color:#5f8a76;letter-spacing:.08em;">
            ${escapeHtml(s.source)} · 关键词 ${escapeHtml(s.keyword)} · 价值 ${s.score}
          </div>
          <a href="${escapeHtml(s.url)}" style="color:#9dffc6;font-size:15px;text-decoration:none;display:block;margin-top:4px;">
            ${escapeHtml(s.title)}
          </a>
          ${summary ? `<div style="color:#8fb3a2;font-size:13px;line-height:1.7;margin-top:4px;">${escapeHtml(summary)}</div>` : ''}
          ${excerptHtml(s.content)}
        </td>
      </tr>`;
    })
    .join('');
  return `
  <div style="background:#05080a;padding:28px;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
    <div style="max-width:620px;margin:0 auto;border:1px solid #1d3a2c;background:#080f0c;padding:24px;">
      <div style="font:12px monospace;color:#7cffb2;letter-spacing:.2em;">HOTPULSE // SIGNAL ALERT</div>
      <h1 style="color:#dcefe4;font-size:20px;margin:10px 0 18px;">捕获 ${signals.length} 条新信号</h1>
      <table style="width:100%;border-collapse:collapse;">${rows}</table>
      <p style="color:#5f8a76;font-size:12px;margin-top:18px;">
        已通过 AI 相关性核验与防假冒过滤。打开雷达台查看完整热点：
        <a href="http://localhost:8787" style="color:#7cffb2;">http://localhost:8787</a>
      </p>
    </div>
  </div>`;
}

export function renderHotspotEmail(hotspots: Hotspot[]): string {
  const groups = new Map<string, Hotspot[]>();
  for (const h of hotspots) {
    if (!groups.has(h.domain)) groups.set(h.domain, []);
    groups.get(h.domain)?.push(h);
  }
  const blocks = [...groups.entries()]
    .map(([domain, list]) => {
      const rows = list
        .map((h) => {
          const summary = pickSummary(h);
          return `
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1d2b24;">
              <div style="font:11px/1.6 monospace;color:#5f8a76;letter-spacing:.08em;">
                ${escapeHtml(h.source)} · 热度 ${h.score}${h.credibility > 0 ? ` · 可信度 ${h.credibility}` : ''} · ${h.sources} 源${h.tags.length ? ' · ' + h.tags.map(escapeHtml).join(' / ') : ''}
              </div>
              <a href="${escapeHtml(h.url)}" style="color:#9dffc6;font-size:15px;text-decoration:none;display:block;margin-top:4px;">
                ${escapeHtml(h.title)}
              </a>
              ${summary ? `<div style="color:#8fb3a2;font-size:13px;line-height:1.7;margin-top:4px;">${escapeHtml(summary)}</div>` : ''}
              ${excerptHtml(h.content)}
            </td>
          </tr>`;
        })
        .join('');
      return `
      <div style="margin-top:22px;">
        <div style="font:12px monospace;color:#7cffb2;letter-spacing:.16em;">${escapeHtml(domain)} · ${list.length} 条</div>
        <table style="width:100%;border-collapse:collapse;margin-top:8px;">${rows}</table>
      </div>`;
    })
    .join('');
  return `
  <div style="background:#05080a;padding:28px;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
    <div style="max-width:620px;margin:0 auto;border:1px solid #1d3a2c;background:#080f0c;padding:24px;">
      <div style="font:12px monospace;color:#7cffb2;letter-spacing:.2em;">HOTPULSE // HOTSPOT DIGEST</div>
      <h1 style="color:#dcefe4;font-size:20px;margin:10px 0 4px;">本期新增 ${hotspots.length} 条热点</h1>
      ${blocks}
      <p style="color:#5f8a76;font-size:12px;margin-top:20px;">
        AI 已按重要度与可信度打分并生成摘要。打开雷达台查看完整信息：
        <a href="http://localhost:8787" style="color:#7cffb2;">http://localhost:8787</a>
      </p>
    </div>
  </div>`;
}

export function renderTestEmail(): string {
  return `
  <div style="background:#05080a;padding:28px;font-family:-apple-system,'PingFang SC',sans-serif;">
    <div style="max-width:520px;margin:0 auto;border:1px solid #1d3a2c;background:#080f0c;padding:24px;">
      <div style="font:12px monospace;color:#7cffb2;letter-spacing:.2em;">HOTPULSE // TEST</div>
      <h1 style="color:#dcefe4;font-size:18px;margin:10px 0;">邮件通道已打通</h1>
      <p style="color:#8fb3a2;font-size:13px;line-height:1.8;">
        之后每当监控关键词命中真实热点，这里会第一时间收到提醒。
      </p>
    </div>
  </div>`;
}
