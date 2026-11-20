import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}

// 生成形如 1 … 4 5 6 … 12 的页码序列
function pageWindow(page: number, pages: number): Array<number | 'gap'> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const items: Array<number | 'gap'> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pages - 1, page + 1);
  if (start > 2) items.push('gap');
  for (let p = start; p <= end; p += 1) items.push(p);
  if (end < pages - 1) items.push('gap');
  items.push(pages);
  return items;
}

export function Pagination({ page, total, pageSize, onChange }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const current = Math.min(page, pages);

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line/60 px-4 py-3">
      <span className="font-mono text-[10px] tracking-[0.06em] text-dim">
        第 {current} / {pages} 页 · 共 {total} 条
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="上一页"
          disabled={current === 1}
          onClick={() => onChange(current - 1)}
          className="grid h-7 w-7 place-items-center rounded-md border border-line/80 text-muted transition-colors duration-150 hover:border-accent/40 hover:text-accent disabled:opacity-30"
        >
          <ChevronLeft size={13} />
        </button>
        {pageWindow(current, pages).map((p, i) =>
          p === 'gap' ? (
            <span key={`gap-${i}`} className="px-1 font-mono text-[10px] text-dim">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onChange(p)}
              aria-current={p === current ? 'page' : undefined}
              className={
                p === current
                  ? 'h-7 min-w-7 rounded-md border border-accent/40 bg-accent/10 px-1.5 font-mono text-[10px] text-accent'
                  : 'h-7 min-w-7 rounded-md border border-transparent px-1.5 font-mono text-[10px] text-dim transition-colors duration-150 hover:border-line hover:text-muted'
              }
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          aria-label="下一页"
          disabled={current === pages}
          onClick={() => onChange(current + 1)}
          className="grid h-7 w-7 place-items-center rounded-md border border-line/80 text-muted transition-colors duration-150 hover:border-accent/40 hover:text-accent disabled:opacity-30"
        >
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  );
}
