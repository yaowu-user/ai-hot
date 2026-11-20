import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Flame, RefreshCw, Sparkles, ChevronDown } from 'lucide-react';
import type { Hotspot, Signal } from '../../shared/types';
import { cn } from '../utils';
import { HotspotRow, SignalRow } from './FeedItem';
import { Pagination } from './Pagination';

interface FeedProps {
  tab: 'signals' | 'hotspots';
  domain: string;
  domains: string[];
  signals: Signal[];
  hotspots: Hotspot[];
  signalTotal: number;
  hotspotTotal: number;
  onDomainChange: (domain: string) => void;
  onRefresh: () => void;
}

const PAGE_SIZE = 8;

export function Feed({
  tab,
  domain,
  domains,
  signals,
  hotspots,
  signalTotal,
  hotspotTotal,
  onDomainChange,
  onRefresh
}: FeedProps) {
  const reduced = useReducedMotion();
  const [page, setPage] = useState(1);
  const [showPending, setShowPending] = useState(false);
  const [expandReasons, setExpandReasons] = useState(false);

  // 切换标签或领域后回到第一页，避免停在越界页码
  useEffect(() => {
    setPage(1);
    setShowPending(false);
    setExpandReasons(false);
  }, [tab, domain]);

  useEffect(() => {
    setPage(1);
  }, [showPending]);

  const source: Array<Signal | Hotspot> = tab === 'signals' ? signals : hotspots;
  const scoped = domain === 'all' ? source : source.filter((x) => x.domain === domain);
  const pendingCount = scoped.filter((x) => x.status === 'pending').length;
  const hasReasons = scoped.some((x) => Boolean(x.aiReason));
  const list = scoped.filter((x) => (showPending ? x.status === 'pending' : x.status !== 'pending'));
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const slice = list.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const chips = ['all', ...domains];

  const enter = (i: number) => ({
    initial: reduced ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.26, delay: Math.min(i * 0.03, 0.24), ease: 'easeOut' as const }
  });

  return (
    <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line/80 bg-panel/40">
      <div className="shrink-0 border-b border-line/70 px-4 pt-4 lg:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <nav className="inline-flex items-center rounded-lg border border-line/80 bg-abyss/70 p-0.5" aria-label="信息流切换">
            <Link
              to="/signals"
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] transition-colors duration-150',
                tab === 'signals'
                  ? 'bg-accent/12 text-accent shadow-[inset_0_0_0_1px_rgba(74,222,128,0.2)]'
                  : 'text-muted hover:text-ink'
              )}
            >
              <Sparkles size={12} />
              信号流
              <span className="font-mono text-[9px] opacity-70">{signalTotal}</span>
            </Link>
            <Link
              to="/hotspots"
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] transition-colors duration-150',
                tab === 'hotspots'
                  ? 'bg-warn/12 text-warn shadow-[inset_0_0_0_1px_rgba(251,191,36,0.2)]'
                  : 'text-muted hover:text-ink'
              )}
            >
              <Flame size={12} />
              热点流
              <span className="font-mono text-[9px] opacity-70">{hotspotTotal}</span>
            </Link>
          </nav>

          <div className="ml-auto flex items-center gap-1.5">
            {hasReasons ? (
              <button
                type="button"
                onClick={() => setExpandReasons((v) => !v)}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[10px] transition-colors duration-200',
                  expandReasons
                    ? 'border-accent/45 bg-accent/10 text-accent'
                    : 'border-line/80 text-dim hover:border-accent/35 hover:text-accent'
                )}
                aria-expanded={expandReasons}
              >
                <ChevronDown
                  size={11}
                  className={cn('transition-transform duration-200', expandReasons && 'rotate-180')}
                />
                {expandReasons ? '收起理由' : '展开理由'}
              </button>
            ) : null}
            {pendingCount > 0 ? (
              <button
                type="button"
                onClick={() => setShowPending((v) => !v)}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[10px] transition-colors duration-200',
                  showPending
                    ? 'border-warn/45 bg-warn/10 text-warn'
                    : 'border-line/80 text-dim hover:border-warn/35 hover:text-warn'
                )}
              >
                待确认 {pendingCount}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onRefresh}
              className="flex h-7 items-center gap-1.5 rounded-lg border border-line/80 px-2.5 text-[10px] text-muted transition-colors duration-200 hover:border-accent/35 hover:text-accent"
            >
              <RefreshCw size={11} />
              刷新
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-3">
          {chips.map((d) => {
            const active = domain === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onDomainChange(d)}
                className={cn(
                  'shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] tracking-[0.06em] transition-colors duration-150',
                  active
                    ? 'border-accent/40 bg-accent/10 text-accent'
                    : 'border-line/80 text-dim hover:border-line hover:text-muted'
                )}
              >
                {d === 'all' ? '全部领域' : d}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin p-4">
        {slice.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full border border-line bg-abyss/70">
              {tab === 'signals' ? <Sparkles size={16} className="text-dim" /> : <Flame size={16} className="text-dim" />}
            </span>
            <p className="font-mono text-[11px] tracking-[0.14em] text-muted">
              {showPending
                ? '暂无待确认内容'
                : tab === 'signals'
                  ? '雷达已上线，暂无信号'
                  : '热点还未聚合'}
            </p>
            <p className="max-w-xs text-[11px] leading-relaxed text-dim">
              {showPending
                ? '未通过核验的条目会暂存在这里，不会发邮件，也不会进入默认列表。'
                : tab === 'signals'
                  ? '添加关键词后点击「立即扫描」，只展示通过核验的真实内容。'
                  : '官方一手或多源印证的内容才会进入默认热点列表。'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tab === 'signals'
              ? (slice as Signal[]).map((s, i) => (
                  <motion.div key={s.id} {...enter(i)}>
                    <SignalRow s={s} index={(current - 1) * PAGE_SIZE + i + 1} expandReasons={expandReasons} />
                  </motion.div>
                ))
              : (slice as Hotspot[]).map((h, i) => (
                  <motion.div key={h.id} {...enter(i)}>
                    <HotspotRow h={h} index={(current - 1) * PAGE_SIZE + i + 1} expandReasons={expandReasons} />
                  </motion.div>
                ))}
          </div>
        )}
      </div>

      <Pagination page={current} total={list.length} pageSize={PAGE_SIZE} onChange={setPage} />
    </section>
  );
}
