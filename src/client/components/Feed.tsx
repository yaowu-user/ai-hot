import { Link } from 'react-router-dom';
import type { CSSProperties } from 'react';
import type { Hotspot, Signal } from '../../shared/types';
import { isFresh, pad, safeUrl, timeAgo } from '../utils';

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
  const visibleSignals = domain === 'all' ? signals : signals.filter((s) => s.domain === domain);
  const visibleHotspots = domain === 'all' ? hotspots : hotspots.filter((h) => h.domain === domain);

  return (
    <section className="col-right">
      <div className="tabs">
        <Link className={`tab ${tab === 'signals' ? 'active' : ''}`} to="/signals">
          信号流 <em>{signalTotal}</em>
        </Link>
        <Link className={`tab ${tab === 'hotspots' ? 'active' : ''}`} to="/hotspots">
          热点流 <em>{hotspotTotal}</em>
        </Link>
        <div className="tab-spacer" />
        <select
          className="mini-select"
          aria-label="领域筛选"
          value={domain}
          onChange={(e) => onDomainChange(e.target.value)}
        >
          <option value="all">全部领域</option>
          {domains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <button className="icon-btn" type="button" onClick={onRefresh}>
          刷新
        </button>
      </div>

      <div className={`feed ${tab === 'signals' ? '' : 'hidden'}`}>
        {visibleSignals.length === 0 ? (
          <div className="empty">
            <p className="empty-title">雷达已上线，暂无信号</p>
            <p className="empty-sub">添加关键词后点击「立即扫描」，命中真实内容时这里会实时亮起。</p>
          </div>
        ) : (
          visibleSignals.map((s, i) => (
            <article className={`feed-item ${isFresh(s.createdAt) ? 'is-fresh' : ''}`} key={s.id}>
              <div className="fi-idx">{pad(i + 1)}</div>
              <div className="fi-main">
                <div className="fi-meta">
                  <span className="src">{s.source}</span>
                  <span className="kw">#{s.keyword}</span>
                  <span>{timeAgo(s.createdAt)}</span>
                </div>
                <h3 className="fi-title">
                  <a href={safeUrl(s.url)} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                </h3>
                <div className="fi-foot">
                  <span className="score">
                    <i style={{ '--v': Number(s.score) || 0 } as CSSProperties} />
                    价值 {Number(s.score) || 0}
                  </span>
                  <span className="tag ai">{s.aiChecked ? 'AI 已核验' : '字面匹配'}</span>
                  {s.domain ? <span className="tag">{s.domain}</span> : null}
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      <div className={`feed ${tab === 'hotspots' ? '' : 'hidden'}`}>
        {visibleHotspots.length === 0 ? (
          <div className="empty">
            <p className="empty-title">热点还未聚合</p>
            <p className="empty-sub">配置 OpenRouter Key 后，AI 会定时从抓取内容里挑出值得关注的热点。</p>
          </div>
        ) : (
          visibleHotspots.map((h, i) => (
            <article className={`feed-item ${isFresh(h.createdAt) ? 'is-fresh' : ''}`} key={h.id}>
              <div className="fi-idx">{pad(i + 1)}</div>
              <div className="fi-main">
                <div className="fi-meta">
                  <span className="src">{h.source}</span>
                  <span className="kw">{h.domain}</span>
                  <span>{timeAgo(h.createdAt)}</span>
                </div>
                <h3 className="fi-title">
                  <a href={safeUrl(h.url)} target="_blank" rel="noopener noreferrer">
                    {h.title}
                  </a>
                </h3>
                {h.summary ? <p className="fi-summary">{h.summary}</p> : null}
                <div className="fi-foot">
                  <span className="score">
                    <i style={{ '--v': Number(h.score) || 0 } as CSSProperties} />
                    热度 {Number(h.score) || 0}
                  </span>
                  {h.credibility > 0 ? (
                    <span className="tag ai">
                      可信 {h.credibility} · {h.sources} 源
                    </span>
                  ) : null}
                  {!h.aiChecked ? <span className="tag">规则排序</span> : null}
                  <span className="tag domain">{h.domain}</span>
                  {h.tags.map((t) => (
                    <span className="tag" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
