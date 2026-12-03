import React from 'react';
import {MenuButton} from './MenuButton';
import {MenuField} from './MenuField';
import {MenuList} from './MenuList';
import {MenuNote} from './MenuNote';
import {MenuPills} from './MenuPills';
import {MenuRow} from './MenuRow';
import {MenuSection} from './MenuSection';
import {MenuSlider} from './MenuSlider';
import {MenuSwatches} from './MenuSwatches';
import {MenuSwitch} from './MenuSwitch';
import {MenuTiles} from './MenuTiles';
import {renderMenuIcon} from './MenuIcon';
import {arrangeItems, iconTileColumns, isDisabled, isPrimary, isShown, itemValue, joinIconRuns, listRows, MENU_CATALOGUE, shownItems, words} from './book';
import {getMenuOverride} from '../pro/appLayout';

type JsonRecord = Record<string, any>;

export interface BookMenuItem extends Record<string, any> {
  id: string;
  bookId: string;
  kind: string;
  words: string;
}

export interface ResolvedBookMenu extends Record<string, any> {
  menuId: string;
  values: Record<string, any>;
  items: BookMenuItem[];
}

export interface BookMenuItemsProps {
  items: BookMenuItem[];
  resolved: ResolvedBookMenu;
  onAction: (action: string, value: unknown, item: BookMenuItem, extra?: unknown) => void;
  onNavigate: (go: string, item: BookMenuItem) => void;
  renderWidget?: (item: BookMenuItem, resolved: ResolvedBookMenu) => React.ReactNode;
  onExpandedChange?: (id: string, expanded: boolean) => void;
}

const text = (value: unknown, values: Record<string, any>) =>
  words(typeof value === 'string' ? value : String(value ?? ''), values);

