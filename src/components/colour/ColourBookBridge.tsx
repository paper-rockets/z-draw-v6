import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import { hexToOklch, hexToRgb, rgbToHsv, hsvToRgb, oklchToHex, rgbToHex } from '../../core/colorMath';
import { canUseHighGlow, getGlowQuality, setGlowQuality } from '../../core/paperrockets/glowHalo';
import { getBotanicalLit, getBotanicalWind, setBotanicalLit, setBotanicalWind } from '../../core/botanicalStrokes';
import { ALL_PLANT_BRUSHES, applyBotanicalBrush, isBotanicalBrush } from '../../presets/botanicalBrushes';
import { INSECT_BRUSHES, INSECT_PALETTES, applyInsectBrush } from '../../presets/insectBrushes';
import { PALETTES } from './palettes';
import { colourMenuMemory, colourMenuRemembered } from './colourMenuMemory';
import { ALL_LOOKS, lookLabel, materialTileLabel, lookPreviewUrl, lookKindList, lookGroup } from './looks';
import plantMenuRows from '../../../layout-studio/menu-book/data/brushes3d-botanicalAndInsect-0.json';
import { FAVOURITES_MAX, readLastUsed, toggleFavourite, toggleShaderFavourite, type ColourMode } from './colourStore';
import { ColourPicker } from '../../shell/ColourPicker';
import { resolveColourBook, type ColourBookAction, type ColourBookDestination } from './ColourBook';
import { BookMenuItems, type BookMenuItem, type ResolvedBookMenu } from '../menuKit/BookMenuItems';
import type { BrushSettings } from '../../types';
import type { RocketMaterial } from './MaterialPatternRows';

/** Meadow brushes that have a Realistic / Toon look, with the look each has when none is picked (owner 2026-11-27). */
const MEADOW_LOOK_DEFAULT: Record<string, 'real' | 'toon'> = { meadow_field: 'real', toon_wildflower_field: 'toon', meadow_grass: 'real', toon_grass: 'toon', grass_ground: 'real', rain: 'toon' };

type Tab = 'colour' | 'precise' | 'shaders' | 'brushes' | 'pattern';
type Target = 'brush' | 'model';

