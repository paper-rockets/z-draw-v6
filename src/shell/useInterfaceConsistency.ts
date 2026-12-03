import { useLayoutEffect } from 'react';
import { iconChoices } from '../icons/iconChoices';

const ICONS = '.zd-header-left > button svg, .zd-qgroup svg, .zd-qpaint > button svg, .zd-qpaint .zd-qvs-face svg, .zd-qcluster .zd-qhistory svg, .zd-qcluster .zd-qpen svg, .zd-qmode svg, .zd-reset-view svg, [data-testid="dock-color"] .zd-swatch, [data-testid="tool-draw"] svg';

/** Normalize displayed size without changing the layout rectangles or toolbar offsets. */
export function useInterfaceConsistency(): void {
  useLayoutEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const root = getComputedStyle(document.documentElement);
      const iconSize = parseFloat(root.getPropertyValue('--zd-ui-icon-size')) || 24;
      const modeIconSize = parseFloat(root.getPropertyValue('--zd-ui-mode-icon-size')) || iconSize;
      const fontSize = parseFloat(root.getPropertyValue('--zd-ui-font-size')) || 15;
      document.querySelectorAll<SVGElement>('.zd-status svg').forEach(el => {
        el.style.removeProperty('--zd-display-scale');
        el.removeAttribute('data-zd-toolbar-icon');
      });
      const scaleElement = (el: HTMLElement | SVGElement, target: number, text: boolean) => {
        const cs = getComputedStyle(el);
        let zoom = 1;
        for (let parent: Element | null = el; parent; parent = parent.parentElement) zoom *= parseFloat(getComputedStyle(parent).zoom) || 1;
        let paintedFraction = 1;
        if (!text && el instanceof SVGSVGElement && el.viewBox.baseVal.width) {
          const bounds = el.getBBox();
          const stroke = cs.stroke === 'none' ? 0 : parseFloat(cs.strokeWidth) || 0;
          paintedFraction = Math.max(bounds.width + stroke, bounds.height + stroke) / el.viewBox.baseVal.width || 1;
        }
        const base = text ? parseFloat(cs.fontSize) * zoom : parseFloat(cs.width) * zoom * paintedFraction;
        if (!base || !Number.isFinite(base)) return;
        const value = String(target / base);
        if (el.style.getPropertyValue('--zd-display-scale') !== value) el.style.setProperty('--zd-display-scale', value);
        // Owner 2026-10-26 ("Autosave on" clipped): the scale grows the words from their middle without moving
        // anything, so keep that extra width as margin on both sides or they run over the icon and the box edge.
        if (text) {
          const margin = `${Math.max(0, (target / base - 1) * (el as HTMLElement).offsetWidth / 2)}px`;
          if (el.style.marginInline !== margin) el.style.marginInline = margin;
        }
        if (!text) {
          const choice = iconChoices[el.getAttribute('data-app-icon') || ''];
          el.style.setProperty('--zd-icon-x', `${(choice?.x || 0) / zoom}px`);
          el.style.setProperty('--zd-icon-y', `${(choice?.y || 0) / zoom}px`);
        }
        el.setAttribute(text ? 'data-zd-fixed-text' : 'data-zd-toolbar-icon', '');
      };
      document.querySelectorAll<HTMLElement | SVGElement>(ICONS).forEach(el => {
        if (el.closest('.zd-brush-mini')) return;
        const isDrawMode = Boolean(el.closest('.zd-qmode'));
        const choice = iconChoices[el.getAttribute('data-app-icon') || ''];
        scaleElement(el, choice?.size ?? (isDrawMode ? modeIconSize : iconSize), false);
      });
      document.querySelectorAll<HTMLElement>('.zd-header-copy').forEach(el => scaleElement(el, fontSize, true));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    const changes = new MutationObserver(schedule);
    changes.observe(document.body, { childList: true, subtree: true });
    const rootChanges = new MutationObserver(schedule);
    rootChanges.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    window.addEventListener('resize', schedule);
    document.fonts.ready.then(schedule);
    update();
    return () => { changes.disconnect(); rootChanges.disconnect(); window.removeEventListener('resize', schedule); cancelAnimationFrame(raf); };
  }, []);
}
