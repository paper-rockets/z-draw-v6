import React from 'react';
import { renderMenuIcon } from './MenuIcon';

/*
 * Pages with arrows (owner 2026-11-12: "no scroll").
 * A long list shows only as many rows as fit in the menu's free height,
 * with a joined bar of back / "page of pages" / next under it.
 * The fit is measured after each render: how far the menu is over its
 * height cap (or how much room is left under it), in whole rows.
 */

const PAGER_GUESS = 56;

function scrollerOf(start: HTMLElement, frame: HTMLElement): HTMLElement {
  for (let node: HTMLElement | null = start; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) return node;
    if (node === frame) break;
  }
  return frame;
}

export interface PagedRows<T> {
  rows: T[];
  /** Put on the element that holds the rows (the grid, or the column of rows). */
  bodyRef: React.RefObject<HTMLDivElement>;
  pager: React.ReactNode;
}

/*
 * How it measures: show every row (hidden) first, wait two frames so the menu is
 * placed with all its rows (menuPlace gives it the most room it can have), then
 * cut back once by the rows that overflow. A second look after that only trims
 * a row more if the page bar still does not fit. Never grows back: a new list
 * or a resized screen starts the measure again from every row.
 */
export function usePagedRows<T>(items: T[], enabled: boolean, bookId?: string, maxRows?: number): PagedRows<T> {
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState(items.length);
  const [page, setPage] = React.useState(0);
  const [pass, setPass] = React.useState(0);
  const lastLength = React.useRef(items.length);

  // A new list (search, new tab) starts again at page 1 and is measured again.
  if (lastLength.current !== items.length) {
    lastLength.current = items.length;
    if (page !== 0) setPage(0);
    if (size !== items.length) setSize(items.length);
    if (pass !== 0) setPass(0);
  }
  React.useEffect(() => {
    if (!enabled) return undefined;
    // Screen turned or resized: show every row again, then measure again.
    const again = () => { setSize(items.length); setPass(0); };
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, [enabled, items.length]);

  // maxRows (book field): never more than this many rows on a page, even when more would fit.
  const cap = maxRows && maxRows > 0 ? maxRows : items.length;
  const pageSize = enabled ? Math.max(1, Math.min(size, items.length, cap)) : items.length;
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages - 1);
  const rows = enabled ? items.slice(current * pageSize, current * pageSize + pageSize) : items;
  const showPager = enabled && pages > 1;
  const measuring = enabled && pass < 2;

  React.useLayoutEffect(() => {
    if (!measuring) return undefined;
    const body = bodyRef.current;
    if (!body) return undefined;
    if (pass === 0) body.style.visibility = 'hidden';
    body.dataset.pagingMeasure = 'true'; // the capture waits until no list is measuring
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => {
      body.style.visibility = '';
      delete body.dataset.pagingMeasure;
      const frame = body.closest('.mk-frame') as HTMLElement | null;
      const children = Array.from(body.children) as HTMLElement[];
      if (!frame || !children.length) { setPass(2); return; }
      const top = children[0].offsetTop;
      const perRow = Math.max(1, children.filter(child => child.offsetTop === top).length);
      const shownRows = Math.ceil(children.length / perRow);
      const unit = body.scrollHeight / shownRows;
      const scroller = scrollerOf(body, frame);
      const over = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (!(unit > 0) || over <= 1) { setPass(2); return; }
      let fitRows = shownRows - Math.ceil(over / unit);
      if (!showPager) fitRows -= Math.ceil(PAGER_GUESS / unit);
      setSize(Math.max(perRow, Math.min(items.length, fitRows * perRow)));
      setPass(pass + 1);
    }); });
    return () => { cancelAnimationFrame(raf); body.style.visibility = ''; delete body.dataset.pagingMeasure; };
  }, [measuring, pass, pageSize, showPager, items.length]);

  const pager = showPager ? (
    <div className="m-row-group m-pager" data-book-id={bookId ? `${bookId}.pages` : undefined}>
      <button type="button" className="m-row" data-book-id={bookId ? `${bookId}.page-back` : undefined}
        aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}>
        {renderMenuIcon('back')}<span>Back</span>
      </button>
      <span className="m-row m-page-count" aria-live="polite">{current + 1} / {pages}</span>
      <button type="button" className="m-row" data-book-id={bookId ? `${bookId}.page-next` : undefined}
        aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
        {renderMenuIcon('forward')}<span>Next</span>
      </button>
    </div>
  ) : null;

  return { rows, bodyRef, pager };
}

/** For hand-built lists (Projects): pages whole blocks (a row, or a folder with its rows). */
export function MenuPagedBlocks({ blocks, bookId, maxRows }: { blocks: React.ReactNode[]; bookId?: string; maxRows?: number }): React.ReactElement {
  const { rows, bodyRef, pager } = usePagedRows(blocks, true, bookId, maxRows);
  return <><div className="m-list-rows" ref={bodyRef}>{rows}</div>{pager}</>;
}
