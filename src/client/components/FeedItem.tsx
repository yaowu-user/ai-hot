import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, ChevronUp, Copy, ShieldCheck, Sparkles } from 'lucide-react';
import type { Hotspot, ItemMetrics, Signal, Trust } from '../../shared/types';
import { cn, fmtDateTime, isFresh, pad, safeUrl, timeAgo } from '../utils';
import { SpotlightCard } from './ui/SpotlightCard';

function ScoreBar({
  value,
  tone,
  label = 'AI 价值',
  hint
}: {
  value: number;
  tone: 'accent' | 'warn';
  label?: string;
  hint?: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 font-mono text-[9px] text-dim"
      title={hint || `${label} ${value}/100，由 AI 判断，不是点赞数`}
    >
      <span className="text-dim/80">{label}</span>
      <span className="h-1 w-14 overflow-hidden rounded-full bg-line/80">
        <i
          className={cn(
            'block h-full rounded-full bg-gradient-to-r to-accent',
            tone === 'accent' ? 'from-accent/40' : 'from-warn/40 via-warn'
          )}
          style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
        />
      </span>
      <span className="text-muted">{value}</span>
    </span>
  );
}

function ViewLink({ url }: { url: string }) {
  return (
    <a
      href={safeUrl(url)}
      target="_blank"
      rel="noopener noreferrer"
      className="shrink-0 rounded-md border border-line/80 px-2 py-1 text-[10px] text-muted transition-colors duration-150 hover:border-accent/40 hover:text-accent"
    >
      查看
    </a>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] tracking-[0.06em] text-dim">
      {children}
    </div>
  );
}

