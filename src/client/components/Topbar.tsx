import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Loader2, Radar, Settings2, Zap } from 'lucide-react';
import type { Hotspot, RunReport, SchedulerStatus } from '../../shared/types';
import { clock, cn, safeUrl, timeAgo } from '../utils';
import { MovingBorderButton } from './ui/MovingBorderButton';

interface TopbarProps {
  status: SchedulerStatus | null;
  signalTotal: number;
  hotspots: Hotspot[];
  runs: RunReport[];
  scanning: boolean;
  onScan: () => void;
  onOpenSettings: () => void;
  onEnableNotifications: () => void;
}

const SEEN_KEY = 'hotpulse.seenHotspotRun';

export function Topbar({
  status,
  signalTotal,
  hotspots,
  runs,
  scanning,
  onScan,
  onOpenSettings,
  onEnableNotifications
}: TopbarProps) {
  const [left, setLeft] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(() => {
    try {
      return localStorage.getItem(SEEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const tick = () => {
      const next = Date.parse(status?.nextCollectAt || '');
      setLeft(Number.isFinite(next) ? Math.max(0, Math.round((next - Date.now()) / 1000)) : null);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [status?.nextCollectAt]);

  // 点击空白处或按 Esc 关闭新增热点面板
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  let nextText = '--:--';
  if (left !== null) {
    if (left === 0) nextText = '即将';
    else {
      const m = Math.floor(left / 60);
      const s = left % 60;
      nextText = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
  }

  const aiEnabled = Boolean(status?.aiEnabled);
  const model = String(status?.model || '').replace(/^.*\//, '');

  // 最近一轮热点扫描新增的内容：报告里的 created + pending 与库中实际行数取大值
  const latestHotspotRun = runs.find((r) => r.type === 'hotspot') ?? null;
  const roundStart = latestHotspotRun ? Date.parse(latestHotspotRun.at) : 0;
  const roundHotspots = latestHotspotRun
    ? hotspots.filter((h) => {
        const t = Date.parse(h.createdAt);
        return Number.isFinite(t) && t >= roundStart - 2000;
      })
    : [];
  const roundCount =
    roundHotspots.length ||
    (latestHotspotRun ? (latestHotspotRun.created ?? 0) + (latestHotspotRun.pending ?? 0) : 0);
  const unseen = Boolean(latestHotspotRun && roundCount > 0 && latestHotspotRun.at !== seenAt);
  const canAskNotify =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'default';

  const markSeen = () => {
    if (!latestHotspotRun) return;
    setSeenAt(latestHotspotRun.at);
    try {
      localStorage.setItem(SEEN_KEY, latestHotspotRun.at);
    } catch {
      // 隐私模式下可能写不了，忽略
    }
  };

  return (
    <header className="relative z-20 flex h-16 shrink-0 items-center gap-4 border-b border-line/70 bg-void/70 px-4 backdrop-blur-xl lg:px-6">
      <div className="flex shrink-0 items-center gap-3">
        <span className="relative grid h-9 w-9 place-items-center rounded-lg border border-accent/35 bg-accent/5 shadow-[0_0_24px_rgba(74,222,128,0.18)]">
          <Radar size={17} strokeWidth={1.6} className="text-accent" />
          <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-accent animate-pulse-soft" />
        </span>
        <div>
          <div className="flex items-baseline gap-2">
            <h1 className="font-mono text-[15px] font-semibold tracking-[0.3em] text-ink">HOTPULSE</h1>
            <span className="hidden rounded border border-accent/25 bg-accent/10 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.16em] text-accent sm:inline">
              LIVE
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[9px] tracking-[0.22em] text-dim">AI 热点雷达 · 吃瓜第一线</p>
        </div>
      </div>

      <div className="mx-auto hidden items-center rounded-full border border-line/70 bg-abyss/60 px-2 py-1 lg:flex">
        <span className="flex items-center gap-2 px-3">
          <span className="font-mono text-[9px] tracking-[0.16em] text-dim whitespace-nowrap">LAST SCAN</span>
          <strong className="font-mono text-[11px] font-medium text-ink">{clock(status?.lastCollectAt)}</strong>
        </span>
        <span className="h-3 w-px bg-line" />
        <span className="flex items-center gap-2 px-3">
          <span className="font-mono text-[9px] tracking-[0.16em] text-dim whitespace-nowrap">NEXT</span>
          <strong className="font-mono text-[11px] font-medium text-teal">{nextText}</strong>
        </span>
        <span className="h-3 w-px bg-line" />
        <span className="flex items-center gap-2 px-3">
          <span className="font-mono text-[9px] tracking-[0.16em] text-dim whitespace-nowrap">AI</span>
          <span className={`h-1.5 w-1.5 rounded-full ${aiEnabled ? 'bg-accent animate-pulse-soft' : 'bg-warn'}`} />
          <strong className={`max-w-[140px] truncate font-mono text-[11px] font-medium ${aiEnabled ? 'text-ink' : 'text-warn'}`}>
            {aiEnabled ? model || '已启用' : '未配置'}
          </strong>
        </span>
        <span className="hidden h-3 w-px bg-line xl:block" />
        <span className="hidden items-center gap-2 px-3 xl:flex">
          <span className="font-mono text-[9px] tracking-[0.16em] text-dim whitespace-nowrap">SIGNALS</span>
          <strong className="font-mono text-[11px] font-medium text-ink">{signalTotal}</strong>
        </span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div ref={boxRef} className="relative">
          <button
            type="button"
            title={unseen ? `本轮新增 ${roundCount} 条热点` : '查看本轮新增热点'}
            aria-label={unseen ? `本轮新增 ${roundCount} 条热点` : '查看本轮新增热点'}
            aria-expanded={open}
            onClick={() => {
              setOpen((v) => !v);
              markSeen();
            }}
            className={cn(
              'relative grid h-9 w-9 place-items-center rounded-lg border transition-colors duration-200',
              unseen
                ? 'border-accent/45 text-accent shadow-[0_0_18px_rgba(74,222,128,0.14)]'
                : 'border-line/70 text-muted hover:border-accent/40 hover:text-accent'
            )}
          >
            <Bell size={15} />
            {unseen ? (
              <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-accent px-1 font-mono text-[9px] font-semibold text-void">
                {roundCount > 99 ? '99+' : roundCount}
              </span>
            ) : null}
          </button>

          {open ? (
            <div className="absolute right-0 top-full z-30 mt-2 w-[min(92vw,340px)] overflow-hidden rounded-xl border border-line/80 bg-panel/95 shadow-[0_18px_48px_rgba(0,0,0,0.55)] backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-line/70 px-3 py-2">
                <span className="font-mono text-[9px] tracking-[0.18em] text-dim">本轮新增热点</span>
                <span className="font-mono text-[11px] text-accent">{roundCount} 条</span>
              </div>
              <div className="max-h-72 overflow-y-auto scroll-thin">
                {roundHotspots.length ? (
                  roundHotspots.slice(0, 10).map((h) => (
                    <a
                      key={h.id}
                      href={safeUrl(h.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block border-b border-line/40 px-3 py-2 transition-colors hover:bg-accent/5"
                    >
                      <div className="flex items-center gap-2 font-mono text-[9px] text-dim">
                        <span className="text-warn">{h.score}</span>
                        <span className="max-w-[120px] truncate">{h.domain}</span>
                        {h.status === 'pending' ? (
                          <span className="shrink-0 rounded border border-warn/40 px-1 text-warn">待确认</span>
                        ) : null}
                        <span className="ml-auto shrink-0">{timeAgo(h.createdAt)}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-ink">{h.title}</p>
                    </a>
                  ))
                ) : (
                  <p className="px-3 py-6 text-center text-[11px] text-dim">本轮扫描没有新增热点</p>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <Link
                  to="/hotspots"
                  onClick={() => setOpen(false)}
                  className="font-mono text-[10px] tracking-[0.12em] text-accent transition-opacity hover:opacity-80"
                >
                  查看全部热点
                </Link>
                {canAskNotify ? (
                  <button
                    type="button"
                    onClick={onEnableNotifications}
                    className="font-mono text-[10px] text-dim transition-colors hover:text-muted"
                  >
                    开启桌面提醒
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-line/70 px-3 text-[12px] text-muted transition-colors duration-200 hover:border-accent/40 hover:text-accent"
        >
          <Settings2 size={14} />
          <span className="hidden whitespace-nowrap sm:inline">设置</span>
        </button>
        <MovingBorderButton
          onClick={onScan}
          disabled={scanning}
          aria-label="立即扫描"
          containerClassName="h-9 disabled:opacity-60"
          className="px-4 py-0 text-[12px]"
        >
          {scanning ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
          {scanning ? '扫描中' : '立即扫描'}
        </MovingBorderButton>
      </div>
    </header>
  );
}
