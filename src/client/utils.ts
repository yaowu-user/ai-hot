import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** 合并 Tailwind 类名（Aceternity UI 组件通用工具） */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function pad(n: number): string {
  return String(n).padStart(3, '0');
}

export function timeAgo(iso?: string | null): string {
  const diff = (Date.now() - Date.parse(iso || '')) / 1000;
  if (!Number.isFinite(diff)) return '';
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

/** 完整本地时间，用于悬停提示与复制内容 */
export function fmtDateTime(iso?: string | null): string {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function clock(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toTimeString().slice(0, 8);
}

export function isFresh(iso?: string | null): boolean {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) && Date.now() - t < 120000;
}

export function safeUrl(url?: string | null): string {
  const u = String(url || '');
  return /^https?:\/\//i.test(u) ? u : '#';
}

export type ToastKind = '' | 'warn' | 'err' | 'ok';

export interface ToastItem {
  id: number;
  title: string;
  body: ReactNode;
  kind: ToastKind;
}

export type Notify = (title: string, body: ReactNode, kind?: ToastKind) => void;
