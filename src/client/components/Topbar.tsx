import { useEffect, useState } from 'react';
import type { SchedulerStatus } from '../../shared/types';
import { clock } from '../utils';

interface TopbarProps {
  status: SchedulerStatus | null;
  signalTotal: number;
  scanning: boolean;
  onScan: () => void;
  onOpenSettings: () => void;
  onEnableNotifications: () => void;
}

export function Topbar({ status, signalTotal, scanning, onScan, onOpenSettings, onEnableNotifications }: TopbarProps) {
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => {
      const next = Date.parse(status?.nextCollectAt || '');
      setLeft(Number.isFinite(next) ? Math.max(0, Math.round((next - Date.now()) / 1000)) : null);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [status?.nextCollectAt]);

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

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <i />
        </div>
        <div className="brand-text">
          <h1>HOTPULSE</h1>
          <p>AI 热点雷达 · 吃瓜第一线</p>
        </div>
      </div>

      <div className="status-strip">
        <div className="stat">
          <span className="k">LAST SCAN</span>
          <strong>{clock(status?.lastCollectAt)}</strong>
        </div>
        <div className="stat">
          <span className="k">NEXT SCAN</span>
          <strong>{nextText}</strong>
        </div>
        <div className="stat">
          <span className="k">AI ENGINE</span>
          <strong className={aiEnabled ? 'ok' : 'warn'}>{aiEnabled ? model || '已启用' : '未配置'}</strong>
        </div>
        <div className="stat">
          <span className="k">SIGNALS</span>
          <strong>{signalTotal}</strong>
        </div>
      </div>

      <div className="actions">
        <button className="icon-btn" type="button" title="开启浏览器桌面通知" onClick={onEnableNotifications}>
          通知
        </button>
        <button className="btn" type="button" onClick={onOpenSettings}>
          设置
        </button>
        <button className="btn primary" type="button" onClick={onScan} disabled={scanning}>
          <i className="pulse-dot" aria-hidden="true" />
          立即扫描
        </button>
      </div>
    </header>
  );
}
