import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Link, useLocation } from 'react-router-dom';
import { Activity, Eye, Search } from 'lucide-react';
import type { Hotspot, Settings, Signal, StateResponse } from '../shared/types';
import { api } from './api';
import { SettingsDialog } from './components/SettingsDialog';
import { Toasts } from './components/Toasts';
import { Topbar } from './components/Topbar';
import { AuroraBackground } from './components/fx/AuroraBackground';
import { KeywordsPage } from './pages/KeywordsPage';
import { RadarPage } from './pages/RadarPage';
import { SearchPage } from './pages/SearchPage';
import { cn } from './utils';
import type { ToastItem, ToastKind } from './utils';

type Tab = 'signals' | 'hotspots';
type Page = 'radar' | 'keywords' | 'search';

const navItems = [
  { id: 'radar', to: '/signals', label: '热点雷达', icon: Activity },
  { id: 'keywords', to: '/keywords', label: '监控词', icon: Eye },
  { id: 'search', to: '/search', label: '搜索', icon: Search }
] as const;

// 固定背景层：低透明度极光 + 网格 + 噪点，只负责氛围
function BackgroundFX() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_-10%,rgba(74,222,128,0.10),transparent_45%),radial-gradient(ellipse_at_92%_4%,rgba(34,211,238,0.07),transparent_42%)]" />
      <div className="absolute inset-0 opacity-50 [background-image:linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_50%_0%,black_18%,transparent_78%)]" />
      <AuroraBackground className="opacity-80" />
      <div className="noise absolute inset-0" />
    </div>
  );
}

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
      // 同步最新一轮 runs 与新增热点，供顶部新增热点计数使用
      void load().catch(() => undefined);
    });

    es.addEventListener('status', (ev) => {
      const status = parseEvent<StateResponse['status']>(ev);
      setState((prev) => (prev ? { ...prev, status } : prev));
    });

    return () => es.close();
  }, [toast, load]);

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
    let background = false;
    try {
      const data = await api.run('all');
      if ('started' in data.report && data.report.started) {
        // 服务端后台执行，结果经 SSE 推送；保持 scanning 状态直到收到 scan 事件
        background = true;
        return;
      }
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
      if (!background) {
        setScanning(false);
        setRadarMeta('STANDBY');
      }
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
    // 回扫产生的新信号/热点可能早于 SSE 到达，主动拉一次完整状态
    void load().catch(() => undefined);
  };

  const handleRemoved = (id: string) => {
    setState((prev) => (prev ? { ...prev, keywords: prev.keywords.filter((k) => k.id !== id) } : prev));
  };

  const handleUpdated = (keyword: StateResponse['keywords'][number]) => {
    setState((prev) =>
      prev
        ? {
            ...prev,
            keywords: prev.keywords.map((k) => (k.id === keyword.id ? keyword : k))
          }
        : prev
    );
    // 改分类会同步迁移已生成内容，重新拉取让雷达页立即生效
    void load().catch(() => undefined);
  };

  const handleSaved = (settings: Settings) => {
    setState((prev) => (prev ? { ...prev, settings } : prev));
  };

  const validPaths = ['/signals', '/hotspots', '/keywords', '/search'];
  if (!validPaths.includes(location.pathname)) {
    return <Navigate to="/signals" replace />;
  }
  const page: Page = location.pathname.startsWith('/keywords')
    ? 'keywords'
    : location.pathname.startsWith('/search')
      ? 'search'
      : 'radar';

  const signals = state?.signals || [];
  const hotspots = state?.hotspots || [];

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <BackgroundFX />

      <Topbar
        status={state?.status || null}
        signalTotal={state?.stats.signals ?? 0}
        hotspots={hotspots}
        runs={state?.runs || []}
        scanning={scanning}
        onScan={scan}
        onOpenSettings={() => setSettingsOpen(true)}
        onEnableNotifications={enableNotifications}
      />

      <nav
        aria-label="主导航"
        className="relative z-10 mx-auto flex w-full max-w-[1280px] shrink-0 items-center gap-1.5 overflow-x-auto px-3 pt-4 lg:px-5"
      >
        {navItems.map(({ id, to, label, icon: Icon }) => (
          <Link
            key={id}
            to={to}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] transition-colors duration-150',
              page === id
                ? 'bg-accent/10 text-accent shadow-[inset_0_0_0_1px_rgba(74,222,128,0.18)]'
                : 'text-muted hover:text-ink'
            )}
          >
            <Icon size={13} />
            {label}
          </Link>
        ))}
      </nav>

      <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col overflow-y-auto scroll-thin px-3 pb-4 pt-4 lg:overflow-hidden lg:px-5">
        {page === 'radar' ? (
          <RadarPage
            tab={tab}
            domain={activeDomain}
            domains={domains}
            signals={signals}
            hotspots={hotspots}
            onDomainChange={setDomain}
            onRefresh={refresh}
          />
        ) : page === 'keywords' ? (
          <KeywordsPage
            keywords={state?.keywords || []}
            domains={domains}
            pulse={pulse}
            scanning={scanning}
            radarMeta={radarMeta}
            onAdded={handleAdded}
            onUpdated={handleUpdated}
            onRemoved={handleRemoved}
            toast={toast}
          />
        ) : (
          <SearchPage signals={signals} hotspots={hotspots} />
        )}
      </main>

      <SettingsDialog
        open={settingsOpen}
        settings={state?.settings || null}
        onClose={() => setSettingsOpen(false)}
        onSaved={handleSaved}
        toast={toast}
      />

      <Toasts items={toasts} />
    </div>
  );
}
