import React from 'react';
import type {StudioEngine} from '../../core/studioEngine';
import type {PerfectViewType, TransformTargetScope} from '../../types';
import {haptics} from '../../utils/haptics';
import {MENU_BOOK} from '../menuKit/book';
import {MenuPanel} from '../menuKit/MenuPanel';
import {BookMenuItems,type BookMenuItem} from '../menuKit/BookMenuItems';
import {readPinSetting,writePinSetting,readShowOrbitSetting,writeShowOrbitSetting,orbitAroundSheet} from '../gestures/orbitPin';
import {readDropShadowSetting,writeDropShadowSetting} from '../../core/dropShadow';
import {readWorldAxesSetting,setWorldAxesVisible} from '../../core/worldAxes';
import {setFocusMode} from '../../shell/focusMode';
import {getTransformHostCommandInfo,runTransformHostCommand} from '../TactileGizmo/tactileCommands';
import {closeSheet} from '../studio/panelStore';

const VIEWS=['front','back','left','right','top','bottom','isometric'];

export interface CameraBookPanelProps {
 engine: StudioEngine|null;
 targetScope?: TransformTargetScope;
 isGizmoActive?: boolean;
 onToggleGizmo?: () => void;
 showGrid?: boolean;
 onToggleGrid?: () => void;
}

/**
 * Owner 2026-12-02 (menu regroup): the View button's menu, the one home for looking at the drawing. It replaces both the old
 * Camera pop-up and the Display menu. Camera tab: the camera views, Frame / Reset, Flat view, Saved views, Replay drawing.
 * Show tab: Ground grid, Global axis, Shadow below, 3D navigator, Pin / Show orbit point, Hide controls.
 */
export function CameraBookPanel({engine,targetScope='none',isGizmoActive=true,onToggleGizmo,showGrid=true,onToggleGrid}:CameraBookPanelProps){
 const [page,setPage]=React.useState<'camera'|'show'>('camera');
 // Owner 2026-11-21 ("light it up"): 'sheet' is the Sheet tile (face the drawing sheet), so it lights up after it is pressed.
 const [view,setView]=React.useState<Exclude<PerfectViewType,null>|'sheet'>('isometric');
 const [pinOrbit,setPinOrbit]=React.useState(readPinSetting);
 const [showOrbit,setShowOrbit]=React.useState(readShowOrbitSetting);
 const [flatView,setFlatView]=React.useState(()=>engine?.getProjectionMode?.()==='orthographic');
 const [globalAxis,setGlobalAxis]=React.useState(readWorldAxesSetting);
 // Owner 2026-11-18: soft shadow straight down under the drawing (src/core/dropShadow.ts), on unless turned off here.
 const [dropShadow,setDropShadow]=React.useState(readDropShadowSetting);
 const [notice,setNotice]=React.useState<string|null>(null);
 const host=React.useMemo(()=>({engine,getScope:()=>targetScope,onUndo:()=>undefined,onRedo:()=>undefined}),[engine,targetScope]);
 const resolved=MENU_BOOK.getState(page==='show'?'camera-show':'camera-popup',{
  'camera.view':view,pinOrbit,showOrbit,'camera.flatView':flatView,viewPage:page,
  'navigator.visible':Boolean(isGizmoActive),'view.groundGrid':showGrid,'view.globalAxis':globalAxis,'view.dropShadow':dropShadow,
 });
 if(!resolved)throw new Error('Camera book state is missing');
 const need=(what:string)=>{if(!engine)throw new Error(`CameraBookPanel: camera engine is unavailable (${what}).`);return engine;};
 const prepare=(item:BookMenuItem):BookMenuItem=>{
  const next:BookMenuItem={...item};
  if(item.items)next.items=item.items.map(prepare);
  const a=item.action||'';
  if(['camera.snapView','camera.faceSheet','camera.reset','camera.toggleProjection','cameraToSelection'].includes(a)&&!engine)next.disabled=true;
  if(a==='view.navigator.visible'&&!onToggleGizmo)next.disabled=true;
  if(a==='view.groundGrid'&&!onToggleGrid)next.disabled=true;
  if(a==='cameraToSelection')next.hint='Move the camera to the selected thing.';
  return next;
 };
 const items=resolved.items.map(prepare);
 const onNavigate=(go:string)=>{
  switch(go){
   case'camera':case'show':haptics.trigger('light');setPage(go);return;
   case'replay':closeSheet();window.dispatchEvent(new Event('zd:replay-start'));return;
   case'saved-views':closeSheet();window.dispatchEvent(new Event('zd:views-open'));return;
   default:throw new Error(`CameraBookPanel: unsupported View destination "${go}".`);
  }
 };
 const onAction=(action:string,value:unknown)=>{
  switch(action){
   case'camera.pin_orbit.toggle':haptics.trigger('light');setPinOrbit(Boolean(value));writePinSetting(Boolean(value));return;
   case'camera.show_orbit.toggle':haptics.trigger('light');setShowOrbit(Boolean(value));writeShowOrbitSetting(Boolean(value));return;
   case'camera.toggleProjection':{const e=need(action);if(Boolean(value)!==(e.getProjectionMode()==='orthographic'))e.toggleProjectionMode();setFlatView(e.getProjectionMode()==='orthographic');haptics.trigger('light');return;}
   case'camera.faceSheet':need(action).faceActiveSheetView();setView('sheet');haptics.trigger('light');return;
   case'camera.snapView':{
    const e=need(action);
    const next=String(value) as Exclude<PerfectViewType,null>;
    if(!VIEWS.includes(next))throw new Error(`CameraBookPanel: invalid camera view "${next}".`);
    // Owner 2026-11-21 ('reset orbit to drawing plane', 'do it like the concept'): every view tile also turns around the sheet's middle again.
    orbitAroundSheet(e);e.snapToView(next);setView(next);haptics.trigger('light');return;
   }
   case'cameraToSelection':{
    need(action);
    const info=getTransformHostCommandInfo('cameraToSelection',host);
    if(!info.enabled){setNotice(info.reason||'Pick a line or model first.');window.setTimeout(()=>setNotice(null),2500);return;}
    runTransformHostCommand('cameraToSelection',host);haptics.trigger('light');return;
   }
   case'camera.reset':need(action).resetCamera(true);setView('isometric');haptics.trigger('medium');return;
   case'view.hideControls':closeSheet();setFocusMode(true);return;
   case'view.navigator.visible':if(!onToggleGizmo)throw new Error('CameraBookPanel: navigator visibility callback is unavailable.');onToggleGizmo();return;
   case'view.groundGrid':if(!onToggleGrid)throw new Error('CameraBookPanel: ground-grid callback is unavailable.');onToggleGrid();return;
   case'view.dropShadow':{const next=Boolean(value);setDropShadow(next);writeDropShadowSetting(next);return;}
   case'view.globalAxis':{const next=Boolean(value);setGlobalAxis(next);setWorldAxesVisible(engine,next);return;}
   default:throw new Error(`Unknown camera action ${action}`);
  }
 };
 return <MenuPanel sheetId="camera" resolved={resolved} trigger="layout-camera" onNavigate={onNavigate}>
  <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={onNavigate}/>
  {notice&&<p className="m-note" role="status">{notice}</p>}
 </MenuPanel>;
}
