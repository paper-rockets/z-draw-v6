import React, { useState } from 'react';
import { StudioEngine } from '../../core/studioEngine';
import { LiquifySettings, NumpadTarget, SymmetryMode, ToolType } from '../../types';
import { haptics } from '../../utils/haptics';
import { applyMirrorAxes, currentMirrorAxes, type MirrorAxis } from './mirrorAxis';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';

export interface DeformPanelProps {
  engine?: StudioEngine | null;
  tool?: ToolType;
  setTool?: (tool: ToolType) => void;
  liquifySettings?: LiquifySettings;
  setLiquifySettings?: (settings: LiquifySettings) => void;
  isLiquifyOpen?: boolean;
  onOpenLiquify?: () => void;
  isCompareActive?: boolean;
  onToggleCompare?: (active: boolean) => void;
  onApplyLiquify?: () => void;
  onCancelLiquify?: () => void;
  onOpenBentGuide?: () => void;
  onOpenScaffolding?: () => void;
  onSelectSymmetry?: (mode: SymmetryMode) => void;
  onOpenDecimate?: () => void;
  onOpenNumpad?: (target: NumpadTarget) => void;
  theme?: 'light' | 'dark';
  isClaySculptActive?: boolean;
  onToggleClaySculpt?: (active: boolean) => void;
  onResolvedChange?: (resolved:ResolvedBookMenu)=>void;
}

