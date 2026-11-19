import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Hotspot, Settings, Signal, StateResponse } from '../shared/types';
import { api } from './api';
import { Feed } from './components/Feed';
import { KeywordPanel } from './components/KeywordPanel';
import { Radar } from './components/Radar';
import { SettingsDialog } from './components/SettingsDialog';
import { Toasts } from './components/Toasts';
import { Topbar } from './components/Topbar';
import type { ToastItem, ToastKind } from './utils';

type Tab = 'signals' | 'hotspots';

function parseEvent<T>(ev: Event): T {
  return JSON.parse((ev as MessageEvent).data) as T;
}

function notifyDesktop(list: Signal[]): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const pending = list.filter((s) => s.notify !== false);
  if (!pending.length) return;
  const first = pending[0];
  try {
    const n = new Notification(`HOTPULSE · ${pending.length} 条新信号`, {
      body: first.title,
      tag: 'hotpulse-signal'
    });
    n.onclick = () => {
      window.focus();
      if (first.url) window.open(first.url, '_blank');
    };
  } catch {
    // 部分环境不支持构造通知，忽略
  }
}

export default function App() {
  const location = useLocation();
  const tab: Tab = location.pathname === '/hotspots' ? 'hotspots' : 'signals';

  const [state, setState] = useState<StateResponse | null>(null);
  const [domain, setDomain] = useState('all');
  const [pulse, setPulse] = useState<Signal[]>([]);
  const [scanning, setScanning] = useState(false);
  const [radarMeta, setRadarMeta] = useState('STANDBY');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((title: string, body: ReactNode, kind: ToastKind = '') => {
    const tid = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id: tid, title, body, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== tid));
    }, 5200);
  }, []);

  const load = useCallback(async () => {
    const data = await api.state();
    setState(data);
    return data;
  }, []);

  useEffect(() => {
    load()
      .then((data) => setPulse(data.signals.slice(0, 12)))
      .catch((err: unknown) => {
        toast('初始化失败', err instanceof Error ? err.message : '状态加载失败', 'err');
      });
  }, [load, toast]);

  // SSE 实时通道
  useEffect(() => {
    const es = new EventSource('/api/events');

    es.addEventListener('scan-start', (ev) => {
      const payload = parseEvent<{ type?: string }>(ev);
      setScanning(true);
      setRadarMeta(payload.type === 'hotspot' ? 'AGGREGATING' : 'SCANNING');
    });

    es.addEventListener('signals', (ev) => {
      const list = parseEvent<Signal[]>(ev);
      setState((prev) =>
        prev
          ? {
              ...prev,
              signals: [...list, ...prev.signals],
              stats: { ...prev.stats, signals: prev.stats.signals + list.length }
            }
          : prev
      );
      setPulse(list);
      const first = list[0];
      toast(
        `捕获 ${list.length} 条新信号`,
        first ? (
          <a href={first.url} target="_blank" rel="noopener noreferrer">
            {first.title}
          </a>
        ) : (
          ''
        )
      );
      notifyDesktop(list);
    });

    es.addEventListener('hotspots', (ev) => {
      const list = parseEvent<Hotspot[]>(ev);
      setState((prev) =>
        prev
          ? {
              ...prev,
              hotspots: [...list, ...prev.hotspots],
              stats: { ...prev.stats, hotspots: prev.stats.hotspots + list.length }
            }
          : prev
      );
      toast(`AI 聚合了 ${list.length} 条热点`, '切到「热点流」查看');
    });

    es.addEventListener('scan', (ev) => {
      const payload = parseEvent<{ report?: { errors?: string[] }; status?: StateResponse['status'] }>(ev);
      setState((prev) => (prev && payload.status ? { ...prev, status: payload.status } : prev));
      setScanning(false);
      setRadarMeta('STANDBY');
      const errors = payload.report?.errors || [];
      if (errors.length) toast('扫描完成，但有告警', errors[0], 'warn');
    });

    es.addEventListener('status', (ev) => {
      const status = parseEvent<StateResponse['status']>(ev);
      setState((prev) => (prev ? { ...prev, status } : prev));
    });

    return () => es.close();
  }, [toast]);

  const domains = useMemo(() => {
    const fromSettings = state?.settings.domains || [];
    const fromKeywords = (state?.keywords || []).map((k) => k.domain);
    return Array.from(new Set([...fromSettings, ...fromKeywords].filter(Boolean)));
  }, [state?.settings.domains, state?.keywords]);

  // 领域被删除或尚未加载时回到「全部领域」
  const activeDomain = domain === 'all' || domains.includes(domain) ? domain : 'all';

  const scan = async () => {
    if (scanning) return;
    setScanning(true);
    setRadarMeta('SCANNING');
    toast('扫描指令已下发', '正在抓取数据源并聚合热点，请稍候…');
    try {
      const data = await api.run('all');
      const collect = 'collect' in data.report ? data.report.collect : data.report;
      const hotspot = 'collect' in data.report ? data.report.hotspot : null;
      await load();
      if (collect.skipped) toast('已有任务在执行', '等当前扫描结束再试', 'warn');
      else if (collect.errors.length) toast('扫描完成，但有告警', collect.errors[0], 'warn');
      else
        toast(
          '扫描完成',
          `抓取 ${collect.fetched ?? 0} 条，命中 ${collect.signals ?? 0} 条，新增热点 ${hotspot?.created ?? 0} 条`
        );
    } catch (err) {
      toast('扫描失败', err instanceof Error ? err.message : '未知错误', 'err');
    } finally {
      setScanning(false);
      setRadarMeta('STANDBY');
    }
  };

  const refresh = async () => {
    try {
      await load();
      toast('已刷新', '数据同步完成');
    } catch (err) {
      toast('刷新失败', err instanceof Error ? err.message : '未知错误', 'err');
    }
  };

  const enableNotifications = async () => {
    if (!('Notification' in window)) {
      toast('浏览器不支持', '当前浏览器没有桌面通知能力', 'warn');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') toast('桌面通知已开启', '命中关键词时会弹系统提醒');
    else toast('未开启通知', '可以稍后在浏览器权限里允许', 'warn');
  };

  const handleAdded = (keyword: StateResponse['keywords'][number]) => {
    setState((prev) => (prev ? { ...prev, keywords: [...prev.keywords, keyword] } : prev));
  };

  const handleRemoved = (id: string) => {
    setState((prev) => (prev ? { ...prev, keywords: prev.keywords.filter((k) => k.id !== id) } : prev));
  };

  const handleSaved = (settings: Settings) => {
    setState((prev) => (prev ? { ...prev, settings } : prev));
  };

  if (location.pathname !== '/signals' && location.pathname !== '/hotspots') {
    return <Navigate to="/signals" replace />;
  }

  const signals = state?.signals || [];
  const hotspots = state?.hotspots || [];

  return (
    <>
      <div className="page-grain" aria-hidden="true" />

      <Topbar
        status={state?.status || null}
        signalTotal={state?.stats.signals ?? 0}
        scanning={scanning}
        onScan={scan}
        onOpenSettings={() => setSettingsOpen(true)}
        onEnableNotifications={enableNotifications}
      />

      <main className="layout">
        <aside className="col-left">
          <Radar pulse={pulse} scanning={scanning} meta={radarMeta} />
          <KeywordPanel
            keywords={state?.keywords || []}
            domains={domains}
            onAdded={handleAdded}
            onRemoved={handleRemoved}
            toast={toast}
          />
        </aside>

        <Feed
          tab={tab}
          domain={activeDomain}
          domains={domains}
          signals={signals}
          hotspots={hotspots}
          signalTotal={signals.length}
          hotspotTotal={hotspots.length}
          onDomainChange={setDomain}
          onRefresh={refresh}
        />
      </main>

      <SettingsDialog
        open={settingsOpen}
        settings={state?.settings || null}
        onClose={() => setSettingsOpen(false)}
        onSaved={handleSaved}
        toast={toast}
      />

      <Toasts items={toasts} />
    </>
  );
}