export interface ColourBookBridgeProps {
  currentColor: string;
  brushSettings?: BrushSettings;
  tab: Tab;
  setTab: (tab: Tab) => void;
  mode: ColourMode;
  setMode: (mode: ColourMode) => void;
  applyColour: (hex: string, commit?: boolean) => void;
  setFinish: (finish: 'shadeless' | 'shaded') => void;
  rocketMaterial?: RocketMaterial;
  setRocketMaterial: (material: RocketMaterial) => void;
  pickLook: (preset: any) => void;
  selectedLookId: string;
  modelLookId: string;
  target: Target;
  setTarget: (target: Target) => void;
  onSampleFromScreen?: () => void;
  lastUsed: string[];
  setLastUsed: React.Dispatch<React.SetStateAction<string[]>>;
  favourites: string[];
  setFavourites: React.Dispatch<React.SetStateAction<string[]>>;
  shaderFavourites: string[];
  setShaderFavourites: React.Dispatch<React.SetStateAction<string[]>>;
  onApplyBrushSettings?: (settings: Partial<BrushSettings>) => void;
  onApplyToModel?: (material: THREE.Material) => void;
  theme?: 'light' | 'dark';
  onResolvedChange?: (resolved: ResolvedBookMenu, onBack?: () => void) => void;
  /** Lines picked with Select; the menu shows "Changes the n picked lines" while above 0. */
  pickedLines?: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const hexValue = (v: unknown, fallback: string) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback;

/** Connects book-defined controls to the real Colour Studio state and domain functions. */
export function ColourBookBridge(p: ColourBookBridgeProps) {
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [paletteOffset, setPaletteOffset] = useState(0);
  const remembered = colourMenuRemembered();
  const [collection, setCollection] = useState(() => (remembered && colourMenuMemory.collection) || 'matcap');
  // Concept C (owner 2026-11-20): each kind remembers its own group; Lit has the line shadows switch (shared via localStorage + event).
  const [groupByKind, setGroupByKind] = useState<Record<string, string>>(() => (remembered && colourMenuMemory.groupByKind) || { matcap: 'glass', lit: 'dichroic' });
  const [lineShadows, setLineShadowsValue] = useState(() => { try { return localStorage.getItem('zd.lineShadows') !== 'off'; } catch { return true; } });
  const [materialOffset, setMaterialOffset] = useState(0);
  // 3D tab sub-pages (owner 2026-11-20): the bottom row opens the picked plant's settings, which hold Wind and light.
  const [plantPage, setPlantPage] = useState<'' | 'wind-light'>('');
  const setWindLight = (on: boolean) => setPlantPage(on ? 'wind-light' : '');
  const pickedPlant = ALL_PLANT_BRUSHES.find((brush) => brush.id === p.brushSettings?.brushPresetId && !!p.brushSettings?.botanicalVariety);
  // Owner 2026-12-02: tabs Meadows, Bunches, Single, Extras. An old plant (still on a drawing) opens on Meadows.
  const tabOf = (id?: string) => plantMenuRows.find((row) => row.id === id)?.group;
  const [plantGroup, setPlantGroup] = useState<string>(() => tabOf(pickedPlant?.id) ?? 'meadows');
  const [windRevision, setWindRevision] = useState(0);
  const [glowQuality, setGlowQualityValue] = useState(getGlowQuality);
  // Step 5 (owner plan 2026-11-17): the Colour page opens small (wheel, recent colours, eyedropper); More shows the rest.
  // The menu unmounts when it closes, so it opens small again next time (unless it closed under 20 seconds ago).
  const [more, setMore] = useState(() => (remembered ? Boolean(colourMenuMemory.more) : false));
  // Keep where the owner is, and stamp the time when the menu closes (it unmounts), see colourMenuMemory.ts.
  useEffect(() => { colourMenuMemory.collection = collection; colourMenuMemory.groupByKind = groupByKind; colourMenuMemory.more = more; }, [collection, groupByKind, more]);
  useEffect(() => () => { colourMenuMemory.closedAt = Date.now(); }, []);
  const colourMore = more || p.tab !== 'colour';
  const hex = hexValue(p.currentColor, '#38bdf8');
  // The colour the owner started from: taken again every time the tab changes (see Precise preview chip).
  const [startHex, setStartHex] = useState(hex);
  const hexNow = useRef(hex);
  hexNow.current = hex;
  useEffect(() => { setStartHex(hexNow.current); }, [p.tab]);
  const preset = ALL_LOOKS.find((look) => look.id === (p.target === 'brush' ? p.selectedLookId : p.modelLookId));
  const model = p.mode;
  const oklch = hexToOklch(hex);
  const rgb = hexToRgb(hex);
  const hsb = rgbToHsv(rgb.r, rgb.g, rgb.b);
  // The Precise sliders paint their tracks from the chosen colour (see menu-kit.css).
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--zd-picked', hex);
    root.setProperty('--zd-picked-hue', String(Math.round(hsb.h)));
  }, [hex, hsb.h]);
  const colourIsFavourite = p.favourites.includes(hex);
  const palettePages = [...(p.favourites.length ? [{ id: 'favourites', name: 'Favourites', colors: p.favourites }] : []), ...PALETTES];
  const chosenPalette = palettePages[paletteIndex] ?? palettePages[0];
  const chosenPalettePages = Math.ceil(chosenPalette.colors.length / 12);
  const livingBrush = Boolean(p.brushSettings?.insectKind || p.brushSettings?.botanicalVariety || isBotanicalBrush(p.brushSettings?.brushPresetId));
  const paintModeAvailable = !livingBrush && Boolean(p.brushSettings && p.onApplyBrushSettings);
  const plainPaintAvailable = paintModeAvailable && !p.rocketMaterial;
  const plainShaded = plainPaintAvailable && p.brushSettings?.materialType === 'shaded';
  const rocketShaded = !livingBrush && p.rocketMaterial?.type === 'SHADED';
  const rocketGlow = !livingBrush && p.rocketMaterial?.type === 'GLOW';
  const glowQualityVisible = rocketGlow && canUseHighGlow();
  const colourRows = chosenPalette.colors.map((color, i) => ({ id: `${chosenPalette.id}-${i}`, words: `${chosenPalette.name} ${color}`, color, value: color }));
  const materialPresets = p.tab === 'shaders' ? (collection === 'favourites'
    ? ALL_LOOKS.filter((look) => p.shaderFavourites.includes(look.id))
    : lookKindList(collection).filter((look) => lookGroup(look) === (groupByKind[collection] ?? ''))) : [];
  // Owner 2026-11-20 (scribbled out the page count, Back / Next and star): every material in one grid that scrolls.
  const liveLooks = materialPresets
    // Owner 2026-11-27 ('lit has no names, no indicator what is selected'): Lit tiles show their name again, like Painted,
    // and the picked one gets the kit's picked look (the name on the accent colour).
    .map((look) => ({ id: look.id, words: materialTileLabel(look.name), title: look.name, picture: lookPreviewUrl(look), value: look.id, active: look.id === preset?.id }));
  const liveLookFavourites = p.tab === 'shaders' ? ALL_LOOKS.filter((look) => p.shaderFavourites.includes(look.id))
    .map((look) => ({ id: look.id, words: materialTileLabel(look.name), picture: lookPreviewUrl(look), value: look.id })) : [];
  // Owner 2026-11-20: big pictures of the real plants (scripts/brush-debug/render-plant-previews.mjs), one group at a time.
  const liveBrushes = [...plantMenuRows.map((row) => ({ ...row, picture: `${import.meta.env.BASE_URL}${row.picture}`, value: row.id, active: row.id === pickedPlant?.id })),
    ...INSECT_BRUSHES.map((brush) => ({ id: brush.id, words: brush.name, picture: `${import.meta.env.BASE_URL}brush-previews/${brush.id}.png`, value: brush.id }))];
  const liveSets = (p.brushSettings?.insectKind
    ? INSECT_PALETTES
    : Object.entries((awaitlessBotanicalPalettes())).map(([id, item]) => ({ id, name: item.name, colors: [...(item.flowers ?? []).map((flower: any) => flower?.base), ...(item.leaves ?? []).map((leaf: any) => leaf?.tip)].filter(Boolean) })))
    .map((item: any) => ({ id: item.id, words: item.name, value: item.id, colors: item.colors }));
  const selectedColourSet = p.brushSettings?.insectKind ? p.brushSettings.insectPalette : p.brushSettings?.botanicalPalette;
  const wind = getBotanicalWind();
  const preciseState = model === 'hsb' ? 'colour-precise-hsb' : 'colour-precise';
  const stateId = p.tab === 'precise' ? preciseState : p.tab === 'shaders' ? 'colour-material'
    : p.tab === 'brushes' ? (plantPage === 'wind-light' ? 'colour-3d-wind-light' : 'colour-3d-brushes')
      : p.tab === 'pattern' ? 'colour-pattern' : 'colour';
  const resolved = useMemo(() => resolveColourBook(stateId), [stateId]);
  const values: Record<string, unknown> = {
    ...resolved.values, colourTab: p.tab==='shaders'?'material':p.tab, colourMore,
    linesPicked: (p.pickedLines ?? 0) > 0, pickedLinesWords: (p.pickedLines ?? 0) === 1 ? 'the picked line' : `${p.pickedLines ?? 0} picked lines`, color: hex, hex: hex.toUpperCase(), model, sampleAvailable: Boolean(p.onSampleFromScreen),
    lightness: Math.round(oklch.L * 100), chroma: oklch.C, hue: model === 'hsb' ? Math.round(hsb.h) : Math.round((oklch.h * 180 / Math.PI + 360) % 360),
    saturation: Math.round(hsb.s * 100), brightness: Math.round(hsb.v * 100),
    finish: p.rocketMaterial?.type === 'SHADED' || (!p.rocketMaterial && p.brushSettings?.materialType === 'shaded') ? 'shaded' : 'shadeless',
    rocketBrush: Boolean(p.rocketMaterial && !livingBrush), rocketMaterial: p.rocketMaterial?.type ?? 'FLAT', livingBrush,
    paintModeAvailable, plainPaintAvailable, plainShaded, rocketShaded, rocketGlow, glowQualityVisible,
    shine: Math.round((1 - ((p.rocketMaterial as (RocketMaterial & { roughness?: number }) | undefined)?.roughness ?? p.brushSettings?.roughness ?? 0.35)) * 100),
    metal: Math.round((((p.rocketMaterial as (RocketMaterial & { metalness?: number }) | undefined)?.metalness ?? p.brushSettings?.metalness ?? 0.1)) * 100),
    glow: Math.round((p.rocketMaterial?.glow ?? 0.7) * 100), glowQuality, highGlowAvailable: canUseHighGlow(),
    paletteOffset, palettePage: Math.min(chosenPalettePages, Math.floor(paletteOffset / 12) + 1), palettePages: chosenPalettePages, paletteName: chosenPalette.name,
    readyColours: colourRows, colourIsFavourite, lastUsed: p.lastUsed.length ? p.lastUsed : readLastUsed(),
    collection, materialOffset, materialPage: Math.floor(materialOffset / 9) + 1, materialPages: Math.max(1, Math.ceil(materialPresets.length / 9)), materialPaged: materialPresets.length > 9,
    liveLooks, lookKind: collection, lookGroup: groupByKind[collection] ?? '', lineShadows, liveLookFavourites, shaderFavourites: liveLookFavourites, target: p.target, modelTargetAvailable: Boolean(p.onApplyToModel),
    brushKind: p.brushSettings?.insectKind ? 'insect' : p.brushSettings?.botanicalVariety ? 'botanical' : '',
    plantGroup, plantName: plantMenuRows.find((row) => row.id === pickedPlant?.id)?.words ?? 'Plant settings',
    liveBrushes, objectBrushes: liveBrushes, liveSets, colourSets: liveSets, selectedColourSet, colourSet: selectedColourSet,
    insectSpeed: p.brushSettings?.insectSpeed ?? 1, insectFlutter: p.brushSettings?.insectFlutter ?? 1,
    botanicalDensity: p.brushSettings?.botanicalDensity ?? 1, botanicalGrowth: p.brushSettings?.botanicalGrowth ?? 0.85,
    // Owner 2026-11-27: Realistic / Toon look, only for the meadow brushes; unset = the brush's own look.
    plantLookable: MEADOW_LOOK_DEFAULT[p.brushSettings?.botanicalVariety ?? ''] !== undefined,
    plantLook: p.brushSettings?.botanicalLook ?? MEADOW_LOOK_DEFAULT[p.brushSettings?.botanicalVariety ?? ''] ?? 'real',
    // Owner 2026-11-30: Toon Water only, Auto / Puddle / Lake.
    waterPickable: p.brushSettings?.botanicalVariety === 'toon_water',
    plantWater: p.brushSettings?.botanicalWater ?? 'auto',
    // Owner 2026-11-30: Bank only, Grass / Meadow.
    bankPickable: p.brushSettings?.botanicalVariety === 'bank_fill',
    plantBank: p.brushSettings?.botanicalBank ?? 'grass',
    windStrength: wind.strength, windAngle: wind.angle, sunlight: getBotanicalLit(), windRevision,
    pattern: p.rocketMaterial?.pattern ?? 0, density: p.rocketMaterial?.density ?? 0.5,
    rotation: p.rocketMaterial?.rotation ?? 45, contrast: p.rocketMaterial?.contrast ?? 1,
    patternActive: (p.rocketMaterial?.pattern ?? 0) > 0,
  };
  const items = resolved.items.map((item) => {
    if (item.id === 'ready-colours') { const { widget: _widget, ...rest } = item; return { ...rest, dataKey: 'readyColours', limit: 12, offsetKey: 'paletteOffset', columns: 6, display: 'swatches' }; }
    if (item.id === 'looks') return { ...item, dataKey: 'liveLooks', display: 'tiles', columns: 3, disabled: p.target === 'model' && !p.onApplyToModel };
    if (item.id === 'favourites' && stateId === 'colour-material') return { ...item, dataKey: 'liveLookFavourites', display: 'tiles', columns: 3 };
    if (item.id === 'object-brushes') return { ...item, dataKey: 'liveBrushes', display: 'tiles', columns: 2 };
    if (item.id === 'colour-set') return { ...item, dataKey: 'liveSets', display: 'tiles', columns: 2 };
    if (['rocket-material','rocket-shine','rocket-metal','glow','glow-quality'].includes(item.id)) return { ...item, disabled: !p.brushSettings || !p.onApplyBrushSettings };
    if (item.id === 'favourite-toggle' && stateId === 'colour-material') return { ...item, disabled: !preset || (p.target === 'model' && !p.onApplyToModel) };
    if (item.id === 'favourite-toggle' && stateId === 'colour') {
      const label = colourIsFavourite ? 'Remove this colour from favourites' : item.words;
      return { ...item, words: label, ariaLabel: label, disabled: !colourIsFavourite && p.favourites.length >= FAVOURITES_MAX };
    }
    if (item.id === 'previous' && stateId === 'colour-material') return { ...item, disabled: materialOffset <= 0 };
    if (item.id === 'next' && stateId === 'colour-material') return { ...item, disabled: materialOffset + 9 >= materialPresets.length };
    if (item.action === 'colour.sample.screen') return { ...item, disabled: !p.onSampleFromScreen };
    if (['colour.finish','colour.shine','colour.metal','colour.rocket_material','colour.glow','colour.pattern','colour.pattern.intensity','colour.pattern.angle','colour.pattern.contrast'].includes(item.action)) {
      return { ...item, disabled: !p.brushSettings || !p.onApplyBrushSettings };
    }
    if (item.action?.startsWith('colour.brush3d.') && !item.action.includes('wind_') && item.action !== 'colour.brush3d.sunlight.toggle') {
      return { ...item, disabled: !p.brushSettings || !p.onApplyBrushSettings };
    }
    return item;
  });
  const menu: ResolvedBookMenu = { ...resolved, values, items };

  const onAction = useCallback((action: ColourBookAction, value: unknown, item: BookMenuItem, extra?: unknown) => {
    const row = (extra as any)?.row;
    const raw = row?.value ?? value;
    const n = Number(value);
    const currentRocket = p.rocketMaterial ?? { type: 'FLAT', pattern: 0 } as RocketMaterial;
    const setRocket = (patch: Partial<RocketMaterial>) => p.setRocketMaterial({ ...currentRocket, ...patch });
    switch (action) {
      case 'colour.apply': p.applyColour(hexValue(raw, hex), true); break;
      case 'colour.sample.screen': if (p.onSampleFromScreen) p.onSampleFromScreen(); else throw new Error('ColourBookBridge: screen sampling is unavailable.'); break;
      case 'colour.palette.previous': if (paletteOffset > 0) setPaletteOffset(paletteOffset - 12); else {
        const previousIndex = (paletteIndex - 1 + palettePages.length) % palettePages.length;
        setPaletteIndex(previousIndex); setPaletteOffset(Math.max(0, Math.ceil(palettePages[previousIndex].colors.length / 12) - 1) * 12);
      } break;
      case 'colour.palette.next': if (paletteOffset + 12 < chosenPalette.colors.length) setPaletteOffset(paletteOffset + 12); else {
        setPaletteIndex((paletteIndex + 1) % palettePages.length); setPaletteOffset(0);
      } break;
      case 'colour.favourite.toggle': p.setFavourites((list) => toggleFavourite(list, hex)); setPaletteIndex(0); setPaletteOffset(0); break;
      case 'colour.finish': p.setFinish(value === 'shaded' ? 'shaded' : 'shadeless'); break;
      case 'colour.shine': {
        const roughness = 1 - clamp(n, 0, 100) / 100;
        if ((p.rocketMaterial as (RocketMaterial & { roughness?: number }) | undefined)?.roughness !== undefined) setRocket({ roughness } as Partial<RocketMaterial>);
        else if (p.onApplyBrushSettings) p.onApplyBrushSettings({ roughness });
        else throw new Error('ColourBookBridge: shine cannot be applied without brush settings.');
        break;
      }
      case 'colour.metal': {
        const metalness = clamp(n, 0, 100) / 100;
        if ((p.rocketMaterial as (RocketMaterial & { metalness?: number }) | undefined)?.metalness !== undefined) setRocket({ metalness } as Partial<RocketMaterial>);
        else if (p.onApplyBrushSettings) p.onApplyBrushSettings({ metalness });
        else throw new Error('ColourBookBridge: metal cannot be applied without brush settings.');
        break;
      }
      case 'colour.rocket_material': setRocket({ type: value as RocketMaterial['type'] }); break;
      case 'colour.glow': setRocket({ glow: clamp(n, 0, 100) / 100 }); break;
      case 'colour.glow.quality': setGlowQualityValue(value as 'low' | 'high'); setGlowQuality(value as 'low' | 'high'); break;
      case 'colour.model': p.setMode(value === 'hsb' ? 'hsb' : 'oklch'); break;
      case 'colour.oklch.lightness': p.applyColour(oklchToHex({ ...oklch, L: clamp(n, 0, 100) / 100 }), true); break;
      case 'colour.oklch.chroma': p.applyColour(oklchToHex({ ...oklch, C: clamp(n, 0, 0.37) }), true); break;
      case 'colour.oklch.hue': p.applyColour(oklchToHex({ ...oklch, h: clamp(n, 0, 359) * Math.PI / 180 }), true); break;
      case 'colour.hsb.hue': { const c = hsvToRgb(clamp(n, 0, 359), hsb.s, hsb.v); p.applyColour(rgbToHex(c.r, c.g, c.b), true); break; }
      case 'colour.hsb.saturation': { const c = hsvToRgb(hsb.h, clamp(n, 0, 100) / 100, hsb.v); p.applyColour(rgbToHex(c.r, c.g, c.b), true); break; }
      case 'colour.hsb.brightness': { const c = hsvToRgb(hsb.h, hsb.s, clamp(n, 0, 100) / 100); p.applyColour(rgbToHex(c.r, c.g, c.b), true); break; }
      case 'colour.hex': p.applyColour(hexValue(value, hex), true); break;
      case 'colour.revert': p.applyColour(startHex, true); break;
      case 'colour.copy.hex': try { void navigator.clipboard.writeText(hex.toUpperCase()).catch(() => undefined); } catch { /* clipboard blocked */ } break;
      case 'colour.looks.collection': setCollection(String(value)); setMaterialOffset(0); break;
      case 'colour.looks.group': setGroupByKind((g) => ({ ...g, [collection]: String(value) })); setMaterialOffset(0); break;
      case 'look.line_shadows.toggle': {
        const on = Boolean(value); setLineShadowsValue(on);
        try { localStorage.setItem('zd.lineShadows', on ? 'on' : 'off'); } catch { /* private window */ }
        window.dispatchEvent(new CustomEvent('zd:line-shadows', { detail: on })); break;
      }
      case 'colour.looks.previous': setMaterialOffset((v) => Math.max(0, v - 9)); break;
      case 'colour.looks.next': setMaterialOffset((v) => Math.min(Math.max(0, Math.floor((materialPresets.length - 1) / 9) * 9), v + 9)); break;
      case 'colour.look.apply': { const chosen = ALL_LOOKS.find((look) => look.id === String(raw)); if (chosen && (p.target === 'brush' || p.onApplyToModel)) p.pickLook(chosen); else if (chosen) throw new Error('ColourBookBridge: applying this look to the model is unavailable.'); break; }
      case 'colour.look.favourite.toggle': if (preset) p.setShaderFavourites((list) => toggleShaderFavourite(list, preset.id)); break;
      case 'colour.look.target': p.setTarget(value === 'model' ? 'model' : 'brush'); break;
      case 'colour.brush3d.apply': {
        const id = String(raw); const flower = ALL_PLANT_BRUSHES.find((brush) => brush.id === id); const insect = INSECT_BRUSHES.find((brush) => brush.id === id);
        if (flower && p.brushSettings) p.onApplyBrushSettings?.(applyBotanicalBrush(flower, p.brushSettings));
        else if (insect && p.brushSettings) p.onApplyBrushSettings?.(applyInsectBrush(insect, p.brushSettings));
        break;
      }
      case 'colour.brush3d.colour_set': p.onApplyBrushSettings?.(p.brushSettings?.insectKind ? { insectPalette: String(raw) as BrushSettings['insectPalette'] } : { botanicalPalette: String(raw) }); break;
      case 'colour.brush3d.flight_speed': p.onApplyBrushSettings?.({ insectSpeed: n }); break;
      case 'colour.brush3d.wing_speed': p.onApplyBrushSettings?.({ insectFlutter: n }); break;
      case 'colour.brush3d.fullness': p.onApplyBrushSettings?.({ botanicalDensity: n }); break;
      case 'colour.brush3d.group': setPlantGroup(String(raw)); break;
      case 'colour.brush3d.grow_speed': p.onApplyBrushSettings?.({ botanicalGrowth: n }); break;
      case 'colour.brush3d.look': p.onApplyBrushSettings?.({ botanicalLook: raw === 'toon' ? 'toon' : 'real' }); break;
      case 'colour.brush3d.water': p.onApplyBrushSettings?.({ botanicalWater: raw === 'puddle' || raw === 'pond' ? raw : undefined }); break;
      case 'colour.brush3d.bank': p.onApplyBrushSettings?.({ botanicalBank: raw === 'meadow' ? 'meadow' : undefined }); break;
      case 'colour.brush3d.wind_strength': setBotanicalWind({ ...getBotanicalWind(), strength: n }); setWindRevision((v) => v + 1); break;
      case 'colour.brush3d.wind_direction': setBotanicalWind({ ...getBotanicalWind(), angle: n }); setWindRevision((v) => v + 1); break;
      case 'colour.brush3d.sunlight.toggle': setBotanicalLit(Boolean(value)); setWindRevision((v) => v + 1); break;
      case 'colour.pattern': setRocket({ pattern: n, ...(n && !currentRocket.pattern ? { density: 0.5, rotation: 45, contrast: 1 } : {}) }); break;
      case 'colour.pattern.intensity': setRocket({ density: n }); break;
      case 'colour.pattern.angle': setRocket({ rotation: n }); break;
      case 'colour.pattern.contrast': setRocket({ contrast: n }); break;
      default: throw new Error(`ColourBookBridge: unhandled action ${action} at ${item.bookId}`);
    }
  }, [p, hex, startHex, oklch, hsb, materialPresets.length, preset, palettePages.length, paletteIndex, paletteOffset, chosenPalette.colors.length]);

  const onNavigate = useCallback((destination: ColourBookDestination) => {
    if (destination === 'colour-more') { setMore(true); setWindLight(false); p.setTab('colour'); return; }
    if (destination === 'wind-light') { setPlantPage('wind-light'); return; }
    if (destination === 'brushes') { setWindLight(false); p.setTab('brushes'); return; }
    setWindLight(false);
    p.setTab(destination === 'material' ? 'shaders' : destination);
  }, [p.setTab]);
  // Owner 2026-12-02 ('the menu for the fullness ... so hidden deep down'): the plant sliders sit on the 3D page now, so Back from Wind and light goes straight there.
  const onBack = useCallback(() => { setPlantPage(''); p.setTab('brushes'); }, [p.setTab]);
  const resolvedSignature = JSON.stringify({ id: menu.id, menuId: menu.menuId, title: menu.title, icon: menu.icon, back: menu.back, values: menu.values, items: menu.items.map((item) => [item.bookId, item.action, item.disabled]) });
  // Owner 2026-11-20: Material and 3D are as tall as the Colour tab. While the full Colour page shows, its height is kept in
  // --zd-colour-menu-h (menu-kit.css uses it for tabs with a scrolling grid).
  useEffect(() => {
    if (stateId !== 'colour' || !colourMore) return;
    const frame = document.querySelector<HTMLElement>('.mk-frame.mk-colour');
    if (!frame) return;
    // Kept up to date while the page grows into its full size (offsetHeight: not shrunk by the opening animation).
    const keep = () => { const h = frame.offsetHeight; if (h > 200) document.documentElement.style.setProperty('--zd-colour-menu-h', `${h}px`); };
    keep();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(keep) : null;
    ro?.observe(frame);
    return () => ro?.disconnect();
  }, [stateId, colourMore]);
  const lastResolved = useRef('');
  const lastResolvedCallback = useRef<ColourBookBridgeProps['onResolvedChange']>();
  useEffect(() => {
    if (p.onResolvedChange && (lastResolved.current !== resolvedSignature || lastResolvedCallback.current !== p.onResolvedChange)) {
      p.onResolvedChange(menu, menu.back ? onBack : undefined);
    }
    lastResolved.current = resolvedSignature;
    lastResolvedCallback.current = p.onResolvedChange;
  }, [menu, onBack, p.onResolvedChange, resolvedSignature]);
  const renderWidget = useCallback((widget: 'ColourPicker' | 'colour-preview', item: BookMenuItem) => {
    if (widget === 'ColourPicker') return <div key={item.bookId} className="m-colour-mixer" data-book-id={item.bookId} data-book-kind={item.kind} data-item={item.bookId} data-action={item.action} role="group" aria-label={item.ariaLabel||item.words}><ColourPicker color={hex} onPick={p.applyColour} /></div>;
    return <div key={item.bookId} className="m-colour-preview" data-book-id={item.bookId} data-book-kind={item.kind} data-item={item.bookId} role="img" aria-label={`Colour preview ${hex}`}><ColourPreviewCanvas hex={hex} /><span className="m-colour-start" style={{ background: startHex }} aria-label={`Starting colour ${startHex}`} /></div>;
  }, [hex, startHex, p.applyColour]);
  return <div className="m-content" data-theme={p.theme} data-colour-book-page={stateId}>
    <BookMenuItems items={items} resolved={menu} onAction={onAction} onNavigate={onNavigate} renderWidget={(item) => {
      if (item.widget !== 'ColourPicker' && item.widget !== 'colour-preview') throw new Error(`ColourBookBridge: unsupported widget ${item.widget} at ${item.bookId}`);
      return renderWidget(item.widget, item);
    }}/>
  </div>;
}

/** Solid fill of the new colour (a canvas so the layout checks see it as a menu widget). */
function ColourPreviewCanvas({ hex }: { hex: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) { ctx.fillStyle = hex; ctx.fillRect(0, 0, 1, 1); }
  }, [hex]);
  return <canvas ref={ref} className="m-colour-fill" width={1} height={1} data-menu-widget="colour-preview" aria-label="Colour preview" />;
}

// Loaded lazily from the existing botanical palette module through the same source used by BrushesTab.
function awaitlessBotanicalPalettes(): Record<string, any> {
  return botanicalPalettes;
}
import { BOTANICAL_PALETTES as botanicalPalettes } from '../../../botanical-brush/BotanicalPalettesAndMath.js';
