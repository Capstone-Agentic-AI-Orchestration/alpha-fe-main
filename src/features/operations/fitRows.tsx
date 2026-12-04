import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * The Operations Center fits the window on a desktop or projector instead of
 * scrolling. Matches the `fit` screen in tailwind.config.js.
 */
export const FIT_QUERY = '(min-width: 1024px) and (min-height: 700px)';

/**
 * How many fixed-height rows fit in a box that the layout sizes to the window.
 * Heights are given in pixels at a 16px root font size, as the rows' Tailwind
 * classes are in rem (h-12 is 48); they are scaled to the page's actual root
 * size, which is 15px or 14px in this app, so no row-sized gap is left unused.
 * On smaller screens (where the page scrolls), in tests and on the server it
 * keeps the fallback.
 */
export function useFitRows<T extends HTMLElement>(rowHeight: number, { reserved = 0, fallback = 8 }: { reserved?: number; fallback?: number } = {}) {
  const ref = useRef<T>(null);
  const [rows, setRows] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(FIT_QUERY);
    const measure = () => {
      const remScale = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      setRows(media.matches ? Math.max(1, Math.floor((element.clientHeight - reserved * remScale) / (rowHeight * remScale))) : fallback);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    media.addEventListener('change', measure);
    return () => { observer.disconnect(); media.removeEventListener('change', measure); };
  }, [rowHeight, reserved, fallback]);
  return [ref, rows] as const;
}

/** One page of a list: the page clamped to the pages there are. */
export function pageOf<T>(items: T[], page: number, size: number): { visible: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages - 1);
  return { visible: items.slice(current * size, current * size + size), page: current, pages };
}

/** "1–8 of 15 requests" with previous and next. Nothing when everything fits on one page. */
export function Pager({ page, pages, size, total, noun, onPage }: Readonly<{
  page: number; pages: number; size: number; total: number; noun: string; onPage: (page: number) => void;
}>) {
  if (pages <= 1) return null;
  const first = page * size + 1;
  const button = 'rounded-md border border-divider p-1 text-content-secondary hover:bg-surface-high disabled:opacity-40';
  return <div className="flex shrink-0 items-center justify-end gap-2 pt-2 text-[11px] text-content-muted">
    <span className="tabular-nums">{first}–{Math.min(total, first + size - 1)} of {total} {noun}</span>
    <button type="button" aria-label="Previous page" className={button} disabled={page === 0} onClick={() => onPage(page - 1)}><ChevronLeft className="h-3.5 w-3.5" /></button>
    <button type="button" aria-label="Next page" className={button} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}><ChevronRight className="h-3.5 w-3.5" /></button>
  </div>;
}