export function BookMenuItems({items, resolved, onAction, onNavigate, renderWidget, onExpandedChange}: BookMenuItemsProps): React.ReactElement {
  const values = resolved.values;
  const navigateOrAct = (go: string | undefined, action: string | undefined, value: unknown, item: BookMenuItem, extra?: unknown) => {
    if (go) onNavigate(go, item);
    else if (action) onAction(action, value, item, extra);
  };

  const renderItems = (source: BookMenuItem[], join = true): React.ReactNode[] => (join ? joinIconRuns(shownItems(source, values)) as BookMenuItem[] : shownItems(source, values) as BookMenuItem[])
    .map(item => {
      const selectedValues=item.selectedValuesKey?values[item.selectedValuesKey]:undefined;
      const value = Array.isArray(selectedValues)?(selectedValues.length?selectedValues:[item.value]):itemValue(item, values);
      const label = text(item.words, values);
      const hint = item.hint ? text(item.hint, values) : undefined;
      // React 19: key may not travel inside a spread object, so each element below sets key={item.bookId} itself.
      const common = {bookId: item.bookId, action: item.action,disabled:isDisabled(item,values)};

      switch (item.kind) {
        case 'row-group':
          return (
            <div key={item.bookId || item.id} className="m-row-group">
              {renderItems(item.items || [], false)}
            </div>
          );
        case 'row':
        case 'button': {
          const props = {
            ...common,
            testId:item.testId,
            label,
            hint,
            icon: item.icon,
            go: item.go,
            primary: isPrimary(item, values),
            short: item.short ? text(item.short, values) : undefined,
            'aria-label': item.ariaLabel ? text(item.ariaLabel, values) : undefined,
            onClick: () => navigateOrAct(item.go, item.action, value, item),
            onHold: item.hold ? (down: boolean) => onAction(item.action, down, item) : undefined,
          };
          return item.kind === 'row' ? <MenuRow key={item.bookId} {...props} arrow={Boolean(item.arrow)} /> : <MenuButton key={item.bookId} {...props} />;
        }
        case 'switch':
          return <MenuSwitch key={item.bookId} {...common} className={item.wordsHidden ? 'm-switch-iconsonly' : undefined} label={label} icon={item.icon} hint={hint} checked={Boolean(value)} onChange={next => onAction(item.action, next, item)} />;
        case 'slider':
          return <MenuSlider key={item.bookId} {...common} label={label} icon={item.icon} hint={hint} value={Number(value ?? item.min ?? 0)} min={item.min} max={item.max} step={item.step} unit={item.unit} allowExpressions={Boolean(item.expressions)} valueAsText={item.display==='text'} onChange={next => onAction(item.action, next, item)} />;
        case 'pills':
        case 'tiles':
        case 'radio': {
          const choices = (item.choices || []).filter((choice: JsonRecord) => isShown(choice, values)).map((choice: JsonRecord) => ({
            value: choice.value,
            testId:choice.testId,
            short: choice.short ? text(choice.short, values) : undefined,
            label: text(choice.words, values),
            icon: choice.icon,
            ariaLabel: choice.ariaLabel ? text(choice.ariaLabel, values) : undefined,
            disabled: isDisabled(choice, values),
            action: choice.action || item.action,
            bookId: item.bookId,
            go: choice.go,
            wordsHidden: Boolean(choice.wordsHidden),
            toggle: choice.toggle ? {
              label: text(choice.toggle.words, values),
              value: Boolean(values[choice.toggle.valueKey]),
              action: choice.toggle.action,
              off: { icon: choice.toggle.off?.icon, label: text(choice.toggle.off?.words, values) },
              on: { icon: choice.toggle.on?.icon, label: text(choice.toggle.on?.words, values) },
            } : undefined,
          }));
          const choiceLabel = item.labelHidden?undefined:<>{label}{hint && <small>{hint}</small>}</>;
          const onChange = (next: unknown) => {
            const choice = (item.choices || []).find((candidate: JsonRecord) => candidate.value === next);
            if (choice) navigateOrAct(choice.go, choice.action || item.action, choice.value, item, {choice});
          };
          if (item.kind === 'radio' || item.style === 'radio') {
            return (
              <div key={item.bookId} className="m-choice-block" data-book-id={item.bookId} data-book-kind="radio">
                {choiceLabel && <span className="m-section">{choiceLabel}</span>}
                <div
                  className="m-radios"
                  role="radiogroup"
                  aria-label={item.ariaLabel ? text(item.ariaLabel, values) : undefined}
                  style={item.columns ? ({ '--columns': item.columns } as React.CSSProperties) : undefined}
                >
                  {choices.map((c) => (
                    <button
                      key={String(c.value)}
                      type="button"
                      role="radio"
                      className="m-radio"
                      data-choice-value={JSON.stringify(c.value)}
                      data-item={c.bookId}
                      data-action={c.action}
                      aria-label={c.ariaLabel || (typeof c.label === 'string' ? c.label : undefined)}
                      aria-checked={value === c.value}
                      disabled={c.disabled}
                      onClick={() => onChange(c.value)}
                    >
                      <i className="m-radio-dot" />
                      <span>{c.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }
          return <React.Fragment key={item.bookId}>{item.kind === 'pills'
            ? <MenuPills {...common} label={choiceLabel} aria-label={item.ariaLabel?text(item.ariaLabel,values):undefined} value={value} choices={choices} onChange={onChange} />
            : <MenuTiles {...common} className={(item as {tileWords?:boolean}).tileWords===false?'m-tiles-iconsonly':undefined} label={choiceLabel} aria-label={item.ariaLabel?text(item.ariaLabel,values):undefined} value={value} columns={iconTileColumns(item, values)} choices={choices} onChange={onChange} onToggle={(c, next) => { if (c.toggle?.action) onAction(c.toggle.action, next, item); }} />}</React.Fragment>;
        }
        case 'swatches': {
          const swatches = (item.choices || []).filter((choice: JsonRecord) => isShown(choice, values)).map((choice: JsonRecord) => ({
            value: choice.value,
            color: choice.color,
            label: choice.words ? text(choice.words, values) : undefined,
            ariaLabel: choice.ariaLabel ? text(choice.ariaLabel, values) : undefined,
            disabled: isDisabled(choice, values),
            action: choice.action || item.action,
            bookId: item.bookId,
          }));
          const onChange = (next: string) => {
            const choice = (item.choices || []).find((candidate: JsonRecord) => candidate.value === next);
            if (choice) onAction(choice.action || item.action, choice.value, item, {choice});
          };
          return <MenuSwatches key={item.bookId} {...common} label={label} value={value} columns={item.columns} swatches={swatches} onChange={onChange} />;
        }
        case 'section':
          return <MenuSection key={item.bookId} {...common} label={label} collapsible={Boolean(item.collapsible)}
            open={(resolved.expanded||[]).includes(item.id)} onExpandedChange={next=>onExpandedChange?.(item.id,next)}>{renderItems(item.items || [])}</MenuSection>;
        case 'panes': {
          // Owner 2026-11-22 ('each side menu click changes the height of the menu'): every pane is drawn in the same
          // spot, so the tallest sets the height; only the chosen one shows, the others are hidden and cannot be reached.
          const panes = shownItems(item.items || [], values) as BookMenuItem[];
          return (
            <div key={item.bookId} className="m-panes" data-book-id={item.bookId} data-book-kind="panes">
              {panes.map(pane => {
                const on = pane.id === value;
                return (
                  <div key={pane.bookId} className="m-pane" data-pane={pane.id} data-on={on ? 'true' : 'false'} inert={!on} aria-hidden={!on}>
                    {renderItems([pane])}
                  </div>
                );
              })}
            </div>
          );
        }
        case 'note': {
          const note = item.valueKey ? text(value, values) : label;
          return <MenuNote key={item.bookId} {...common}>{note}{hint && <small>{hint}</small>}</MenuNote>;
        }
        case 'field': {
          if (item.widget) {
            if (!renderWidget) throw new Error(`BookMenuItems: widget "${item.widget}" at ${item.bookId} requires a renderWidget implementation.`);
            return <React.Fragment key={item.bookId}>{renderWidget(item, resolved)}</React.Fragment>;
          }
          const inputValue = value == null ? '' : typeof value === 'number' ? (Number.isFinite(value) ? Math.round(value * 100) / 100 : value) : typeof value === 'string' ? value : JSON.stringify(value);
          return <MenuField key={item.bookId} {...common} label={item.labelHidden?undefined:label} aria-label={item.ariaLabel?text(item.ariaLabel,values):(item.labelHidden?label:undefined)} hint={hint} commit={item.commit} value={inputValue} type={item.input || 'text'} min={item.min} max={item.max} step={item.step}
            options={item.input==='select'?listRows(item,values,MENU_CATALOGUE).map((row:JsonRecord)=>({value:String(row.value??row.id),label:text(row.words,values),disabled:Boolean(row.disabled)})):undefined}
            placeholder={item.placeholder ? text(item.placeholder, values) : undefined}
            onChange={next => onAction(item.action, item.input === 'number' ? Number(next) : next, item)} />;
        }
        case 'list': {
          if(item.widget&&renderWidget)return <React.Fragment key={item.bookId}>{renderWidget(item,resolved)}</React.Fragment>;
          const rows = listRows(item, values, MENU_CATALOGUE).map((row: JsonRecord) => ({
            ...row,
            words: row.words == null ? '' : text(row.words, values),
            hint: row.hint == null ? undefined : text(row.hint, values),
            picture: row.picture,
            color: row.color,
            value: row.value,
          }));
          const rowActions = (item.rowActions || []).map((rowAction: JsonRecord) => ({
            id: rowAction.id,
            label: text(rowAction.words, values),
            action: rowAction.action,
            ariaLabel: rowAction.ariaLabel ? text(rowAction.ariaLabel, values) : undefined,
            onClick: (row: JsonRecord, index: number) => onAction(rowAction.action, row.id, item, {row, index, rowAction}),
          }));
          const display = item.display === 'swatches' || item.widget === 'swatches' ? 'swatches' : item.display === 'tiles' ? 'tiles' : 'rows';
          return <React.Fragment key={item.bookId}><MenuList {...common} label={item.labelHidden ? undefined : label} items={rows} emptyMessage={text(item.emptyWords || 'Nothing saved here yet.', values)}
            display={display} columns={item.columns} interactive={item.interactive !== false} hints={Boolean(item.hints)} selectedName={Boolean(item.selectedName)} paged={Boolean(item.paged)} maxRows={typeof item.maxRows === 'number' ? item.maxRows : undefined} scroll={Boolean(item.scroll)} rowActions={rowActions}
            onSelect={(row: JsonRecord, index: number) => onAction(item.action, row.id, item, {row, index})} /></React.Fragment>;
        }
        default:
          throw new Error(`BookMenuItems: unsupported book block kind "${item.kind}" at ${item.bookId}.`);
      }
    });

  const override = resolved.menuId ? getMenuOverride(resolved.menuId) : undefined;
  const arranged = arrangeItems(items, override) as BookMenuItem[];
  return <>{renderItems(arranged)}</>;
}
