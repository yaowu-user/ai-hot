import { useEffect, useMemo, useState } from 'react';
import { Search, SearchX } from 'lucide-react';
import type { Hotspot, Signal } from '../../shared/types';
import { HotspotRow, SignalRow } from '../components/FeedItem';
import { Pagination } from '../components/Pagination';
import { cn } from '../utils';

interface SearchPageProps {
  signals: Signal[];
  hotspots: Hotspot[];
}

type Scope = 'all' | 'signal' | 'hotspot';

type Entry =
  | { kind: 'signal'; at: string; signal: Signal }
  | { kind: 'hotspot'; at: string; hotspot: Hotspot };

const PAGE_SIZE = 10;

export function SearchPage({ signals, hotspots }: SearchPageProps) {
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [term, scope]);

  const results = useMemo<Entry[]>(() => {
    const q = term.trim().toLowerCase();
    if (!q) return [];
    const hit = (text: string) => text.toLowerCase().includes(q);
    const entries: Entry[] = [];

    if (scope !== 'hotspot') {
      for (const s of signals) {
        if (hit(s.title) || hit(s.keyword) || hit(s.source) || hit(s.domain)) {
          entries.push({ kind: 'signal', at: s.createdAt, signal: s });
        }
      }
    }
    if (scope !== 'signal') {
      for (const h of hotspots) {
        if (
          hit(h.title) ||
          hit(h.summary || '') ||
          hit(h.source) ||
          hit(h.domain) ||
          h.tags.some((t) => hit(t))
        ) {
          entries.push({ kind: 'hotspot', at: h.createdAt, hotspot: h });
        }
      }
    }

    return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [term, scope, signals, hotspots]);

  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const slice = results.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const scopes: Array<{ id: Scope; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'signal', label: '信号' },
    { id: 'hotspot', label: '热点' }
  ];

  return (
    <div className="flex min-h-[75vh] flex-col gap-4 lg:min-h-0 lg:h-full">
      <div className="shrink-0">
        <div className="flex items-center gap-2 font-mono text-[9px] tracking-[0.24em] text-accent">
          <Search size={11} />
          QUERY
        </div>
        <h2 className="mt-1 text-[20px] font-semibold leading-tight text-ink">搜索</h2>
        <p className="mt-1 text-[11.5px] text-muted">在已捕获的信号与热点中检索标题、来源、领域和标签。</p>
      </div>

      <section className="shrink-0 rounded-2xl border border-line/80 bg-panel/40 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setTerm(query);
          }}
        >
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索热点内容…"
                aria-label="搜索热点内容"
                className="h-10 w-full rounded-lg border border-line/80 bg-abyss/80 pl-9 pr-3 text-[13px] text-ink outline-none transition placeholder:text-dim/80 hover:border-line focus:border-accent/50 focus:shadow-[0_0_0_3px_rgba(74,222,128,0.08)]"
              />
            </div>
            <button
              type="submit"
              className="h-10 shrink-0 rounded-lg border border-accent/40 bg-accent/15 px-4 text-[12px] text-accent transition-colors duration-200 hover:bg-accent/20"
            >
              搜索
            </button>
          </div>
        </form>

        <div className="mt-3 flex items-center gap-2">
          {scopes.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScope(s.id)}
              className={cn(
                'rounded-full border px-2.5 py-1 font-mono text-[10px] transition-colors duration-150',
                scope === s.id
                  ? 'border-accent/40 bg-accent/10 text-accent'
                  : 'border-line/80 text-dim hover:border-line hover:text-muted'
              )}
            >
              {s.label}
            </button>
          ))}
          {term ? (
            <span className="ml-auto font-mono text-[10px] text-dim">“{term}” · {results.length} 条结果</span>
          ) : null}
        </div>
      </section>

      <section className="flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-2xl border border-line/80 bg-panel/40">
        <div className="shrink-0 border-b border-line/70 px-4 py-3">
          <span className="font-mono text-[10px] tracking-[0.14em] text-dim">
            {term ? `SEARCH RESULT · ${results.length}` : 'SEARCH RESULT · 0'}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin p-4">
          {!term ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-full border border-line bg-abyss/70">
                <Search size={16} className="text-dim" />
              </span>
              <p className="font-mono text-[11px] tracking-[0.14em] text-muted">输入关键词开始检索</p>
              <p className="max-w-xs text-[11px] leading-relaxed text-dim">
                例如「OpenAI」「大模型」「智能体」，支持按信号和热点范围筛选。
              </p>
            </div>
          ) : slice.length === 0 ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-full border border-line bg-abyss/70">
                <SearchX size={16} className="text-dim" />
              </span>
              <p className="font-mono text-[11px] tracking-[0.14em] text-muted">没有找到匹配内容</p>
              <p className="max-w-xs text-[11px] leading-relaxed text-dim">换个更短的关键词，或把范围切到「全部」再试。</p>
            </div>
          ) : (
            <div className="space-y-3">
              {slice.map((entry, i) =>
                entry.kind === 'signal' ? (
                  <SignalRow key={entry.signal.id} s={entry.signal} index={(current - 1) * PAGE_SIZE + i + 1} />
                ) : (
                  <HotspotRow key={entry.hotspot.id} h={entry.hotspot} index={(current - 1) * PAGE_SIZE + i + 1} />
                )
              )}
            </div>
          )}
        </div>

        <Pagination page={current} total={results.length} pageSize={PAGE_SIZE} onChange={setPage} />
      </section>
    </div>
  );
}
