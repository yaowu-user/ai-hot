import type {
  EmailSettings,
  Hotspot,
  Keyword,
  RunReport,
  Settings,
  Signal,
  StateResponse
} from '../shared/types';

export interface RunResponse {
  ok: boolean;
  report: RunReport | { collect: RunReport; hotspot: RunReport };
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || '请求失败');
  return data;
}

function json(body: unknown, method = 'POST'): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

export const api = {
  state: () => request<StateResponse>('/api/state'),

  addKeyword: (payload: { word: string; domain: string; notify: boolean }) =>
    request<{
      ok: boolean;
      keyword: Keyword;
      backfill: { matched: number; scanned: number; hotspots: number };
    }>('/api/keywords', json(payload)),

  updateKeyword: (id: string, payload: { domain?: string; notify?: boolean }) =>
    request<{ ok: boolean; keyword: Keyword }>(
      `/api/keywords/${encodeURIComponent(id)}`,
      json(payload, 'PATCH')
    ),

  removeKeyword: (id: string) =>
    request<{ ok: boolean }>(`/api/keywords/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  saveSettings: (settings: Settings) =>
    request<{ ok: boolean; settings: Settings }>('/api/settings', json(settings)),

  run: (type: 'collect' | 'hotspot' | 'all') =>
    request<RunResponse>('/api/run', json({ type })),

  testEmail: (email: Partial<EmailSettings>) =>
    request<{ ok: boolean }>('/api/test-email', json(email))
};

export type { Signal, Hotspot, Keyword, Settings };
