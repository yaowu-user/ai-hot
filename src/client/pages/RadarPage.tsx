import { Activity, Flame, Radar as RadarIcon, TrendingUp } from 'lucide-react';
import type { Hotspot, Signal } from '../../shared/types';
import { Feed } from '../components/Feed';
import { Meteors } from '../components/fx/Meteors';
import { NumberTicker } from '../components/fx/NumberTicker';
import { Spotlight } from '../components/fx/Spotlight';

interface RadarPageProps {
  tab: 'signals' | 'hotspots';
  domain: string;
  domains: string[];
  signals: Signal[];
  hotspots: Hotspot[];
  onDomainChange: (domain: string) => void;
  onRefresh: () => void;
}

export function RadarPage({
  tab,
  domain,
  domains,
  signals,
  hotspots,
  onDomainChange,
  onRefresh
}: RadarPageProps) {
  // 今日新增与顶部统计只算已核验内容，待确认单独在列表里查看
  const verifiedSignals = signals.filter((s) => s.status === 'verified');
  const verifiedHotspots = hotspots.filter((h) => h.status === 'verified');
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const todaySignals = verifiedSignals.filter((s) => Date.parse(s.createdAt) >= startOfToday).length;
  const todayHotspots = verifiedHotspots.filter((h) => Date.parse(h.createdAt) >= startOfToday).length;
  const todayCount = todaySignals + todayHotspots;

  return (
    <div className="flex min-h-[75vh] flex-col gap-4 lg:min-h-0 lg:h-full">
      <section className="relative shrink-0 overflow-hidden rounded-2xl border border-line/80 bg-panel/40 px-6 py-5">
        <Spotlight className="-top-64 left-1/4" fill="#4ade80" />
        <Meteors number={6} className="opacity-50" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-mono text-[9px] tracking-[0.24em] text-accent">
              <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse-soft" />
              LIVE INTELLIGENCE
            </div>
            <h2 className="mt-1.5 text-[20px] font-semibold leading-tight text-ink">热点雷达</h2>
            <p className="mt-1.5 text-[11.5px] text-muted">实时信号与 AI 聚合热点，命中即可分享。</p>
          </div>

          <div className="flex flex-wrap items-center gap-x-7 gap-y-4">
            <div className="flex items-center gap-2.5">
              <TrendingUp size={13} className="text-accent" />
              <div>
                <div className="font-mono text-[9px] tracking-[0.14em] text-dim">TODAY</div>
                <div className="flex items-baseline gap-1">
                  <NumberTicker value={todayCount} className="font-mono text-[16px] font-semibold text-accent" />
                  <span className="font-mono text-[9px] text-dim">条</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Activity size={13} className="text-accent" />
              <div>
                <div className="font-mono text-[9px] tracking-[0.14em] text-dim">SIGNALS</div>
                <NumberTicker value={verifiedSignals.length} className="font-mono text-[16px] font-semibold text-ink" />
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Flame size={13} className="text-warn" />
              <div>
                <div className="font-mono text-[9px] tracking-[0.14em] text-dim">HOTSPOTS</div>
                <NumberTicker value={verifiedHotspots.length} className="font-mono text-[16px] font-semibold text-ink" />
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <RadarIcon size={13} className="text-cyan" />
              <div>
                <div className="font-mono text-[9px] tracking-[0.14em] text-dim">DOMAINS</div>
                <span className="font-mono text-[16px] font-semibold text-ink">{domains.length}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Feed
        tab={tab}
        domain={domain}
        domains={domains}
        signals={signals}
        hotspots={hotspots}
        signalTotal={verifiedSignals.length}
        hotspotTotal={verifiedHotspots.length}
        onDomainChange={onDomainChange}
        onRefresh={onRefresh}
      />
    </div>
  );
}