function fmtCount(n: number): string {
  if (n >= 1000) {
    const v = n / 1000;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(n);
}

const TRUST_META: Record<Trust, { label: string; cls: string; hint: string }> = {
  official: { label: '官方一手', cls: 'border-accent/30 bg-accent/8 text-accent', hint: '官方发布或官方博客' },
  media: { label: '权威媒体', cls: 'border-cyan/25 bg-cyan/5 text-cyan', hint: '主流或权威媒体报道' },
  community: { label: '社区', cls: 'border-line text-muted', hint: '社区讨论或开源项目' },
  search: { label: '搜索', cls: 'border-line text-dim', hint: '搜索引擎结果' },
  unknown: { label: '来源待定', cls: 'border-line text-dim', hint: '来源层级未识别' },
  blocked: { label: '来源不可信', cls: 'border-danger/30 bg-danger/8 text-danger', hint: '来源被判定为不可信' }
};

function TrustBadge({ trust }: { trust?: Trust }) {
  if (!trust) return null;
  const meta = TRUST_META[trust];
  return (
    <span className={cn('rounded border px-1.5 py-0.5 font-mono text-[9px]', meta.cls)} title={meta.hint}>
      {meta.label}
    </span>
  );
}

function MetricsChips({ metrics }: { metrics?: ItemMetrics }) {
  if (!metrics) return null;
  const parts: string[] = [];
  if (typeof metrics.points === 'number' && metrics.points > 0) parts.push(`▲ ${fmtCount(metrics.points)}`);
  if (typeof metrics.comments === 'number' && metrics.comments > 0) parts.push(`${fmtCount(metrics.comments)} 评论`);
  if (typeof metrics.stars === 'number' && metrics.stars > 0) parts.push(`★ ${fmtCount(metrics.stars)}`);
  if (typeof metrics.forks === 'number' && metrics.forks > 0) parts.push(`${fmtCount(metrics.forks)} fork`);
  if (metrics.language) parts.push(metrics.language);
  if (!parts.length) return null;
  return (
    <span
      className="rounded border border-line/80 bg-abyss/60 px-1.5 py-0.5 font-mono text-[9px] text-dim"
      title="来源提供的真实互动数据；没有数据的来源不显示"
    >
      {parts.join(' · ')}
    </span>
  );
}

function SourcesButton({ refs }: { refs?: Signal['refs'] }) {
  const [open, setOpen] = useState(false);
  const unique = Array.from(
    new Map((refs || []).filter((r) => r.url).map((r) => [r.url, r])).values()
  );
  if (unique.length <= 1) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] transition-colors',
          open ? 'border-accent/30 bg-accent/8 text-accent' : 'border-line/80 text-dim hover:text-muted'
        )}
        aria-expanded={open}
      >
        {unique.length} 家来源
        {open ? <ChevronUp size={9} /> : <ChevronDown size={9} />}
      </button>
      {open ? (
        <ul className="basis-full space-y-1 rounded-lg border border-line/70 bg-abyss/50 px-2.5 py-2">
          {unique.map((r) => (
            <li key={r.url} className="flex items-center gap-2 text-[10px]">
              <span className="shrink-0 text-dim">{r.sourceName || r.source}</span>
              <a
                href={safeUrl(r.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate text-muted transition-colors hover:text-accent"
              >
                {r.url}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // 浏览器不支持剪贴板时静默失败
    }
  };
  return (
    <button
      type="button"
      title={copied ? '已复制' : '复制标题、链接和摘要'}
      aria-label="复制内容"
      onClick={() => void copy()}
      className={cn(
        'grid h-7 w-7 place-items-center rounded-md border transition-colors duration-150',
        copied
          ? 'border-accent/35 bg-accent/8 text-accent'
          : 'border-line/80 text-dim hover:border-accent/40 hover:text-accent'
      )}
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
    </button>
  );
}

function SummaryBlock({
  label,
  text,
  tone = 'plain'
}: {
  label: string;
  text?: string;
  tone?: 'plain' | 'ai';
}) {
  const [open, setOpen] = useState(false);
  const value = (text || '').trim();
  if (!value) return null;
  const long = value.length > 150;
  return (
    <div className="mt-2">
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            'font-mono text-[9px] tracking-[0.08em]',
            tone === 'ai' ? 'text-accent/75' : 'text-dim'
          )}
        >
          {label}
        </span>
        {long ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="font-mono text-[9px] text-dim transition-colors hover:text-muted"
          >
            {open ? '收起' : '展开'}
          </button>
        ) : null}
      </div>
      <p className={cn('mt-1 text-[12px] leading-relaxed text-muted', !open && 'line-clamp-3')}>{value}</p>
    </div>
  );
}

function OriginalSummaryToggle({ text }: { text?: string }) {
  const [open, setOpen] = useState(false);
  const value = (text || '').trim();
  if (!value) return null;
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="font-mono text-[9px] text-dim transition-colors hover:text-muted"
      >
        原文摘要 {open ? '收起' : '展开'}
      </button>
      {open ? (
        <p className="mt-1 rounded-lg border border-line/60 bg-abyss/40 px-2.5 py-2 text-[11px] leading-relaxed text-muted">
          {value}
        </p>
      ) : null}
    </div>
  );
}

/** 原文正文：默认折叠，比摘要更长，供需要细节时展开阅读 */
function OriginalContent({ text, summary }: { text?: string; summary?: string }) {
  const [open, setOpen] = useState(false);
  const value = (text || '').trim();
  if (!value) return null;
  // 原文不比摘要长时展开没有意义
  if (summary && value.length <= summary.length + 60) return null;
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] transition-colors',
          open
            ? 'border-accent/30 bg-accent/8 text-accent'
            : 'border-line/80 text-dim hover:text-muted'
        )}
        title="展开查看比摘要更完整的原文节选"
      >
        <ChevronRight size={9} className={cn('transition-transform duration-150', open && 'rotate-90')} />
        原文内容
      </button>
      {open ? (
        <div className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-line rounded-lg border border-line/60 bg-abyss/40 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted">
          {value}
        </div>
      ) : null}
    </div>
  );
}

function AiReason({ reason, expand }: { reason?: string; expand?: boolean }) {
  const [open, setOpen] = useState(Boolean(expand));
  useEffect(() => {
    setOpen(Boolean(expand));
  }, [expand]);
  const value = (reason || '').trim();
  if (!value) return null;
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] transition-colors',
          open
            ? 'border-accent/30 bg-accent/8 text-accent'
            : 'border-line/80 text-dim hover:text-muted'
        )}
        aria-expanded={open}
      >
        <Sparkles size={9} />
        AI 理由
        {open ? <ChevronUp size={9} /> : <ChevronDown size={9} />}
      </button>
      {open ? (
        <p className="mt-1.5 rounded-lg border border-accent/20 bg-accent/[0.04] px-2.5 py-2 text-[11.5px] leading-relaxed text-muted">
          {value}
        </p>
      ) : null}
    </div>
  );
}

