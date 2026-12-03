import { Info } from 'lucide-react';
import React from 'react';
import { StudioEngine } from '../../core/studioEngine';
import { ShellPanel } from '../../shell/ShellPanel';
import { LayerPanel } from '../LayerPanel';
import { openSceneTab,ProMode,useAddPanelNotice,useOpenSheet,useSceneTab } from '../studio/panelStore';
import { CreatePanel } from './CreatePanel';
import {MenuPanel} from '../menuKit/MenuPanel';
import {MENU_BOOK} from '../menuKit/book';
import { DeformPanel } from './DeformPanel';
import { SelectPanel } from './SelectPanel';
import { SceneTab as LookContent } from '../layers/SceneTab';

import {
ActiveGuideReference,
BrushSettings,
Layer,
LiquifySettings,
ModelDisplayMode,
NumpadTarget,
ReferenceImageItem,
ToolType,
TransformTargetScope,
} from '../../types';

export interface ProPanelProps {
  engine?: StudioEngine | null;
  tool?: ToolType;
  setTool?: (tool: ToolType) => void;
  brushSettings?: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  isGizmoActive?: boolean;
  onToggleGizmo?: () => void;
  onOpenNumpad?: (target: NumpadTarget) => void;
  onOpenColorStudio?: () => void;
  activeModelName?: string;
  modelDisplayMode?: ModelDisplayMode;
  onSetModelDisplayMode?: (mode: ModelDisplayMode) => void;
  onOpenModelLibrary?: () => void;
  onOpenImporter?: () => void;
  targetScope?: TransformTargetScope;
  onSelectTargetScope?: (scope: TransformTargetScope) => void;
  autoSelect?: boolean;
  onSetAutoSelect?: (next: boolean) => void;
  keepModelsOnGround?: boolean;
  onSetKeepModelsOnGround?: (next: boolean) => void;
  selectionMode?: 'pointer' | 'lasso' | 'unpick';
  onSelectSelectionMode?: (mode: 'pointer' | 'lasso' | 'unpick') => void;
  transformMode?: 'move' | 'rotate' | 'look' | 'scale';
  onSelectTransformMode?: (mode: 'move' | 'rotate' | 'look' | 'scale') => void;
  // Deform Mode props
  liquifySettings?: LiquifySettings;
  setLiquifySettings?: (settings: LiquifySettings) => void;
  isLiquifyOpen?: boolean;
  onOpenLiquify?: () => void;
  isCompareActive?: boolean;
  onToggleCompare?: (active: boolean) => void;
  onApplyLiquify?: () => void;
  onCancelLiquify?: () => void;
  /** Turns drawing mirror on (custom_plane) or off (none). */
  onSelectSymmetry?: (mode: import('../../types').SymmetryMode) => void;
  onOpenScaffolding?: () => void;
  onOpenBentGuide?: () => void;
  onOpenClipboard?: () => void;
  onOpenDecimate?: () => void;
  // Layers Mode props
  layers?: Layer[];
  setLayers?: React.Dispatch<React.SetStateAction<Layer[]>>;
  activeLayerId?: string;
  setActiveLayerId?: (id: string) => void;
  onClearLayerStrokes?: (layerId: string) => void;
  onMergeLayerDown?: (layerId: string) => void;
  onBeforeDestructiveAction?: (title: string, description: string, actionLabel: string, action: () => Promise<void> | void) => void;
  referenceImages?: ReferenceImageItem[];
  setReferenceImages?: React.Dispatch<React.SetStateAction<ReferenceImageItem[]>>;
  showGrid?: boolean;
  onToggleGrid?: () => void;
  showPlane?: boolean;
  onTogglePlane?: (visible?: boolean) => void;
  canvasColor?: string;
  onCanvasColorChange?: (color: string) => void;
  // Drawing sheet settings, shown in Layers > Look (moved out of View 2026-10-26).
  canvasAppearance?: 'grid' | 'paper';
  onCanvasAppearanceChange?: (appearance: 'grid' | 'paper') => void;
  canvasWidth?: number;
  canvasHeight?: number;
  onCanvasSizeChange?: (width: number, height: number) => void;
  canvasOpacity?: number;
  onCanvasTransparencyChange?: (percent: number) => void;
  onOpenIllumination?: () => void;
  activeGuide?: ActiveGuideReference | null;
  volumetricFog?: boolean;
  onToggleVolumetricFog?: (enabled: boolean) => void;
  theme?: 'light' | 'dark';
}

const MODE_TITLES: Record<ProMode, string> = {
  select: 'Select',
  draw: 'Draw',
  create: 'Add',
  deform: 'Liquify & line tools',
  layers: 'Layers',
};

