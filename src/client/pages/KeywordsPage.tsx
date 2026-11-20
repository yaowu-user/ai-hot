import { Radar as RadarIcon } from 'lucide-react';
import type { Keyword, Signal } from '../../shared/types';
import { KeywordPanel } from '../components/KeywordPanel';
import { Radar } from '../components/Radar';
import type { Notify } from '../utils';

interface KeywordsPageProps {
  keywords: Keyword[];
  domains: string[];
  pulse: Signal[];
  scanning: boolean;
  radarMeta: string;
  onAdded: (keyword: Keyword) => void;
  onUpdated: (keyword: Keyword) => void;
  onRemoved: (id: string) => void;
  toast: Notify;
}

export function KeywordsPage({
  keywords,
  domains,
  pulse,
  scanning,
  radarMeta,
  onAdded,
  onUpdated,
  onRemoved,
  toast
}: KeywordsPageProps) {
  return (
    <div className="flex min-h-[75vh] flex-col gap-5 lg:h-full lg:min-h-0">
      <div className="shrink-0">
        <div className="flex items-center gap-2 font-mono text-[9px] tracking-[0.24em] text-cyan">
          <RadarIcon size={11} />
          WATCH TARGETS
        </div>
        <h2 className="mt-1 text-[20px] font-semibold leading-tight text-ink">监控词</h2>
        <p className="mt-1 text-[11.5px] text-muted">
          添加关键词后会立即按该词检索，命中会进入对应分类，实时提醒。
        </p>
      </div>

      <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)]">
        <KeywordPanel
          keywords={keywords}
          domains={domains}
          onAdded={onAdded}
          onUpdated={onUpdated}
          onRemoved={onRemoved}
          toast={toast}
        />

        <div className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:scroll-thin">
          <Radar pulse={pulse} scanning={scanning} meta={radarMeta} />
          <div className="rounded-2xl border border-line/80 bg-panel/50 p-4 text-[11px] leading-relaxed text-dim">
            <p className="font-mono text-[9px] tracking-[0.18em] text-dim">TIPS</p>
            <ul className="mt-2 space-y-1.5">
              <li>· 关键词越具体，命中质量越高。</li>
              <li>· 分类就是热点雷达里的筛选项，改分类会同步到已生成内容。</li>
              <li>· 关闭「命中通知」后仍进入信号流，只是不发邮件。</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