function TimeMeta({ publishedAt, fetchedAt }: { publishedAt?: string; fetchedAt?: string }) {
  return (
    <>
      {publishedAt ? (
        <span title={fmtDateTime(publishedAt)}>发布 {timeAgo(publishedAt) || '未知'}</span>
      ) : null}
      {fetchedAt ? <span title={fmtDateTime(fetchedAt)}>抓取 {timeAgo(fetchedAt) || '未知'}</span> : null}
    </>
  );
}

function copyTextOf(input: {
  title: string;
  url: string;
  summary?: string;
  source: string;
  publishedAt?: string;
  fetchedAt?: string;
}): string {
  return [
    input.title,
    input.url,
    input.summary || '',
    `来源：${input.source}`,
    `发布：${fmtDateTime(input.publishedAt) || '未知'}`,
    `抓取：${fmtDateTime(input.fetchedAt) || '未知'}`
  ]
    .filter(Boolean)
    .join('\n');
}

export function SignalRow({
  s,
  index,
  expandReasons
}: {
  s: Signal;
  index: number;
  expandReasons?: boolean;
}) {
  const fresh = isFresh(s.createdAt);
  const aiScored = Boolean(s.aiChecked);
  const summary = (s.digest || s.originalSummary || '').trim();
  const summaryAi = Boolean(s.digestAi);
  return (
    <SpotlightCard className={cn('px-4 py-4', fresh && 'border-warn/30')}>
      <div className="flex gap-3.5">
        <span className="pt-0.5 font-mono text-[10px] text-dim/60">{pad(index)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Meta>
                <span className="text-muted">{s.source}</span>
                <span className="text-accent">#{s.keyword}</span>
                <TimeMeta publishedAt={s.publishedAt} fetchedAt={s.fetchedAt} />
                {fresh ? <span className="rounded-sm bg-warn/15 px-1 py-px text-[9px] text-warn">NEW</span> : null}
              </Meta>
              <h3 className="mt-2 text-[13.5px] font-medium leading-snug">
                <a
                  href={safeUrl(s.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ink transition-colors duration-150 hover:text-accent"
                >
                  {s.title}
                </a>
              </h3>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <CopyButton
                text={copyTextOf({
                  title: s.title,
                  url: s.url,
                  summary,
                  source: s.source,
                  publishedAt: s.publishedAt,
                  fetchedAt: s.fetchedAt
                })}
              />
              <ViewLink url={s.url} />
            </div>
          </div>

          <SummaryBlock
            label={summaryAi ? 'AI 摘要' : '摘要'}
            text={summary}
            tone={summaryAi ? 'ai' : 'plain'}
          />
          <OriginalContent text={s.content} summary={summary} />

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <ScoreBar
              value={Number(s.score) || 0}
              tone="accent"
              label={aiScored ? 'AI 价值' : '规则分'}
              hint={
                aiScored
                  ? undefined
                  : 'AI 未参与时的规则评分（来源层级、时效、多源印证），不是点赞数'
              }
            />
            {aiScored && s.credibility > 0 ? (
              <span className="rounded border border-line/80 px-1.5 py-0.5 font-mono text-[9px] text-dim">
                可信 {s.credibility}
              </span>
            ) : null}
            <MetricsChips metrics={s.metrics} />
            <TrustBadge trust={s.trust} />
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px]',
                s.status === 'pending'
                  ? 'border-warn/30 bg-warn/8 text-warn'
                  : 'border-accent/25 bg-accent/8 text-accent'
              )}
              title={s.reason || undefined}
            >
              <ShieldCheck size={9} />
              {s.status === 'pending'
                ? '待确认'
                : s.aiChecked
                  ? 'AI 核验'
                  : s.reason.includes('官方')
                    ? '官方一手'
                    : '多源印证'}
            </span>
            {s.domain ? (
              <span className="rounded border border-cyan/25 bg-cyan/5 px-1.5 py-0.5 font-mono text-[9px] text-cyan">
                {s.domain}
              </span>
            ) : null}
            <SourcesButton refs={s.refs} />
          </div>

          <AiReason reason={s.aiReason} expand={expandReasons} />

          {s.status === 'pending' && s.reason ? (
            <p className="mt-2 font-mono text-[10px] leading-relaxed text-warn/70">{s.reason}</p>
          ) : null}
        </div>
      </div>
    </SpotlightCard>
  );
}