/** New layout: each panel is named after its button. */
const QUIET_TITLES = (mode: ProMode, liquifyRunning: boolean): string =>
  mode === 'deform' ? (liquifyRunning ? 'Push and pull' : 'Mirror') : mode === 'layers' ? 'Layers' : MODE_TITLES[mode] ?? mode;

export const ProPanel: React.FC<ProPanelProps> = ({
  engine = null,
  tool = 'brush',
  setTool = (_t?: ToolType) => {},
  brushSettings,
  setBrushSettings = () => {},
  isGizmoActive = true,
  onToggleGizmo = () => {},
  onOpenNumpad,
  onOpenColorStudio,
  activeModelName = 'Default Model',
  modelDisplayMode = 'texture',
  onSetModelDisplayMode = () => {},
  onOpenModelLibrary,
  onOpenImporter,
  targetScope = 'all',
  onSelectTargetScope = () => {},
  autoSelect = true,
  onSetAutoSelect,
  keepModelsOnGround = true,
  onSetKeepModelsOnGround,
  selectionMode = 'pointer',
  onSelectSelectionMode,
  transformMode = 'move',
  onSelectTransformMode,
  liquifySettings,
  setLiquifySettings,
  isLiquifyOpen,
  onOpenLiquify,
  isCompareActive,
  onToggleCompare,
  onApplyLiquify,
  onCancelLiquify,
  onSelectSymmetry,
  onOpenScaffolding,
  onOpenBentGuide,
  onOpenClipboard,
  onOpenDecimate,
  layers,
  setLayers,
  activeLayerId,
  setActiveLayerId,
  onClearLayerStrokes,
  onMergeLayerDown,
  onBeforeDestructiveAction,
  referenceImages,
  setReferenceImages,
  showGrid,
  onToggleGrid,
  showPlane,
  onTogglePlane,
  canvasColor,
  onCanvasColorChange,
  canvasAppearance,
  onCanvasAppearanceChange,
  canvasWidth,
  canvasHeight,
  onCanvasSizeChange,
  canvasOpacity,
  onCanvasTransparencyChange,
  onOpenIllumination,
  theme = 'dark',
}) => {
  const openSheet = useOpenSheet();
  const addNotice = useAddPanelNotice();
  const [addResolved,setAddResolved]=React.useState(()=>MENU_BOOK.getState('add')!);
  const [selectResolved,setSelectResolved]=React.useState(()=>MENU_BOOK.getState('select-more-closed')!);
  const [mirrorResolved,setMirrorResolved]=React.useState(()=>MENU_BOOK.getState('mirror')!);
  const [lookResolved,setLookResolved]=React.useState(()=>MENU_BOOK.getState('look')!);
  
  
  const sceneTab = useSceneTab();
  const [layerPage,setLayerPage]=React.useState<'layers'|'layer-actions'>('layers');
  const [sceneResolvedState,setSceneResolved]=React.useState<any>(null);
  const sceneResolved=sceneResolvedState??MENU_BOOK.getState('scene-layers',{sceneTab:'layers'});
  const layersTab = ((sceneTab === 'view' ? 'groups' : sceneTab));
  const setLayersTab = (tab: 'groups' | 'pictures' | 'scene') => ((openSceneTab(tab)));

  const isProMode =
    openSheet === 'select' ||
    openSheet === 'create' ||
    openSheet === 'deform' ||
    openSheet === 'layers';

  if (!isProMode || !openSheet) return null;

  const mode = openSheet as ProMode;
  // Look opened from Tools (owner 2026-11-01) is its own menu: title "Look", no Scene tabs.
  const isLook = mode === 'layers' && sceneTab === 'scene';
  const title = isLook ? 'Look' : (QUIET_TITLES(mode, Boolean(isLiquifyOpen)));

  // Owner 2026-11-17: the Scene panel is now Layers only (Pictures tab removed), so it has no tab row.
  if(isLook)return <MenuPanel sheetId="layers" resolved={lookResolved} trigger="dock-add">
    <LookContent engine={engine} onResolvedChange={setLookResolved}/>
  </MenuPanel>;
  if(mode==='create')return (
    <MenuPanel sheetId="create" resolved={addResolved} trigger="dock-add">
      {addNotice&&<p className="m-note" role="status">{addNotice}</p>}
      <CreatePanel engine={engine} onResolvedChange={setAddResolved} activeModelName={activeModelName} modelDisplayMode={modelDisplayMode}
        onSetModelDisplayMode={onSetModelDisplayMode} onOpenModelLibrary={onOpenModelLibrary}
        onOpenImporter={onOpenImporter} onOpenClipboard={onOpenClipboard} onOpenScaffolding={onOpenScaffolding}
        onOpenBentGuide={onOpenBentGuide}
        onShapeSpawned={()=>{if(!isGizmoActive)onToggleGizmo();setTool('select');}} theme={theme}/>
    </MenuPanel>
  );
  const content=(
      <div className={mode==='select'||mode==='deform'?undefined:'paperrocket-pro-content zd-legacy'} data-theme={theme} data-mode={mode}>
        {mode === 'select' && brushSettings && (
          <SelectPanel
            onResolvedChange={setSelectResolved}
            engine={engine}
            tool={tool}
            setTool={setTool}
            brushSettings={brushSettings}
            setBrushSettings={setBrushSettings}
            isGizmoActive={isGizmoActive}
            onToggleGizmo={onToggleGizmo}
            onOpenNumpad={onOpenNumpad}
            targetScope={targetScope}
            onSelectTargetScope={onSelectTargetScope}
            autoSelect={autoSelect}
            onSetAutoSelect={onSetAutoSelect}
            keepModelsOnGround={keepModelsOnGround}
            onSetKeepModelsOnGround={onSetKeepModelsOnGround}
            selectionMode={selectionMode}
            onSelectSelectionMode={onSelectSelectionMode}
            transformMode={transformMode}
            onSelectTransformMode={onSelectTransformMode}
            theme={theme}
          />
        )}
        {mode === 'deform' && (
          <DeformPanel
            onResolvedChange={setMirrorResolved}
            engine={engine}
            tool={tool}
            setTool={setTool}
            liquifySettings={liquifySettings}
            setLiquifySettings={setLiquifySettings}
            isLiquifyOpen={isLiquifyOpen}
            onOpenLiquify={onOpenLiquify}
            isCompareActive={isCompareActive}
            onToggleCompare={onToggleCompare}
            onApplyLiquify={onApplyLiquify}
            onCancelLiquify={onCancelLiquify}
            onSelectSymmetry={onSelectSymmetry}
            onOpenScaffolding={onOpenScaffolding}
            onOpenBentGuide={onOpenBentGuide}
            onOpenDecimate={onOpenDecimate}
            onOpenNumpad={onOpenNumpad}
            theme={theme}
          />
        )}
        {mode === 'layers' && layers && setLayers && activeLayerId && setActiveLayerId && (
          <LayerPanel
            layerPage={layerPage}
            onLayerPage={setLayerPage}
            onResolvedChange={setSceneResolved}
            layers={layers}
            setLayers={setLayers}
            activeLayerId={activeLayerId}
            setActiveLayerId={setActiveLayerId}
            onClearLayerStrokes={onClearLayerStrokes}
            onMergeLayerDown={onMergeLayerDown}
            onBeforeDestructiveAction={onBeforeDestructiveAction}
            inline={true}
            theme={theme}
            engine={engine}
            activeTab={layersTab}
            onTabChange={setLayersTab}
            referenceImages={referenceImages}
            setReferenceImages={setReferenceImages}
            showGrid={showGrid}
            onToggleGrid={onToggleGrid}
            showPlane={showPlane}
            onTogglePlane={onTogglePlane}
            canvasColor={canvasColor}
            onCanvasColorChange={onCanvasColorChange}
            canvasAppearance={canvasAppearance}
            onCanvasAppearanceChange={onCanvasAppearanceChange}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            onCanvasSizeChange={onCanvasSizeChange}
            canvasTransparency={Math.round((1 - (canvasOpacity ?? 1)) * 100)}
            onCanvasTransparencyChange={onCanvasTransparencyChange}
            onOpenIllumination={onOpenIllumination}
            activeModelName={activeModelName}
            onOpenModelLibrary={onOpenModelLibrary}
            onOpenImporter={onOpenImporter}
          />
        )}
      </div>
  );
  if(mode==='layers'&&sceneResolved)return <MenuPanel sheetId="layers" resolved={sceneResolved} trigger="top-layers" onNavigate={()=>setLayerPage('layers')}>
    {content}
  </MenuPanel>;
  if(mode==='select')return <MenuPanel sheetId="select" resolved={selectResolved} trigger="tool-select" dismissOnOutside={false}>{content}</MenuPanel>;
  if(mode==='deform')return <MenuPanel sheetId="deform" resolved={mirrorResolved} trigger="tool-mirror" dismissOnOutside={!(isLiquifyOpen||tool==='liquify')}>{content}</MenuPanel>;
  return <ShellPanel id={mode} title={title} anchor={mode==='layers'?'right':'left'}
    size="standard" dismissOnOutside={mode!=='layers'}>{content}</ShellPanel>;
};

export { LightingPanel } from './LightingPanel';
