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

export type Trust = 'official' | 'media' | 'community' | 'search' | 'unknown' | 'blocked';

/** 来源提供的互动数据；没有则对应字段为空 */
export interface ItemMetrics {
  points?: number;
  comments?: number;
  stars?: number;
  forks?: number;
  language?: string;
}

/** 列表展示时由 Item 关联补充的字段，不重复落库 */
export interface FeedExtras {
  publishedAt?: string;
  fetchedAt?: string;
  originalSummary?: string;
  /** 抓取到的正文节选，默认折叠展示 */
  content?: string;
  /** 全文摘要：AI 生成，或 AI 不可用时取正文开头 */
  digest?: string;
  /** digest 是否由 AI 生成 */
  digestAi?: boolean;
  refs?: SourceRef[];
  trust?: Trust;
  publishers?: number;
  metrics?: ItemMetrics;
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
  metrics: ItemMetrics;
  /** 抓取到的正文节选（未抓取时为空） */
  content: string;
  /** 全文摘要：AI 生成，或 AI 不可用时取正文开头 */
  digest: string;
  /** digest 是否由 AI 生成 */
  digestAi: boolean;
  publishedAt: string;
  fetchedAt: string;
}

export interface Signal extends FeedExtras {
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
  credibility: number;
  aiReason: string;
  aiChecked: boolean;
  notify: boolean;
  /** verified = 通过核验；pending = 待人工确认（不推送） */
  status: 'verified' | 'pending';
  /** 未通过或待确认的原因 */
  reason: string;
  createdAt: string;
}

export interface Hotspot extends FeedExtras {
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
  aiReason: string;
  aiChecked: boolean;
  status: 'verified' | 'pending';
  reason: string;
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
  pending?: number;
  filtered?: number;
  created?: number;
  emailSent: boolean;
  aiUsed: boolean;
  errors: string[];
  skipped?: boolean;
  reason?: string;
  // 后台异步执行时返回，结果通过 SSE 推送
  started?: boolean;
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