export function HotspotRow({
  h,
  index,
  expandReasons
}: {
  h: Hotspot;
  index: number;
  expandReasons?: boolean;
}) {
  const fresh = isFresh(h.createdAt);
  const aiScored = Boolean(h.aiChecked);
  const summary = (
    (h.digestAi && h.digest) ||
    (h.aiChecked && h.summary) ||
    h.digest ||
    h.summary ||
    ''
  ).trim();
  const summaryAi = Boolean(h.digestAi || h.aiChecked);
  return (
    <SpotlightCard className={cn('px-4 py-4', fresh && 'border-warn/30')}>
      <div className="flex gap-3.5">
        <span className="pt-0.5 font-mono text-[10px] text-dim/60">{pad(index)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Meta>
                <span className="text-muted">{h.source}</span>
                <span className="text-warn">{h.domain}</span>
                <TimeMeta publishedAt={h.publishedAt} fetchedAt={h.fetchedAt} />
                {fresh ? <span className="rounded-sm bg-warn/15 px-1 py-px text-[9px] text-warn">NEW</span> : null}
              </Meta>
              <h3 className="mt-2 text-[13.5px] font-medium leading-snug">
                <a
                  href={safeUrl(h.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ink transition-colors duration-150 hover:text-accent"
                >
                  {h.title}
                </a>
              </h3>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <CopyButton
                text={copyTextOf({
                  title: h.title,
                  url: h.url,
                  summary,
                  source: h.source,
                  publishedAt: h.publishedAt,
                  fetchedAt: h.fetchedAt
                })}
              />
              <ViewLink url={h.url} />
            </div>
          </div>

          <SummaryBlock
            label={summaryAi ? 'AI 摘要' : '摘要'}
            text={summary}
            tone={summaryAi ? 'ai' : 'plain'}
          />
          <OriginalContent text={h.content} summary={summary} />
          {!h.content && h.originalSummary && h.originalSummary !== summary ? (
            <OriginalSummaryToggle text={h.originalSummary} />
          ) : null}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <ScoreBar
              value={Number(h.score) || 0}
              tone="warn"
              label={aiScored ? 'AI 价值' : '规则分'}
              hint={
                aiScored
                  ? undefined
                  : 'AI 未参与时的规则评分（来源层级、时效、多源印证），不是点赞数'
              }
            />
            {aiScored && h.credibility > 0 ? (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px]',
                  h.status === 'pending'
                    ? 'border-warn/30 bg-warn/8 text-warn'
                    : 'border-accent/25 bg-accent/8 text-accent'
                )}
              >
                <ShieldCheck size={9} />
                可信 {h.credibility}
              </span>
            ) : null}
            <MetricsChips metrics={h.metrics} />
            <TrustBadge trust={h.trust} />
            <span
              className={cn(
                'rounded border px-1.5 py-0.5 font-mono text-[9px]',
                h.status === 'pending'
                  ? 'border-warn/30 bg-warn/8 text-warn'
                  : 'border-line text-dim'
              )}
              title={h.reason || undefined}
            >
              {h.status === 'pending' ? '待确认' : h.aiChecked ? 'AI 核验' : '规则核验'}
            </span>
            {h.tags
              .filter((t) => t !== h.domain)
              .map((t) => (
                <span
                  key={t}
                  className="rounded border border-line px-1.5 py-0.5 font-mono text-[9px] text-dim"
                >
                  {t}
                </span>
              ))}
            <SourcesButton refs={h.refs} />
          </div>

          <AiReason reason={h.aiReason} expand={expandReasons} />

          {h.status === 'pending' && h.reason ? (
            <p className="mt-2 font-mono text-[10px] leading-relaxed text-warn/70">{h.reason}</p>
          ) : null}
        </div>
      </div>
    </SpotlightCard>
  );
}
