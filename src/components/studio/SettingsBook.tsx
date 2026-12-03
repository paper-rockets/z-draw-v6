import React from 'react';
import {haptics} from '../../utils/haptics';
import {ColourPicker} from '../../shell/ColourPicker';
import {isDarkColour, isReadableMenuColour, menuLookIsDark, readCustomBg, readMenuColours, readThemePicked, writeCustomBg, writeMenuColours, CUSTOM_BG_EVENT, type MenuColours} from '../../shell/customTheme';
import {readAppSize, writeAppSize, readBarSize, writeBarSize, type AppSize} from '../../shell/appSize';
import {SLOT_NAMES, LAYOUT_SLOT_EVENT, activeSlot, chooseSlot, saveIntoActiveSlot, resetBars} from '../../shell/savedLayouts';
import {readPenPrediction, writePenPrediction} from '../penTail';
import {readBarWords, writeBarWords} from '../../shell/barWords';
import {isPersistenceSupported, type RecoveryCopyInfo} from '../../utils/storagePermission';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';
import {APP_LAYOUT, editorColourVars} from '../pro/appLayout';
import {MenuPanel} from '../menuKit/MenuPanel';
import {useOpenSheet} from './panelStore';
import {setDialSkin,setDotChoice,useDialSkin,useDotChoice,type DialSkin,type DotChoice} from '../DotGizmo/dotGizmoStore';
import type {PostProcessSettings} from '../../types';
import {MenuNote} from '../menuKit/MenuNote';
import type {StudioSettingsSheetProps} from './StudioSettingsSheet';

type SettingsProps = Pick<StudioSettingsSheetProps,
  'postSettings'|'setPostSettings'|'onRecalculateNormals'|'pathTracingProgress'|
  'theme'|'uiTheme'|'onSetTheme'|'isStylusDetected'|'fingerDraw'|'onToggleFingerDraw'|
  'disableContextMenu'|'onToggleDisableContextMenu'|'soundEnabled'|'onToggleSound'|
  'isStoragePersistent'|'onRequestStoragePermission'|'storageEstimate'|'autoSaveMeta'|
  'onRestoreAutoSave'|'recoveryCopies'|'onRecoverCopy'|'showStats'|'onToggleStats'|
  'keepModelsOnGround'|'onSetKeepModelsOnGround'|'skyCoversTheme'|'onOpenProjects'>;

type SettingsPage = 'look'|'picture'|'drawing'|'saving'|'menu-colours'|'edit-menu-colour';
type MenuColourTarget = keyof MenuColours;
type MenuColourPreset = {id: string; words: string; label: string; swatchColors: [string,string]};
const MENU_COLOUR_PRESETS: MenuColourPreset[] = MENU_BOOK.getState('settings-menu-colours')!.items.find(item => item.id === 'presets')?.sample ?? [];
type ProtectionState = 'available'|'granted'|'denied'|'unsupported';

