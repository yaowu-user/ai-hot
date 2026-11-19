export interface EmailSettings {
  enabled: boolean;
  to: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface Settings {
  domains: string[];
  collectIntervalMin: number;
  hotspotIntervalMin: number;
  email: EmailSettings;
}

export interface Keyword {
  id: string;
  word: string;
  domain: string;
  notify: boolean;
  createdAt: string;
}

export interface SourceRef {
  source: string;
  sourceName: string;
  url: string;
}

export interface Item {
  id: string;
  source: string;
  sourceName: string;
  lang: string;
  title: string;
  url: string;
  summary: string;
  /** 标题指纹，用于跨源近似去重 */
  fingerprint: string;
  /** 同一事件的全部来源引用，长度即交叉来源数 */
  refs: SourceRef[];
  publishedAt: string;
  fetchedAt: string;
}

export interface Signal {
  id: string;
  keywordId: string;
  keyword: string;
  domain: string;
  itemId: string;
  title: string;
  url: string;
  source: string;
  lang: string;
  score: number;
  aiChecked: boolean;
  notify: boolean;
  createdAt: string;
}

export interface Hotspot {
  id: string;
  domain: string;
  itemId: string;
  title: string;
  url: string;
  source: string;
  lang: string;
  summary: string;
  tags: string[];
  score: number;
  /** AI 可信度 0-100，0 表示未经 AI 校验 */
  credibility: number;
  /** 交叉来源数 */
  sources: number;
  aiChecked: boolean;
  createdAt: string;
}

export interface RunReport {
  type: 'collect' | 'hotspot';
  at: string;
  fetched?: number;
  fresh?: number;
  matched?: number;
  signals?: number;
  fakeBlocked?: number;
  created?: number;
  emailSent: boolean;
  aiUsed: boolean;
  errors: string[];
  skipped?: boolean;
  reason?: string;
}

export interface SchedulerStatus {
  busy: boolean;
  lastCollectAt: string | null;
  nextCollectAt: string | null;
  lastHotspotAt: string | null;
  nextHotspotAt: string | null;
  aiEnabled: boolean;
  model: string;
  sseClients: number;
}

export interface StateResponse {
  settings: Settings;
  keywords: Keyword[];
  signals: Signal[];
  hotspots: Hotspot[];
  runs: RunReport[];
  status: SchedulerStatus;
  stats: {
    items: number;
    signals: number;
    hotspots: number;
  };
}
