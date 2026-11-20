import { useState } from 'react';
import type { FormEvent } from 'react';
import { Bell, ChevronDown, Hash, Plus, X } from 'lucide-react';
import type { Keyword } from '../../shared/types';
import { api } from '../api';
import type { Notify } from '../utils';

interface KeywordPanelProps {
  keywords: Keyword[];
  domains: string[];
  onAdded: (keyword: Keyword) => void;
  onUpdated: (keyword: Keyword) => void;
  onRemoved: (id: string) => void;
  toast: Notify;
}

export function KeywordPanel({ keywords, domains, onAdded, onUpdated, onRemoved, toast }: KeywordPanelProps) {
  const [word, setWord] = useState('');
  const [domain, setDomain] = useState(domains[0] || '未分类');
  const [customDomain, setCustomDomain] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // 领域列表异步到达或被删除时，保证下拉框始终有有效值
  const activeDomain = domains.includes(domain) ? domain : domains[0] || '未分类';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = word.trim();
    if (!value || busy) return;
    const target = customDomain.trim() || activeDomain;
    setBusy(true);
    try {
      const data = await api.addKeyword({ word: value, domain: target, notify });
      setWord('');
      setCustomDomain('');
      onAdded(data.keyword);
      const hit = data.backfill?.matched || 0;
      const hotspots = data.backfill?.hotspots || 0;
      const scanned = data.backfill?.scanned || 0;
      if (hit > 0) {
        toast(
          '关键词已上线',
          `已检索并回扫到 ${hit} 条相关信号${hotspots ? `、${hotspots} 条热点` : ''}`
        );
      } else if (hotspots > 0) {
        toast('关键词已上线', `已生成 ${hotspots} 条「${value}」热点`);
      } else if (scanned > 0) {
        toast('关键词已上线', `扫描了 ${scanned} 条相关内容，均未通过相关性校验，后续命中会提醒`);
      } else {
        toast('关键词已上线', `当前内容源暂未匹配到「${value}」，后续采集命中会实时提醒`);
      }
    } catch (err) {
      toast('添加失败', err instanceof Error ? err.message : '未知错误', 'err');
    } finally {
      setBusy(false);
    }
  };

  const changeDomain = async (keyword: Keyword, next: string) => {
    if (next === '__new__') {
      const created = window.prompt('输入新分类名称（最多 20 个字）', '');
      if (!created) return;
      next = created.trim().slice(0, 20);
    }
    if (!next || next === keyword.domain || updatingId) return;
    setUpdatingId(keyword.id);
    try {
      const data = await api.updateKeyword(keyword.id, { domain: next });
      onUpdated(data.keyword);
      toast('分类已更新', `「${keyword.word}」已归入「${next}」`);
    } catch (err) {
      toast('分类更新失败', err instanceof Error ? err.message : '未知错误', 'err');
    } finally {
      setUpdatingId(null);
    }
  };

  const remove = async (keyword: Keyword) => {
    if (!window.confirm(`停止监控「${keyword.word}」？`)) return;
    try {
      await api.removeKeyword(keyword.id);
      onRemoved(keyword.id);
    } catch (err) {
      toast('删除失败', err instanceof Error ? err.message : '未知错误', 'err');
    }
  };

  return (
    <section className="relative flex min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl border border-line/80 bg-panel/50 p-4 lg:h-full">
      <div className="mb-4 flex shrink-0 items-center justify-between">
        <div className="flex items-center gap-2">
          <Hash size={13} className="text-cyan" strokeWidth={1.8} />
          <h2 className="font-mono text-[10px] font-semibold tracking-[0.22em] text-ink">WATCH LIST</h2>
        </div>
        <span className="rounded-full border border-line/80 bg-abyss/70 px-2 py-0.5 font-mono text-[8px] tracking-[0.12em] text-dim">
          {keywords.length} 个监控中
        </span>
      </div>

      <p className="mb-3 shrink-0 text-[10.5px] leading-relaxed text-dim">
        「未分类」是新增关键词时的默认分类。列表右侧的下拉框可直接改分类；也可以在下方新建分类。
      </p>

      <form className="shrink-0" autoComplete="off" onSubmit={submit}>
        <div className="relative">
          <Plus size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dim" />
          <input
            type="text"
            maxLength={40}
            placeholder="输入要盯的关键词，如 Gemini 3"
            aria-label="监控关键词"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            className="h-9 w-full rounded-lg border border-line/80 bg-abyss/80 pl-8 pr-3 text-[13px] text-ink outline-none transition placeholder:text-dim/80 hover:border-line focus:border-accent/50 focus:shadow-[0_0_0_3px_rgba(74,222,128,0.08)]"
          />
        </div>

        <div className="mt-3 flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <select
              aria-label="所属领域"
              value={activeDomain}
              onChange={(e) => setDomain(e.target.value)}
              className="h-8 w-full cursor-pointer appearance-none rounded-lg border border-line/80 bg-abyss/80 pl-2.5 pr-7 font-mono text-[11px] text-muted outline-none transition hover:border-line focus:border-accent/50"
            >
              {domains.map((d) => (
                <option key={d} value={d} className="bg-panel text-ink">
                  {d}
                </option>
              ))}
            </select>
            <ChevronDown size={11} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-dim" />
          </div>

          <label className="flex shrink-0 cursor-pointer select-none items-center gap-1.5 text-[10px] text-muted">
            <input
              type="checkbox"
              checked={notify}
              onChange={(e) => setNotify(e.target.checked)}
              className="peer sr-only"
            />
            <span className="relative h-4 w-7 rounded-full border border-line bg-abyss transition-colors duration-200 peer-checked:border-accent/50 peer-checked:bg-accent/25 peer-checked:[&>span]:translate-x-3 peer-checked:[&>span]:bg-accent">
              <span className="absolute left-0.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-dim transition-all duration-200" />
            </span>
            命中通知
          </label>

          <button
            type="submit"
            disabled={busy}
            className="h-8 shrink-0 rounded-lg border border-accent/35 bg-accent/10 px-3 text-[11px] text-accent transition-colors duration-200 hover:bg-accent/15 disabled:opacity-50"
          >
            添加
          </button>
        </div>

        <input
          type="text"
          maxLength={20}
          placeholder="或新建分类，如「日本市场」「动漫」（留空则用上方分类）"
          aria-label="新建分类"
          value={customDomain}
          onChange={(e) => setCustomDomain(e.target.value)}
          className="mt-2 h-8 w-full rounded-lg border border-line/80 bg-abyss/80 px-2.5 text-[11px] text-ink outline-none transition placeholder:text-dim/80 hover:border-line focus:border-accent/50"
        />
      </form>

      <ul className="mt-3.5 max-h-[clamp(160px,calc(100dvh_-_470px),460px)] min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5 lg:max-h-none">
        {keywords.length === 0 ? (
          <li className="rounded-lg border border-dashed border-line/70 px-3 py-4 text-center text-[11px] leading-relaxed text-dim">
            还没有监控目标。添加一个关键词，命中后会立刻通知你。
          </li>
        ) : (
          keywords.map((k) => (
            <li
              key={k.id}
              className="group flex items-center gap-2 rounded-lg border border-transparent py-2 pl-2 pr-1 transition-colors duration-150 hover:border-line/80 hover:bg-abyss/60"
            >
              <span className="font-mono text-[12px] text-accent/60">#</span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink" title={k.word}>
                {k.word}
              </span>
              {k.notify ? <Bell size={10} className="shrink-0 text-accent/60" aria-label="命中会通知" /> : null}
              <select
                value={k.domain}
                onChange={(e) => changeDomain(k, e.target.value)}
                disabled={updatingId === k.id}
                title="修改分类"
                aria-label={`修改 ${k.word} 的分类`}
                className="h-5 max-w-[88px] shrink-0 cursor-pointer rounded border border-line/80 bg-transparent px-1 font-mono text-[8px] text-dim outline-none transition-colors duration-150 hover:border-accent/40 hover:text-muted focus:border-accent/50 disabled:opacity-50"
              >
                {Array.from(new Set([...domains, k.domain])).map((d) => (
                  <option key={d} value={d} className="bg-panel text-ink">
                    {d}
                  </option>
                ))}
                <option value="__new__" className="bg-panel text-ink">
                  ＋ 新建分类
                </option>
              </select>
              <button
                type="button"
                title="删除"
                aria-label={`删除关键词 ${k.word}`}
                onClick={() => remove(k)}
                className="grid h-6 w-6 shrink-0 place-items-center rounded text-dim opacity-0 transition-all duration-150 hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
              >
                <X size={13} />
              </button>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