export const SettingsBook: React.FC<SettingsProps> = props => {
  const {
    theme, uiTheme = theme, onSetTheme, isStylusDetected = false, fingerDraw, onToggleFingerDraw,
    disableContextMenu = false, onToggleDisableContextMenu, soundEnabled, onToggleSound,
    isStoragePersistent = false, onRequestStoragePermission, storageEstimate, autoSaveMeta,
    onRestoreAutoSave, recoveryCopies = [], onRecoverCopy, showStats = false, onToggleStats,
    keepModelsOnGround = true, onSetKeepModelsOnGround, skyCoversTheme = false, onOpenProjects,
    postSettings, setPostSettings, onRecalculateNormals, pathTracingProgress,
  } = props;
  const [page, setPage] = React.useState<SettingsPage>('look');
  // Owner 2026-12-02: Picture quality is the Picture tab here (it used to be its own menu); the old "open render settings" calls land on it.
  const [recalcFeedback, setRecalcFeedback] = React.useState<string|null>(null);
  const [smoothShading, setSmoothShading] = React.useState(false);
  const navigatorChoice = useDotChoice();
  const dialSkin = useDialSkin();
  React.useEffect(() => {
    const show = () => setPage('picture');
    window.addEventListener('zd:settings-picture', show);
    return () => window.removeEventListener('zd:settings-picture', show);
  }, []);
  React.useEffect(() => {
    if (!recalcFeedback) return;
    const timer = window.setTimeout(() => setRecalcFeedback(null), 2500);
    return () => window.clearTimeout(timer);
  }, [recalcFeedback]);
  const openSheet = useOpenSheet();
  const settingsDetail = page === 'menu-colours' || page === 'edit-menu-colour';
  React.useEffect(() => {
    if (openSheet !== 'settings' && settingsDetail) setPage('look');
  }, [openSheet, settingsDetail]);
  const [customBg, setCustomBg] = React.useState<string|null>(readCustomBg);
  const [editingMenuColour, setEditingMenuColour] = React.useState<MenuColourTarget>('background');
  const [colourDraft, setColourDraft] = React.useState('');
  const [menuColours, setMenuColours] = React.useState(() => ({layout: readMenuColours('layout'), dark: readMenuColours('dark')}));
  const [vibration, setVibration] = React.useState(() => haptics.getEnabled());
  const [penPrediction, setPenPrediction] = React.useState(readPenPrediction);
  const [appSize, setAppSize] = React.useState(readAppSize);
  const [barSize, setBarSize] = React.useState(readBarSize);
  const [barWords, setBarWords] = React.useState(readBarWords);
  const [slot, setSlot] = React.useState(activeSlot);
  const [protectionResult, setProtectionResult] = React.useState<ProtectionState|null>(null);

  React.useEffect(() => {
    const syncLayout = () => { setAppSize(readAppSize()); setSlot(activeSlot()); };
    const syncTheme = (event: Event) => setCustomBg((event as CustomEvent<string|null>).detail ?? null);
    window.addEventListener(LAYOUT_SLOT_EVENT, syncLayout);
    window.addEventListener(CUSTOM_BG_EVENT, syncTheme);
    return () => {
      window.removeEventListener(LAYOUT_SLOT_EVENT, syncLayout);
      window.removeEventListener(CUSTOM_BG_EVENT, syncTheme);
    };
  }, []);

  React.useEffect(() => {
    if (isStoragePersistent) setProtectionResult('granted');
  }, [isStoragePersistent]);


  const pageState = `settings-${page}`;
  const recoveryRows = recoveryCopies.map(copy => ({
    id: copy.key,
    words: `Recovery copy · ${copy.label}`,
    hint: `Kept automatically · ${copy.strokeCount} line${copy.strokeCount===1?'':'s'}`,
    value: copy.key,
  }));
  const protection: ProtectionState = protectionResult ?? (isStoragePersistent ? 'granted' : isPersistenceSupported() ? 'available' : 'unsupported');
  const menuColourMode = !customBg && readThemePicked() && uiTheme === 'dark' ? 'dark' : 'layout';
  const {background, surface} = menuColours[menuColourMode];
  // Owner 2026-11-21: the menu's words follow the chosen menu background, so dark presets work in the light theme too.
  const menuDark = menuLookIsDark(menuColours[menuColourMode], menuColourMode === 'dark');
  const colourDefaults = APP_LAYOUT && editorColourVars(APP_LAYOUT.colours, menuDark ? 'dark' : undefined);
  const ink = colourDefaults?.['--zd-ed-fg'] ?? '#303332';
  const menuBackground = isReadableMenuColour(background, ink) ? background : colourDefaults?.['--zd-ed-bg'] ?? '#b4b5b6';
  const menuSurface = isReadableMenuColour(surface, ink) ? surface : colourDefaults?.['--zd-ed-surface'] ?? '#cfd0d0';
  const currentColour = editingMenuColour === 'background' ? menuBackground : menuSurface;
  const normalizedDraft = `#${colourDraft.trim().replace(/^#/, '').toLowerCase()}`;
  const validDraft = /^#[0-9a-f]{6}$/.test(normalizedDraft);
  // Owner 2026-11-21: all presets show in every theme (light and dark ones together).
  const menuColourPresets = MENU_COLOUR_PRESETS.map(preset => ({
    ...preset, active: menuBackground === preset.swatchColors[0] && menuSurface === preset.swatchColors[1],
  }));
  const menuColourMessage = validDraft && editingMenuColour === 'surface' && !isReadableMenuColour(normalizedDraft, ink)
    ? 'The menu words would be hard to read on this colour. Pick a lighter or darker one.' : '';
  const values: Record<string,unknown> = {
    settingsPage: settingsDetail ? 'look' : page,
    settingsDetail,
    // Review 2026-11-23: until a theme is picked the app shows the editor's own look (app-layout.json colours), not
    // uiTheme's start value "dark", so no theme pill is lit then ('editor' matches no choice).
    theme: customBg ? 'custom' : readThemePicked() ? uiTheme : 'editor',
    customColor: customBg ?? '#2f4a5c',
    menuColoursAvailable: Boolean(colourDefaults),
    menuBackground: menuBackground.toUpperCase(),
    menuSurface: menuSurface.toUpperCase(),
    menuColoursChanged: Boolean(background || surface),
    menuColourPresets,
    menuColourLabel: editingMenuColour === 'background' ? 'Menu background' : 'Menu buttons',
    menuColourHex: colourDraft,
    menuColourInvalid: Boolean(menuColourMessage),
    menuColourMessage,
    skyCoversTheme,
    layout: SLOT_NAMES[slot]?.toLowerCase() ?? 'tablet',
    appSize: String(appSize),
    barSize: String(barSize),
    barWords,
    vibration,
    fingerDrawing: fingerDraw,
    penMenu: !disableContextMenu,
    penPrediction,
    modelsOnGround: keepModelsOnGround,
    protection,
    storageUsage: storageEstimate?.formattedUsage ?? '0 B',
    autosaveExists: Boolean(autoSaveMeta?.exists),
    recoveryCopies: recoveryRows,
    showFps: showStats,
    'navigator.choice': navigatorChoice,
    'navigator.skin': dialSkin,
    ...(postSettings ? {
      renderMode: postSettings.renderMode,
      rayTracing: postSettings.rayTracing,
      rayTracingSamples: postSettings.rayTracingSamples ?? 48,
      vibrance: Math.round(postSettings.vibrance * 100),
      bloom: postSettings.bloom,
      bloomIntensity: postSettings.bloomIntensity,
      bloomRadius: postSettings.bloomRadius,
      smoothShading,
      dof: postSettings.dof,
      dofAperture: Number((postSettings.dofAperture * 100).toFixed(1)),
      dofAutofocus: postSettings.dofAutofocus ?? true,
      dofFocusDistance: postSettings.dofFocusDistance,
      dofRange: postSettings.dofRange ?? 0.4,
      dofThinLens: postSettings.dofThinLens ?? false,
      dofFocalLength: postSettings.dofFocalLength ?? 135,
      dofFNumber: postSettings.dofFNumber ?? 1.2,
      dofSamples: postSettings.dofSamples ?? 32,
      bokehGain: postSettings.bokehGain ?? 0.6,
      grain: postSettings.grain,
      grainIntensity: Math.round(postSettings.grainIntensity * 100),
      pixelation: postSettings.pixelation,
      pixelSize: postSettings.pixelSize,
    } : {}),
  };
  const updatePost = <K extends keyof PostProcessSettings>(key: K, value: PostProcessSettings[K]) => {
    if (!setPostSettings) throw new Error('SettingsBook: picture settings callback is unavailable.');
    setPostSettings(previous => {
      const next = {...previous, [key]: value};
      if (key === 'rayTracing' && value === true && previous.renderMode === 'draft') next.renderMode = 'render';
      return next;
    });
  };
  const stateId = page === 'look' && customBg ? 'settings-custom-theme'
    : page === 'saving' && recoveryRows.length ? 'settings-saving-recovery'
    : page === 'saving' && protection !== 'available' ? `settings-saving-${protection}`
    : pageState;
  const resolved: ResolvedBookMenu|null = MENU_BOOK.getState(stateId, values);
  if (!resolved) throw new Error(`SettingsBook: menu book state "${pageState}" is missing.`);

  const updateTheme = (choice: unknown) => {
    haptics.trigger('light');
    if (choice === 'custom') {
      const colour = customBg ?? '#2f4a5c';
      writeCustomBg(colour);
      setCustomBg(colour);
      onSetTheme(isDarkColour(colour) ? 'dark' : 'light');
      return;
    }
    if (choice !== 'light' && choice !== 'grey' && choice !== 'mid' && choice !== 'dark') {
      throw new Error(`SettingsBook: unexpected theme "${String(choice)}".`);
    }
    writeCustomBg(null);
    setCustomBg(null);
    onSetTheme(choice);
  };

  const saveMenuColours = (next: MenuColours) => {
    writeMenuColours(menuColourMode, next);
    setMenuColours(current => ({...current, [menuColourMode]: next}));
  };

  const onAction = (action: string, value: unknown, item: BookMenuItem, extra?: unknown) => {
    switch (action) {
      case 'settings.theme.set': updateTheme(value); return;
      case 'settings.theme.custom_colour': {
        const colour = String(value);
        if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error(`SettingsBook: invalid theme colour "${colour}".`);
        haptics.trigger('light');
        setCustomBg(colour); writeCustomBg(colour);
        onSetTheme(isDarkColour(colour) ? 'dark' : 'light');
        return;
      }
      case 'settings.menu_colours.preset': {
        const pair = menuColourPresets.find(preset => preset.id === value)?.swatchColors;
        if (pair) saveMenuColours({background: pair[0], surface: pair[1]});
        return;
      }
      case 'settings.menu_colours.pick': {
        // Owner 2026-11-21: a real colour picker, the menu changes as you pick (no hex code, no sliders, no Apply).
        const colour = String(value).toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(colour)) throw new Error(`SettingsBook: invalid menu colour "${colour}".`);
        setColourDraft(colour.toUpperCase());
        if (editingMenuColour === 'surface' && !isReadableMenuColour(colour, ink)) return;
        saveMenuColours({...menuColours[menuColourMode], [editingMenuColour]: colour});
        return;
      }
      case 'settings.menu_colours.reset': saveMenuColours({}); return;
      case 'settings.layout.choose': {
        const index = SLOT_NAMES.findIndex(name => name.toLowerCase() === value);
        if (index < 0) throw new Error(`SettingsBook: unknown layout slot "${String(value)}".`);
        haptics.trigger('light'); setSlot(index); chooseSlot(index); return;
      }
      case 'settings.layout.reset': haptics.trigger('light'); resetBars(); return;
      case 'settings.app_size.set': {
        const size = Number(value) as AppSize;
        if (![80,90,100,110,120].includes(size)) throw new Error(`SettingsBook: invalid app size "${String(value)}".`);
        haptics.trigger('light'); setAppSize(size); writeAppSize(size); saveIntoActiveSlot(); return;
      }
      case 'settings.bar_size.set': {
        const size = Number(value) as AppSize;
        if (![80,90,100,110,120].includes(size)) throw new Error(`SettingsBook: invalid bar size "${String(value)}".`);
        haptics.trigger('light'); setBarSize(size); writeBarSize(size); saveIntoActiveSlot(); return;
      }
      case 'settings.bar_words.toggle':
        haptics.trigger('light'); setBarWords(Boolean(value)); writeBarWords(Boolean(value)); return;
      case 'settings.vibration.toggle':
        haptics.setEnabled(Boolean(value));setVibration(Boolean(value));
        if(value)haptics.trigger('light');
        return;
      case 'settings.drawing.finger.toggle':
        haptics.trigger('light'); onToggleFingerDraw(Boolean(value)); return;
      case 'settings.drawing.pen_menu.toggle':
        if (!onToggleDisableContextMenu) throw new Error('SettingsBook: Pen quick menu callback is unavailable.');
        haptics.trigger('light'); onToggleDisableContextMenu(); return;
      case 'settings.drawing.pen_prediction.toggle':
        haptics.trigger('light'); setPenPrediction(Boolean(value)); writePenPrediction(Boolean(value)); return;
      case 'settings.drawing.models_on_ground.toggle':
        if (!onSetKeepModelsOnGround) throw new Error('SettingsBook: Models sit on the ground callback is unavailable.');
        haptics.trigger('light'); onSetKeepModelsOnGround(Boolean(value)); return;
      case 'settings.saving.protect': {
        if (!onRequestStoragePermission) throw new Error('SettingsBook: storage permission callback is unavailable.');
        if (!isPersistenceSupported()) { setProtectionResult('unsupported'); return; }
        void onRequestStoragePermission().then(granted => {
          setProtectionResult(granted ? 'granted' : 'denied');
          if (granted) haptics.trigger('success');
        }).catch(() => setProtectionResult('denied'));
        return;
      }
      case 'settings.saving.restore_autosave':
        if (!onRestoreAutoSave) throw new Error('SettingsBook: autosave restore callback is unavailable.');
        onRestoreAutoSave(); haptics.trigger('success'); return;
      case 'settings.saving.recover_copy': {
        if (!onRecoverCopy) throw new Error('SettingsBook: recovery callback is unavailable.');
        const row = (extra as {row?:{id?:string}}|undefined)?.row;
        const key = String(row?.id ?? value);
        if (!recoveryCopies.some(copy => copy.key === key)) throw new Error(`SettingsBook: recovery copy "${key}" is unavailable.`);
        haptics.trigger('light'); onRecoverCopy(key); return;
      }
      case 'view.navigator': setDotChoice(value as DotChoice); return;
      case 'view.dialSkin': setDialSkin(value as DialSkin); return;
      case 'quality.renderMode': updatePost('renderMode', value as PostProcessSettings['renderMode']); return;
      case 'quality.rayTracing': updatePost('rayTracing', Boolean(value)); return;
      case 'quality.rayTracingSamples': updatePost('rayTracingSamples', Number(value)); return;
      case 'quality.vibrance': updatePost('vibrance', Number(value) / 100); return;
      case 'quality.bloom': updatePost('bloom', Boolean(value)); return;
      case 'quality.bloomIntensity': updatePost('bloomIntensity', Number(value)); return;
      case 'quality.bloomRadius': updatePost('bloomRadius', Number(value)); return;
      case 'quality.dof': updatePost('dof', Boolean(value)); return;
      case 'quality.dofAperture': updatePost('dofAperture', Number(value) / 100); return;
      case 'quality.dofAutofocus': updatePost('dofAutofocus', Boolean(value)); return;
      case 'quality.dofFocusDistance': updatePost('dofFocusDistance', Number(value)); return;
      case 'quality.dofRange': updatePost('dofRange', Number(value)); return;
      case 'quality.dofThinLens': updatePost('dofThinLens', Boolean(value)); return;
      case 'quality.dofFocalLength': updatePost('dofFocalLength', Number(value)); return;
      case 'quality.dofFNumber': updatePost('dofFNumber', Number(value)); return;
      case 'quality.dofSamples': updatePost('dofSamples', Number(value)); return;
      case 'quality.bokehGain': updatePost('bokehGain', Number(value)); return;
      case 'quality.grain': updatePost('grain', Boolean(value)); return;
      case 'quality.grainIntensity': updatePost('grainIntensity', Number(value) / 100); return;
      case 'quality.pixelation': updatePost('pixelation', Boolean(value)); return;
      case 'quality.pixelSize': updatePost('pixelSize', Number(value)); return;
      case 'quality.smoothShading': {
        // Smoothing the shading is a one-time job on the drawing (same call as before), so the switch shows on after it ran.
        if (!onRecalculateNormals) throw new Error('SettingsBook: normal recalculation callback is unavailable.');
        const count = onRecalculateNormals();
        setSmoothShading(Boolean(value));
        setRecalcFeedback(typeof count === 'number' ? `Shading smoothed (${count} items)` : 'Shading smoothed');
        return;
      }
      case 'settings.look.fps.toggle':
        if (!onToggleStats) throw new Error('SettingsBook: FPS counter callback is unavailable.');
        haptics.trigger('light'); onToggleStats(Boolean(value)); return;
      default: throw new Error(`SettingsBook: unexpected Settings action "${action}" at ${item.bookId}.`);
    }
  };

  const onNavigate = (go: string, item?: BookMenuItem) => {
    if (go === 'edit-menu-colour') {
      const target = item?.id === 'menu-controls' ? 'surface' : 'background';
      setEditingMenuColour(target);
      setColourDraft((target === 'background' ? menuBackground : menuSurface).toUpperCase());
      setPage(go);
      return;
    }
    if (go === 'look' || go === 'picture' || go === 'drawing' || go === 'saving' || go === 'menu-colours') {
      haptics.trigger('light'); setPage(go); return;
    }
    if (go === 'projects') {
      if (!onOpenProjects) throw new Error('SettingsBook: Projects navigation callback is unavailable.');
      onOpenProjects(); return;
    }
    throw new Error(`SettingsBook: unexpected navigation destination "${go}".`);
  };

  const prepare = (item: BookMenuItem): BookMenuItem => ({
    ...item,
    ...(item.items ? {items: item.items.map(prepare)} : {}),
    ...(item.id === 'models-on-ground' && !onSetKeepModelsOnGround ? {disabled:true}:{}),
    ...(item.id === 'pen-quick-menu' && !onToggleDisableContextMenu ? {disabled:true}:{}),
    ...(item.id === 'protect-projects' && !onRequestStoragePermission ? {disabled:true}:{}),
    ...(item.id === 'restore-autosave' && (!autoSaveMeta?.exists || !onRestoreAutoSave) ? {disabled:true}:{}),
    ...(item.id === 'recovery-copies' && (!onRecoverCopy || recoveryCopies.length===0) ? {disabled:true}:{}),
    ...(item.id === 'fps-counter' && !onToggleStats ? {disabled:true}:{}),
    ...(item.action?.startsWith('quality.') && item.action !== 'quality.smoothShading' && !setPostSettings ? {disabled:true}:{}),
    ...(item.action === 'quality.smoothShading' && !onRecalculateNormals ? {disabled:true}:{}),
    ...(item.id === 'denied-backup' || item.id === 'unsupported-backup' ? {...item, disabled:!onOpenProjects}:{}),
  });
  const prepared = {...resolved, items: resolved.items.map(prepare)};

  const renderWidget = (item: BookMenuItem) => {
    if (item.widget !== 'ColourPicker' || item.action !== 'settings.menu_colours.pick') throw new Error(`SettingsBook: unsupported widget ${String(item.widget)} at ${item.bookId}`);
    return <div className="m-colour-mixer" data-book-id={item.bookId} data-book-kind={item.kind} data-item={item.bookId} data-action={item.action} role="group" aria-label={item.ariaLabel || item.words}>
      <ColourPicker color={validDraft ? normalizedDraft : currentColour} onPick={hex => onAction('settings.menu_colours.pick', hex, item)} />
    </div>;
  };
  const items = <BookMenuItems items={prepared.items} resolved={prepared} onAction={onAction} onNavigate={onNavigate} renderWidget={renderWidget} />;
  const traceStatus = postSettings?.rayTracing
    ? pathTracingProgress?.converged ? 'Finished'
      : pathTracingProgress?.isStationary && (pathTracingProgress.samples ?? 0) > 0
        ? `Improving (${pathTracingProgress.samples} of ${pathTracingProgress.maxSamples})`
        : 'Live preview'
    : null;
  const swatches = {
    '--zd-menu-background-swatch': menuBackground,
    '--zd-menu-buttons-swatch': menuSurface,
    '--zd-menu-draft-swatch': validDraft ? normalizedDraft : currentColour,
  } as React.CSSProperties;
  return (
    <MenuPanel sheetId="settings" resolved={prepared} trigger="top-project" onNavigate={onNavigate}>
      {settingsDetail ? <div className="m-content" style={swatches}>{items}</div> : items}
      {page === 'picture' && recalcFeedback && <MenuNote><span role="status">{recalcFeedback}</span></MenuNote>}
      {page === 'picture' && traceStatus && <MenuNote><span role="status">{traceStatus}</span></MenuNote>}
    </MenuPanel>
  );
};
