import type { ToastItem } from '../utils';

export function Toasts({ items }: { items: ToastItem[] }) {
  return (
    <div id="toasts" className="toasts" aria-live="polite">
      {items.map((t) => (
        <div className={`toast ${t.kind}`.trim()} key={t.id}>
          <div className="toast-title">{t.title}</div>
          <div className="toast-body">{t.body}</div>
        </div>
      ))}
    </div>
  );
}
