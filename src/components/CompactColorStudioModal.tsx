import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { renderMenuIcon } from './menuKit/MenuIcon';
import { normalizeHexColor } from '../core/materialCache';
import { BrushSettings } from '../types';
import { haptics } from '../utils/haptics';
import { useDismissibleSurface } from '../hooks/useDismissibleSurface';
import { OPEN_COLOUR_EVENT, takeColourSection } from '../shell/colourStudioNavigation';
import { useMenuPlace } from '../shell/menuPlace';
import { isBotanicalBrush } from '../presets/botanicalBrushes';
import { brushLookPicture } from '../presets/brushLookPicture';
import { ALL_LOOKS, applyLook, materialTileLabel } from './colour/looks';
import { glowShapeFor } from '../presets/curatedBrushes';
import { displayBrushSize, worldSizeFromDisplay } from '../shell/brushSize';
import { pushLastUsed, readFavourites, readLastUsed, readMode, readShaderFavourites, toggleFavourite, toggleShaderFavourite, writeMode, type ColourMode } from './colour/colourStore';
import { ColourBookBridge } from './colour/ColourBookBridge';
import { colourMenuRemembered } from './colour/colourMenuMemory';
import { resolveColourBook } from './colour/ColourBook';
import { MenuFrame } from './menuKit/MenuFrame';
import type { ResolvedBookMenu } from './menuKit/BookMenuItems';
import type { RocketMaterial } from './colour/MaterialPatternRows';

let colourMoved = { x: 0, y: 0 };

interface ColorStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** True while this panel intentionally leaves the canvas and its chrome usable. */
  onInteractionModeChange?: (allowsWorkspaceInteraction: boolean) => void;
  brushSettings?: BrushSettings;
  currentColor: string;
  onChangeColor: (hex: string) => void;
  onApplyBrushSettings?: (settings: Partial<BrushSettings>) => void;
  onApplyToModel?: (material: THREE.Material) => void;
  onSampleFromScreen?: () => void;
  theme?: 'light' | 'dark';
  activeLookName?: string;
  currentMatcapUrl?: string;
  materialType?: string;
  /** Lines picked with Select: the menu says it changes them (they follow every colour and material change). */
  pickedLines?: number;
}

type Tab = 'colour' | 'precise' | 'shaders' | 'brushes' | 'pattern';
const isLiving = (b?: BrushSettings) => !!b && (isBotanicalBrush(b.brushPresetId) || !!b.insectKind);
const isLook = (type?: string) => type === 'animated_fx' || type === 'matcap';
const renamedLook = (name: string) => name.replace(/Play-Dough|Play-Doh/g, 'Dough');