export const DeformPanel: React.FC<DeformPanelProps> = ({
  engine = null,
  tool = 'brush',
  setTool = (_t: ToolType) => {},
  liquifySettings,
  setLiquifySettings,
  isLiquifyOpen = false,
  onOpenLiquify,
  isCompareActive = false,
  onToggleCompare = (_active: boolean) => {},
  onApplyLiquify,
  onCancelLiquify,
  onOpenBentGuide = () => {},
  onOpenScaffolding,
  onSelectSymmetry,
  onOpenDecimate = () => {},
  onOpenNumpad,
  theme = 'dark',
  isClaySculptActive,
  onToggleClaySculpt,
  onResolvedChange,
}) => {
  const isLight = theme === 'light';
  const isPushPullActive = tool === 'liquify' || isLiquifyOpen;
  
  
  // Starts from the engine, so a mirror turned on from the stylus quick menu shows here too.
  const [mirrorAxes, setMirrorAxes] = useState<MirrorAxis[]>(() => currentMirrorAxes(engine));
  // "View" tile (owner 2026-11-17): the mirror plane that follows the camera. It is on when the mirror is on but is not X / Y / Z.
  const [viewMirror, setViewMirror] = useState<boolean>(() => Boolean(engine?.customMirrorEnabled) && currentMirrorAxes(engine).length === 0);
  const litAxes: string[] = viewMirror ? ['view'] : mirrorAxes;
  const axisValue=litAxes.length?litAxes[litAxes.length-1]:'off';
  const resolved=React.useMemo<ResolvedBookMenu|null>(()=>MENU_BOOK.getState('mirror',{axis:axisValue,axes:litAxes}),[axisValue,litAxes.join(',')]);
  if(!resolved)throw new Error('DeformPanel: menu book state "mirror" is missing.');
  const pushPullResolved=React.useMemo<ResolvedBookMenu|null>(()=>liquifySettings?MENU_BOOK.getState('edit-push-pull',{
    'push-pull-mode':liquifySettings.mode,
    'brush-radius':Math.round(liquifySettings.brushRadius*100),
    'influence-strength':Math.round(liquifySettings.influenceStrength*100),
  }):null,[liquifySettings]);
  React.useEffect(()=>{if(!isPushPullActive)onResolvedChange?.(resolved);else if(pushPullResolved)onResolvedChange?.(pushPullResolved);},[isPushPullActive,onResolvedChange,resolved,pushPullResolved]);
  
  
  

  

  

  const handleApplyPushPull = () => {
    haptics.trigger('medium');
    if (onApplyLiquify) {
      onApplyLiquify();
    } else {
      engine?.commitLiquify();
      setTool('brush');
    }
  };

  const handleCancelPushPull = () => {
    haptics.trigger('light');
    if (onCancelLiquify) {
      onCancelLiquify();
    } else {
      engine?.discardLiquify();
      setTool('brush');
    }
  };

  const handleToggleAxis = (axis: 'x' | 'y' | 'z') => {
    haptics.trigger('medium');
    const from = viewMirror ? [] : mirrorAxes; // picking X / Y / Z replaces the view mirror
    const next = from.includes(axis) ? from.filter((a) => a !== axis) : [...from, axis];
    setViewMirror(false);
    setMirrorAxes(next);
    applyMirrorAxes(engine, next, onSelectSymmetry);
  };

  const handleAlignMirrorToView = () => {
    haptics.trigger('medium');
    if (!engine) return;
    if (viewMirror) { // tapping the lit View tile again turns the mirror off, like X / Y / Z
      setViewMirror(false);setMirrorAxes([]);applyMirrorAxes(engine,[],onSelectSymmetry);return;
    }
    const camInfo = engine.getCameraOrientationForMirror();
    if (camInfo) {
      engine.setCustomMirrorPlane(camInfo.target, camInfo.normal, true);
      onSelectSymmetry?.('custom_plane');
      setMirrorAxes([]);
      setViewMirror(true);
    }
  };

  

  

  const onAction=(action:string,value:unknown,_item:BookMenuItem)=>{
    if(action==='mirror.axis.clear'){
      setViewMirror(false);setMirrorAxes([]);applyMirrorAxes(engine,[],onSelectSymmetry);return;
    }
    if(action==='mirror.axis.toggle'){
      const axis=value as MirrorAxis;
      if(!['x','y','z'].includes(axis))return;
      handleToggleAxis(axis);return;
    }
    if(action==='mirror.match_view'){handleAlignMirrorToView();return;}
    throw new Error(`DeformPanel: no Mirror action handler for "${action}".`);
  };
  const cameraAlignmentAvailable=Boolean(engine?.getCameraOrientationForMirror());
  // The View tile needs a camera to line the mirror up with; without one it stays greyed out.
  const items=resolved.items.map(item=>({...item,disabled:!engine,choices:item.choices?.map((choice:BookMenuItem)=>choice.value==='view'?{...choice,disabled:!cameraAlignmentAvailable}:choice)}));
  const mirrorContent=<BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={go=>{throw new Error(`DeformPanel: unexpected Mirror navigation "${go}".`);}}/>;

  const onPushPullAction=(action:string,value:unknown,item:BookMenuItem)=>{
    if(!liquifySettings)throw new Error('DeformPanel: Push and pull settings are unavailable.');
    switch(action){
      case'lines.pushPull.mode':setLiquifySettings?.({...liquifySettings,mode:value as LiquifySettings['mode']});return;
      case'lines.pushPull.radius':{const cm=Number(value);if(!Number.isFinite(cm))throw new Error('DeformPanel: brush radius must be a number in centimetres.');setLiquifySettings?.({...liquifySettings,brushRadius:cm/100});return;}
      case'lines.pushPull.strength':{const pct=Number(value);if(!Number.isFinite(pct))throw new Error('DeformPanel: strength must be a number in percent.');setLiquifySettings?.({...liquifySettings,influenceStrength:pct/100});return;}
      case'lines.pushPull.compare':onToggleCompare(Boolean(value));return;
      case'lines.pushPull.discard':handleCancelPushPull();return;
      case'lines.pushPull.apply':handleApplyPushPull();return;
      default:throw new Error(`DeformPanel: no Push and pull action handler for "${action}" (${item.bookId}).`);
    }
  };
  const liquifyPanel = pushPullResolved && (
    <BookMenuItems
      items={pushPullResolved.items.map(item=>item.id==='compare-lines'?{...item,words:isCompareActive?'Showing the original':item.words}:item)}
      resolved={pushPullResolved}
      onAction={onPushPullAction}
      onNavigate={go=>{throw new Error(`DeformPanel: unexpected Push and pull navigation "${go}".`);}}
    />
  );

  
    // While a Push and pull edit runs, this panel shows its Apply / Cancel controls instead.
    if (isPushPullActive && liquifyPanel) return <div className="m-content" data-testid="push-pull-panel">{liquifyPanel}</div>;
    return <div className="m-content" data-testid="mirror-panel">{mirrorContent}</div>;
  
};
