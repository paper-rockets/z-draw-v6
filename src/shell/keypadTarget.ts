import { NumpadTarget } from '../types';
import { SheetId, getOpenSheet, openSheetId } from '../components/studio/panelStore';

/**
 * Exact-value keypad target: the last number box the user tapped.
 *
 * Two kinds of box are remembered:
 * - plain sliders / number fields, found by listening to taps on the page;
 * - older tools that open the keypad themselves (they pass a ready target).
 *
 * When the keypad is opened from More tools, the panel that held the box is
 * reopened so the box is visible again. If the box cannot be found, the keypad
 * falls back to brush size and says so in its title.
 */

type Remembered =
  | { kind: 'field'; element: HTMLInputElement; label: string; sheetId: SheetId; key: string }
  | { kind: 'keypad'; target: NumpadTarget; anchor: Element | null };

const FIELD_SELECTOR = 'input[type="range"], input[type="number"]';

let last: Remembered | null = null;
let lastPointerTarget: Element | null = null;

const cleanLabel = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 40);

/** Caption text next to a slider, e.g. "Opacity 42%" → "Opacity". */
const captionLabel = (text: string): string =>
  cleanLabel(text.replace(/[\s:]*[-+]?\d[\d.,]*\s*(%|°|px|pt|mm|cm|m|x)?\s*$/i, ''));

function labelFor(el: HTMLInputElement): string {
  const explicit = el.dataset.keypadLabel || el.getAttribute('aria-label');
  if (explicit) return cleanLabel(explicit);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    if (text.trim()) return cleanLabel(text);
  }
  const own = el.labels?.[0]?.textContent;
  if (own?.trim()) return captionLabel(own);
  if (el.title) return cleanLabel(el.title);
  let node = el.parentElement;
  for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
    const line = (node.innerText || '')
      .split('\n')
      .map((part) => part.trim())
      .find((part) => /[a-z]/i.test(part) && part.length <= 40);
    if (line) {
      const label = captionLabel(line);
      if (label) return label;
    }
  }
  return 'Value';
}

function sheetOf(el: Element): SheetId {
  const id = el.closest('[data-sheet-id]')?.getAttribute('data-sheet-id');
  return (id as SheetId) || null;
}

/** Stable name for a box inside its panel, so it can be found after the panel reopens. */
function keyOf(el: HTMLInputElement, label: string): string {
  const scope = el.closest('[data-sheet-id]') ?? document;
  const twins = Array.from(scope.querySelectorAll<HTMLInputElement>(FIELD_SELECTOR)).filter(
    (other) => other.type === el.type && labelFor(other) === label,
  );
  return `${el.type}|${label}|${Math.max(0, twins.indexOf(el))}`;
}

function findInSheet(sheetId: SheetId, key: string): HTMLInputElement | null {
  if (!sheetId) return null;
  const sheet = document.querySelector(`[data-sheet-id="${sheetId}"]`);
  if (!sheet) return null;
  for (const input of Array.from(sheet.querySelectorAll<HTMLInputElement>(FIELD_SELECTOR))) {
    if (keyOf(input, labelFor(input)) === key) return input;
  }
  return null;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Starts listening for taps on number boxes. Call once; returns a cleanup. */
export function installKeypadTracking(): () => void {
  const onPointerDown = (event: Event) => {
    lastPointerTarget = event.target as Element | null;
    remember(event);
  };
  const remember = (event: Event) => {
    const el = (event.target as Element | null)?.closest?.(FIELD_SELECTOR) as HTMLInputElement | null;
    if (!el || el.disabled || el.closest('[data-keypad-ignore]')) return;
    const label = labelFor(el);
    last = { kind: 'field', element: el, label, sheetId: sheetOf(el), key: keyOf(el, label) };
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('focusin', remember, true);
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('focusin', remember, true);
  };
}

/** Older tools open the keypad for one of their own values; remember that too. */
export function rememberKeypadTarget(target: NumpadTarget): NumpadTarget {
  const entry: Extract<Remembered, { kind: 'keypad' }> = { kind: 'keypad', target, anchor: lastPointerTarget };
  const tracked: NumpadTarget = {
    ...target,
    onConfirm: (value) => {
      target.onConfirm(value);
      entry.target = { ...entry.target, value };
    },
  };
  entry.target = tracked;
  last = entry;
  return tracked;
}

const readNumber = (raw: string, fallback: number) => {
  const value = parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
};

/** Sets a box's value the way a person would, so its own change handler runs. */
function writeField(el: HTMLInputElement, value: number): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, String(value));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function targetForField(el: HTMLInputElement, label: string, sheetId: SheetId, key: string): NumpadTarget {
  const min = readNumber(el.min, el.type === 'range' ? 0 : Number.NEGATIVE_INFINITY);
  const max = readNumber(el.max, el.type === 'range' ? 100 : Number.POSITIVE_INFINITY);
  const step = el.step === 'any' ? 0.01 : readNumber(el.step, 1);
  // 0–1 sliders (opacity, strength) read better as 0–100 %.
  const scale = min === 0 && max === 1 ? 100 : 1;
  const panel = el.closest('.zd-panel, [role="dialog"]') ?? el;
  const rect = panel.getBoundingClientRect();
  return {
    id: `field:${key}`,
    title: label,
    value: Number((readNumber(el.value, min) * scale).toFixed(4)),
    min: min * scale,
    max: max * scale,
    step: step * scale,
    unit: scale === 100 ? '%' : '',
    anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
    onConfirm: (value) => {
      const live = el.isConnected ? el : findInSheet(sheetId, key);
      if (live) writeField(live, value / scale);
    },
  };
}

/**
 * The keypad target for More tools → Exact-value keypad. Reopens the panel the
 * last box lived in when needed; otherwise uses `fallback` (brush size).
 */
export async function resolveKeypadTarget(fallback: () => NumpadTarget): Promise<NumpadTarget> {
  const entry = last;
  if (entry?.kind === 'keypad') {
    if (entry.anchor?.isConnected) return entry.target;
    return fallback();
  }
  if (entry?.kind === 'field') {
    if (entry.element.isConnected) {
      return targetForField(entry.element, entry.label, entry.sheetId, entry.key);
    }
    if (entry.sheetId) {
      if (getOpenSheet() !== entry.sheetId) openSheetId(entry.sheetId as Exclude<SheetId, null>);
      for (let frame = 0; frame < 12; frame += 1) {
        await nextFrame();
        const found = findInSheet(entry.sheetId, entry.key);
        if (found) {
          last = { ...entry, element: found };
          return targetForField(found, entry.label, entry.sheetId, entry.key);
        }
      }
    }
  }
  return fallback();
}