export const ColorStudioModal: React.FC<ColorStudioModalProps> = ({
  isOpen, onClose, onInteractionModeChange, currentColor, onChangeColor, onApplyBrushSettings, onApplyToModel,
  onSampleFromScreen, theme = 'dark', brushSettings, activeLookName: propLookName, materialType: propMaterialType, pickedLines = 0,
}) => {
  const materialType = propMaterialType ?? brushSettings?.materialType;
  const lookName = propLookName ?? brushSettings?.activeLookName;
  const hex = normalizeHexColor(currentColor, '#38bdf8').toLowerCase();
  // Flower and insect brushes draw their own colours: retain their actual preview in the shared frame header.
  // Owner 2026-11-30: a picked material shows its ball here too (Lit through brushLookPicture, Painted and Moving through previewUrl).
  const livingPic = brushSettings ? brushLookPicture(brushSettings)
    ?? ((brushSettings.materialType === 'matcap' || brushSettings.materialType === 'animated_fx') ? (brushSettings.previewUrl || brushSettings.matcapUrl) : undefined) : undefined;
  // Owner 2026-11-14: the Material and 3D tabs are hidden for now, so the menu always opens on Colour (a brush with a look used to open the hidden Material page).
  const pickTabFor = useCallback((): Tab => 'colour', []);
  const [tab, setTab] = useState<Tab>(pickTabFor);
  const [objects, setObjects] = useState(false);
  const [mode, setMode] = useState<ColourMode>(readMode);
  const [lastUsed, setLastUsed] = useState<string[]>(() => { const list = readLastUsed(); return list.length ? list : [hex]; });
  const [favourites, setFavourites] = useState<string[]>(readFavourites);
  const [shaderFavourites, setShaderFavourites] = useState<string[]>(readShaderFavourites);
  const [target, setTarget] = useState<'brush' | 'model'>('brush');
  const [modelLookId, setModelLookId] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [resolvedMenu, setResolvedMenu] = useState<ResolvedBookMenu>(() => resolveColourBook('colour'));
  const [resolvedBack, setResolvedBack] = useState<(() => void) | undefined>();
  useEffect(() => { onInteractionModeChange?.(false); }, [onInteractionModeChange]);

  // Keep the existing material fields and source behavior for all brush shapes.
  const rocketMaterial: RocketMaterial | undefined = brushSettings
    ? (brushSettings.rocketShape
      ? (brushSettings.rocketMaterial ?? { type: materialType === 'shadeless' ? 'FLAT' : 'SHADED', pattern: 0 })
      : { type: materialType === 'cutout' ? 'CUTOUT' : materialType === 'shaded' ? 'SHADED' : 'FLAT', pattern: 0 })
    : undefined;
  const finish: 'shadeless' | 'shaded' = rocketMaterial ? (rocketMaterial.type === 'SHADED' ? 'shaded' : 'shadeless') : materialType === 'shaded' ? 'shaded' : 'shadeless';
  // A Lit look is a shaded line with a Lit finish (owner 2026-11-27: 'no indicator what is selected' on Lit).
  const litLook = materialType === 'shaded' && !!brushSettings?.litFinish;
  const selectedLookId = (isLook(materialType) || litLook) && lookName ?ALL_LOOKS.find((look) => look.name === lookName || look.id === lookName || look.name === renamedLook(lookName))?.id ?? '' : '';

  const modalRef = useRef<HTMLElement | null>(null);
  const setModalRef = useCallback((node: HTMLElement | null) => {
    modalRef.current = node;
    if (node) node.id = 'mody-color-studio-modal';
  }, []);
  useMenuPlace(modalRef, isOpen, 'dock-color');
  useDismissibleSurface({ isOpen, onClose, surfaceRef: modalRef, ignoreSelector: '[data-pro-rail-button]', suppressCanvasClick: false });

  // Owner 2026-11-14: the colour picker can be moved by dragging its title bar. It stays where it was left until the app reloads.
  useEffect(() => {
    if (!isOpen || !modalRef.current) return;
    modalRef.current.style.translate = colourMoved.x || colourMoved.y ? `${colourMoved.x}px ${colourMoved.y}px` : '';
  }, [isOpen]);
  const startMove = (event: React.PointerEvent<HTMLElement>) => {
    const panel = modalRef.current;
    if (!panel || event.button > 0 || (event.target as HTMLElement).closest('button')) return;
    const head = event.currentTarget;
    head.setPointerCapture(event.pointerId);
    const startX = event.clientX - colourMoved.x;
    const startY = event.clientY - colourMoved.y;
    const zoom = panel.getBoundingClientRect().width / (panel.offsetWidth || 1) || 1;
    const move = (e: PointerEvent) => {
      const r = panel.getBoundingClientRect();
      const baseLeft = r.left - colourMoved.x * zoom;
      const baseTop = r.top - colourMoved.y * zoom;
      // Keep the title bar on screen so the menu can always be grabbed again.
      const x = Math.min(Math.max(e.clientX - startX, (8 - baseLeft) / zoom), (innerWidth - 8 - baseLeft - r.width) / zoom);
      const y = Math.min(Math.max(e.clientY - startY, (8 - baseTop) / zoom), (innerHeight - 56 - baseTop) / zoom);
      colourMoved = { x, y };
      panel.style.translate = `${x}px ${y}px`;
    };
    const end = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', end); head.removeEventListener('pointercancel', end); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  };

  // Keep the established full outside-tap behavior and its select-list exception.
  useEffect(() => {
    if (!isOpen) return;
    let downOutside = false;
    const outside = (event: PointerEvent) => !!modalRef.current && !modalRef.current.contains(event.target as Node)
      && !(event.target as HTMLElement | null)?.closest?.('[data-menu-select-list]');
    const down = (event: PointerEvent) => { downOutside = outside(event); };
    const up = (event: PointerEvent) => { if (downOutside && outside(event)) onClose(); downOutside = false; };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true); };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    const onWheel = () => { setObjects(false); setTab(pickTabFor()); };
    const onCloseEvent = () => onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('remix3d:color-studio-wheel', onWheel);
    window.addEventListener('remix3d:close-color-studio', onCloseEvent);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('remix3d:color-studio-wheel', onWheel);
      window.removeEventListener('remix3d:close-color-studio', onCloseEvent);
    };
  }, [isOpen, onClose, pickTabFor]);

  const takeSection = useCallback(() => {
    const section = takeColourSection();
    if (section) { setObjects(section === 'brushes'); setTab(section === 'brushes' ? 'brushes' : 'colour'); }
    return section;
  }, []);
  useEffect(() => {
    // Step 5 (owner plan 2026-11-17): the Colour menu opens small, so Precise, Pattern and 3D go back to the Colour page;
    // since 2026-11-20 only when it was closed more than 20 seconds ago (colourMenuMemory.ts), otherwise it reopens where it was.
    if (isOpen) {
      // Owner 2026-11-20 ('on the color type'): after 20 seconds it always opens on the Colour tab, Material included.
      if (!colourMenuRemembered()) { setObjects(false); setTab(pickTabFor()); }
      takeSection(); return;
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isOpen) return;
    window.addEventListener(OPEN_COLOUR_EVENT, takeSection);
    return () => window.removeEventListener(OPEN_COLOUR_EVENT, takeSection);
  }, [isOpen, takeSection]);

  const say = (text: string) => { setNotice(text); window.setTimeout(() => setNotice((current) => (current === text ? null : current)), 2500); };
  const applyColour = useCallback((value: string, commit = true) => {
    const type = finish;
    onChangeColor(value);
    onApplyBrushSettings?.({
      color: value, solidColor: value, litFinish: undefined, materialType: type, activeLookName: type === 'shaded' ? 'Lit' : 'Flat Paint',
      shaderEffect: undefined, customShader: undefined, matcapUrl: undefined, matcapTexture: undefined, previewUrl: undefined,
      ...(isLiving(brushSettings) ? { brushPresetId: undefined, botanicalVariety: undefined, insectKind: undefined } : {}),
      roughness: brushSettings?.roughness ?? 0.35, metalness: brushSettings?.metalness ?? 0.1,
    });
    if (commit) setLastUsed((list) => pushLastUsed(list, value));
  }, [brushSettings, finish, onApplyBrushSettings, onChangeColor]);
  const setFinish = (next: 'shadeless' | 'shaded') => {
    onApplyBrushSettings?.({ litFinish: undefined, materialType: next, activeLookName: next === 'shaded' ? 'Lit' : 'Flat Paint', shaderEffect: undefined, customShader: undefined,
      matcapUrl: undefined, matcapTexture: undefined, previewUrl: undefined, color: hex, solidColor: hex,
      roughness: brushSettings?.roughness ?? 0.35, metalness: brushSettings?.metalness ?? 0.1 });
  };
  const setRocketMaterial = (next: RocketMaterial) => {
    const shaded = next.type === 'SHADED';
    const cut = next.type === 'CUTOUT';
    const needsShape = !brushSettings?.rocketShape && (next.type === 'GLOW' || (next.pattern ?? 0) > 0);
    const shape = needsShape ? (next.type === 'GLOW' && brushSettings ? glowShapeFor(brushSettings) : 'RECT' as const) : undefined;
    // A new tip shape draws a different width for the same size, so keep the bar number (and the line width) as it was.
    const size = shape && brushSettings && brushSettings.size > 0
      ? worldSizeFromDisplay(displayBrushSize(brushSettings), { ...brushSettings, rocketShape: shape, profile: 'conformal', materialType: shaded ? 'shaded' : 'shadeless' })
      : undefined;
    onApplyBrushSettings?.({ ...(shape ? { rocketShape: shape, profile: 'conformal' as const, size: size as number } : {}),
      chosenMaterial: cut ? undefined : next.type as 'FLAT' | 'SHADED' | 'GLOW',
      rocketMaterial: next, litFinish: undefined, materialType: cut ? 'cutout' : shaded ? 'shaded' : 'shadeless',
      activeLookName: cut ? 'Cutout' : shaded ? 'Lit' : 'Flat Paint', shaderEffect: undefined, animatedEffect: undefined,
      customShader: undefined, matcapUrl: undefined, matcapTexture: undefined, previewUrl: undefined, lookTint: undefined,
      color: hex, solidColor: hex, roughness: brushSettings?.roughness ?? 0.35, metalness: brushSettings?.metalness ?? 0.1 });
  };
  const pickLook = (preset: any) => {
    try { haptics.trigger('medium'); } catch { /* no vibration */ }
    applyLook(preset, { target, onChangeColor, onApplyBrushSettings, onApplyToModel });
    if (target === 'model') setModelLookId(preset.id);
    say(`${materialTileLabel(preset.name)} is on ${target === 'brush' ? 'your next lines' : 'the model'}`);
  };
  const reportResolved = useCallback((next: ResolvedBookMenu, back?: () => void) => {
    setResolvedMenu(next);
    setResolvedBack(() => back);
  }, []);

  if (!isOpen) return null;
  return createPortal(
    <div className="paperrocket-modal-overlay paperrocket-color-studio-overlay--side zd-cs-unified-overlay" data-pinned="false" onClick={(event) => event.stopPropagation()}>
      <MenuFrame ref={setModalRef} bookId={resolvedMenu.id} menuId={resolvedMenu.menuId} bookValues={resolvedMenu.values}
        testId="panel-color" closeTestId="panel-close" title={resolvedMenu.title} icon={resolvedMenu.icon} surface={resolvedMenu.surface}
        role="dialog" aria-label={objects ? 'Object brushes' : resolvedMenu.title} onClose={onClose}
        back={Boolean(resolvedMenu.back)} onBack={resolvedMenu.back ? resolvedBack : undefined}
        className="mk-colour"
        header={<header className="m-head" data-colour-move onPointerDown={startMove} style={{ touchAction: 'none', cursor: 'move' }}>
          {resolvedMenu.back && <button type="button" data-back aria-label="Back" onClick={resolvedBack}>{renderMenuIcon('back')}</button>}
          {/* Owner 2026-11-20: no icon left of the menu name; the colour dot stays (it shows the colour). */}
          {livingPic
            ? <span className="m-colour-current" data-testid="colour-current" style={{ background: `url(${livingPic}) center/cover no-repeat` }} role="img" aria-label="Current brush draws its own colours" />
            : <span className="m-colour-current" data-testid="colour-current" style={{ backgroundColor: hex }} role="img" aria-label={`Current colour ${hex.toUpperCase()}`} />}
          <strong>{objects ? 'Object brushes' : resolvedMenu.title}</strong>
          <button type="button" data-close data-testid="panel-close" onClick={onClose} aria-label={objects ? 'Close object brushes' : 'Close colour'}>{renderMenuIcon('close')}</button>
        </header>}>
        <ColourBookBridge currentColor={hex} brushSettings={brushSettings} tab={tab} setTab={setTab}
          mode={mode} setMode={(next) => { setMode(next); writeMode(next); }} applyColour={applyColour} setFinish={setFinish}
          rocketMaterial={rocketMaterial} setRocketMaterial={setRocketMaterial} pickLook={pickLook}
          selectedLookId={selectedLookId} modelLookId={modelLookId} target={target} setTarget={setTarget}
          lastUsed={lastUsed} setLastUsed={setLastUsed} favourites={favourites} setFavourites={setFavourites}
          shaderFavourites={shaderFavourites} setShaderFavourites={setShaderFavourites} onApplyBrushSettings={onApplyBrushSettings}
          onApplyToModel={onApplyToModel} onSampleFromScreen={onSampleFromScreen} theme={theme === 'light' ? 'light' : 'dark'} onResolvedChange={reportResolved}
          pickedLines={pickedLines} />
        <span role="status" className="sr-only">{notice}</span>
      </MenuFrame>
    </div>, document.body,
  );
};
