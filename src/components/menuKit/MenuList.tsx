import React from 'react';
import { renderMenuIcon } from './MenuIcon';
import { usePagedRows } from './MenuPager';

/**
 * Owner 2026-11-20: wraps a scrolling grid. Watches the grid (its first child) and marks whether more is hidden below
 * or above, which shows a fade at that edge and a small down arrow (menu-kit.css .m-scroll-wrap).
 */
const ScrollBox: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) => {
  const wrap = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const box = wrap.current;
    const grid = box?.firstElementChild as HTMLElement | null;
    if (!on || !box || !grid) return;
    const update = () => {
      const below = grid.scrollTop + grid.clientHeight < grid.scrollHeight - 4;
      const above = grid.scrollTop > 4;
      box.dataset.moreBelow = String(below); grid.dataset.moreBelow = String(below);
      box.dataset.moreAbove = String(above); grid.dataset.moreAbove = String(above);
    };
    update();
    grid.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(grid);
    const mo = new MutationObserver(update);
    mo.observe(grid, { childList: true });
    return () => { grid.removeEventListener('scroll', update); ro?.disconnect(); mo.disconnect(); };
  }, [on]);
  if (!on) return <>{children}</>;
  return (
    <div className="m-scroll-wrap" ref={wrap}>
      {children}
      <span className="m-scroll-more" aria-hidden="true">{renderMenuIcon('down')}</span>
    </div>
  );
};

export interface MenuListRowAction<T = any> {
  id: string;
  label: React.ReactNode;
  action?: string;
  onClick: (item: T, index: number) => void;
  ariaLabel?: string;
}

export interface MenuListItem {
  id: string;
  words?: React.ReactNode;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  picture?: string;
  title?: string;
  color?: string;
  value?: string;
  disabled?: boolean;
  bookId?: string;
  action?: string;
  [key: string]: any;
}

