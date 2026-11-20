import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ToastItem, ToastKind } from '../utils';

const tones: Record<ToastKind, { bar: string; icon: typeof Info; color: string }> = {
  '': { bar: 'bg-accent/70', icon: Info, color: 'text-accent' },
  ok: { bar: 'bg-accent/70', icon: CheckCircle2, color: 'text-accent' },
  warn: { bar: 'bg-warn/80', icon: AlertTriangle, color: 'text-warn' },
  err: { bar: 'bg-danger/80', icon: XCircle, color: 'text-danger' }
};

export function Toasts({ items }: { items: ToastItem[] }) {
  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2"
      aria-live="polite"
    >
      {items.map((t) => {
        const tone = tones[t.kind] || tones[''];
        const Icon = tone.icon;
        return (
          <div
            key={t.id}
            className="animate-toast-in pointer-events-auto relative overflow-hidden rounded-xl border border-line/80 bg-panel/90 py-2.5 pl-3.5 pr-3 shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-xl"
          >
            <span className={`absolute inset-y-0 left-0 w-0.5 ${tone.bar}`} aria-hidden="true" />
            <div className="flex items-start gap-2.5">
              <Icon size={14} className={`mt-0.5 shrink-0 ${tone.color}`} />
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-ink">{t.title}</div>
                <div className="mt-0.5 break-words text-[11px] leading-relaxed text-muted">{t.body}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
