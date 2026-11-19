import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Keyword } from '../../shared/types';
import { api } from '../api';
import type { Notify } from '../utils';

interface KeywordPanelProps {
  keywords: Keyword[];
  domains: string[];
  onAdded: (keyword: Keyword) => void;
  onRemoved: (id: string) => void;
  toast: Notify;
}

export function KeywordPanel({ keywords, domains, onAdded, onRemoved, toast }: KeywordPanelProps) {
  const [word, setWord] = useState('');
  const [domain, setDomain] = useState(domains[0] || '未分类');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);

  // 领域列表异步到达或被删除时，保证下拉框始终有有效值
  const activeDomain = domains.includes(domain) ? domain : domains[0] || '未分类';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = word.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const data = await api.addKeyword({ word: value, domain: activeDomain, notify });
      setWord('');
      onAdded(data.keyword);
      const hit = data.backfill?.matched || 0;
      const scanned = data.backfill?.scanned || 0;
      if (hit > 0) {
        toast('关键词已上线', `已从近期内容回扫到 ${hit} 条相关信号`);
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
    <section className="panel kw-panel">
      <div className="panel-head">
        <h2>监控关键词</h2>
        <span className="hint">{keywords.length} 个</span>
      </div>
      <form className="kw-form" autoComplete="off" onSubmit={submit}>
        <input
          type="text"
          maxLength={40}
          placeholder="输入要盯的关键词，如 Gemini 3"
          aria-label="监控关键词"
          value={word}
          onChange={(e) => setWord(e.target.value)}
        />
        <div className="kw-form-row">
          <select aria-label="所属领域" value={activeDomain} onChange={(e) => setDomain(e.target.value)}>
            {domains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <label className="switch">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>命中通知</span>
          </label>
          <button className="btn primary small" type="submit" disabled={busy}>
            添加
          </button>
        </div>
      </form>
      <ul className="kw-list">
        {keywords.length === 0 ? (
          <li className="kw-empty">还没有监控目标。添加一个关键词，命中后会立刻通知你。</li>
        ) : (
          keywords.map((k) => (
            <li className="kw-item" key={k.id}>
              <span className="kw-word" title={k.word}>
                {k.word}
              </span>
              <span className="kw-domain">{k.domain}</span>
              <button className="kw-del" type="button" title="删除" onClick={() => remove(k)}>
                ×
              </button>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