export interface MenuListProps<T = MenuListItem> {
  bookId?: string;
  action?: string;
  label?: React.ReactNode;
  items: T[];
  emptyMessage?: React.ReactNode;
  display?: 'rows' | 'tiles' | 'swatches';
  columns?: number;
  interactive?: boolean;
  /** Kept so old callers compile; the kit ignores it (every tile shows its name). */
  iconOnly?: boolean;
  /** Show each row's `hint` under its words (opt-in, for Help lists). */
  hints?: boolean;
  /** Show the chosen item's name at the right end of the heading. */
  selectedName?: boolean;
  disabled?: boolean;
  /** Long list: show only the rows that fit, with page arrows under them (no scroll). */
  paged?: boolean;
  /** Paged list: at most this many rows on a page. */
  maxRows?: number;
  /** Owner 2026-11-20: a long grid scrolls in its own box (no scrollbar); a fade and an arrow show there is more. */
  scroll?: boolean;
  getKey?: (item: T, index: number) => string | number;
  onSelect?: (item: T, index: number) => void;
  rowActions?: MenuListRowAction<T>[];
  renderItem?: (item: T, index: number) => React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export function MenuList<T = MenuListItem>({
  bookId,
  action,
  label,
  items,
  emptyMessage = 'Nothing saved here yet.',
  display = 'rows',
  columns,
  interactive = true,
  hints = false,
  selectedName = false,
  disabled = false,
  paged = false,
  maxRows,
  scroll = false,
  getKey,
  onSelect,
  rowActions,
  renderItem,
  className,
  style,
}: MenuListProps<T>): React.ReactElement {
  const rootClass = ['m-group', hints ? 'm-hints' : '', className || ''].filter(Boolean).join(' ');
  const chosen = selectedName ? (items as unknown as MenuListItem[]).find(it => it.active === true) : undefined;
  const chosenName = chosen ? String(chosen.words ?? chosen.label ?? chosen.id ?? '') : '';
  const isGrid = display === 'tiles' || display === 'swatches';

  const gridStyle: React.CSSProperties | undefined =
    isGrid && columns ? ({ '--columns': columns } as React.CSSProperties) : undefined;
  const { rows: pageItems, bodyRef, pager } = usePagedRows(items, paged, bookId, maxRows);

  return (
    <section
      className={rootClass}
      style={style}
      data-book-id={bookId}
      data-book-kind="list"
      data-action={action}
    >
      {label && <h3 className="m-section">{label}{chosenName && <span className="m-selname">{chosenName}</span>}</h3>}
      {items.length === 0 ? (
        <p className="m-note">{emptyMessage}</p>
      ) : isGrid ? (
        <ScrollBox on={scroll}>
        <div className="m-list-grid" style={gridStyle} ref={bodyRef} data-columns={isGrid && columns ? columns : undefined} data-scroll={scroll ? 'true' : undefined}>
          {pageItems.map((item, index) => {
            if (renderItem) {
              return renderItem(item, index);
            }

            const rawItem = item as unknown as MenuListItem;
            const itemId = rawItem.id ?? String(index);
            const itemKey = getKey ? getKey(item, index) : itemId;
            const itemBookId = rawItem.bookId ?? (bookId ? `${bookId}.${itemId}` : itemId);
            const itemLabel = rawItem.words ?? rawItem.label ?? itemId;
            const itemAction = rawItem.action ?? action;

            if (display === 'swatches') {
              const swatchColor = rawItem.color ?? rawItem.value ?? itemId;
              const ariaLabel =
                typeof itemLabel === 'string' ? itemLabel : String(swatchColor);

              return (
                <button
                  key={itemKey}
                  type="button"
                  className="m-swatch-button"
                  data-book-id={itemBookId}
                  data-item={bookId}
                  data-list-value={itemId}
                  data-action={itemAction}
                  aria-label={ariaLabel}
                  aria-pressed={typeof rawItem.active === 'boolean' ? rawItem.active : undefined}
                  disabled={disabled || rawItem.disabled}
                  onClick={() => onSelect?.(item, index)}
                >
                  <i className="m-swatch" style={{ background: swatchColor }} />
                  {rawItem.label && <span>{rawItem.label}</span>}
                </button>
              );
            }

            const tileBtn = (
              <button
                key={itemKey}
                type="button"
                className="m-tile"
                title={rawItem.title}
                data-book-id={itemBookId}
                data-item={bookId}
                data-list-value={itemId}
                data-action={itemAction}
                aria-pressed={typeof rawItem.active === 'boolean' ? rawItem.active : undefined}
                aria-label={rawItem.wordsHidden ? String(itemLabel) : undefined}
                data-words-hidden={rawItem.wordsHidden ? 'true' : undefined}
                disabled={disabled || rawItem.disabled}
                onClick={() => onSelect?.(item, index)}
              >
                {rawItem.icon && renderMenuIcon(rawItem.icon)}
                {rawItem.picture && <img className="m-thumb" src={rawItem.picture} alt="" loading="lazy" decoding="async" />}
                {!rawItem.wordsHidden && <span>{itemLabel}</span>}
              </button>
            );

            if (rowActions && rowActions.length > 0) {
              return (
                <div key={itemKey} className="m-tile-wrap">
                  <div className="m-tile-bar">
                    {rowActions.map((ra) => {
                      const raAction = ra.action ?? action;
                      const raBookId = `${itemBookId}.${ra.id}`;
                      return (
                        <button
                          key={ra.id}
                          type="button"
                          className="m-tile-action"
                          data-book-id={raBookId}
                          data-action={raAction}
                          data-list-value={itemId}
                          aria-label={ra.ariaLabel || (typeof ra.label === 'string' ? `${ra.label} ${itemLabel}` : undefined)}
                          title={typeof ra.label === 'string' ? ra.label : undefined}
                          onClick={(e) => {
                            e.stopPropagation();
                            ra.onClick(item, index);
                          }}
                        >
                          <span aria-hidden="true">&times;</span>
                        </button>
                      );
                    })}
                  </div>
                  {tileBtn}
                </div>
              );
            }

            return tileBtn;
          })}
        </div>
        </ScrollBox>
      ) : (
        <div className="m-list-rows" ref={bodyRef}>{pageItems.map((item, index) => {
          if (renderItem) {
            return renderItem(item, index);
          }

          const rawItem = item as unknown as MenuListItem;
          const itemId = rawItem.id ?? String(index);
          const itemKey = getKey ? getKey(item, index) : itemId;
          const itemBookId = rawItem.bookId ?? (bookId ? `${bookId}.${itemId}` : itemId);
          const itemLabel = rawItem.words ?? rawItem.label ?? itemId;
          const itemAction = rawItem.action ?? action;

          const content = (
            <>
              {rawItem.picture && <img className="m-thumb" src={rawItem.picture} alt="" />}
              <span>
                {itemLabel}
                {rawItem.hint && <small>{rawItem.hint}</small>}
              </span>
            </>
          );

          if (!interactive) {
            return (
              <div key={itemKey} className="m-row" data-book-id={itemBookId}>
                {content}
              </div>
            );
          }

          if (rowActions && rowActions.length > 0) {
            return (
              <div key={itemKey} className="m-list-row">
                <button
                  type="button"
                  className="m-row"
                  data-book-id={itemBookId}
                  aria-pressed={typeof rawItem.active === 'boolean' ? rawItem.active : undefined}
                  data-item={bookId}
                  data-list-value={itemId}
                  data-action={itemAction}
                  disabled={disabled || rawItem.disabled}
                  onClick={() => onSelect?.(item, index)}
                >
                  {content}
                </button>
                {rowActions.map((ra) => {
                  const raAriaLabel =
                    ra.ariaLabel ||
                    (typeof ra.label === 'string' && typeof itemLabel === 'string'
                      ? `${ra.label} ${itemLabel}`
                      : undefined);

                  return (
                    <button
                      key={ra.id}
                      type="button"
                      className="m-row"
                      data-book-id={`${itemBookId}.${ra.id}`}
                      data-action={ra.action}
                      data-list-value={itemId}
                      aria-label={raAriaLabel}
                      disabled={disabled || rawItem.disabled}
                      onClick={() => ra.onClick(item, index)}
                    >
                      {ra.label}
                    </button>
                  );
                })}
              </div>
            );
          }

          return (
            <button
              key={itemKey}
              type="button"
              className="m-row"
              data-book-id={itemBookId}
              aria-pressed={typeof rawItem.active === 'boolean' ? rawItem.active : undefined}
              data-item={bookId}
              data-list-value={itemId}
              data-action={itemAction}
              disabled={disabled || rawItem.disabled}
              onClick={() => onSelect?.(item, index)}
            >
              {content}
            </button>
          );
        })}</div>
      )}
      {pager}
    </section>
  );
}
