import React from 'react';
import type {StudioEngine} from '../../core/studioEngine';
import type {BrushSettings,SelectionSummary,ToolType,TransformTargetScope} from '../../types';
import {haptics} from '../../utils/haptics';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';

export interface SelectPanelProps {
 engine:StudioEngine|null;
 tool:ToolType;
 setTool:(tool:ToolType)=>void;
 brushSettings:BrushSettings;
 setBrushSettings:React.Dispatch<React.SetStateAction<BrushSettings>>;
 isGizmoActive:boolean;
 onToggleGizmo:()=>void;
 onOpenNumpad?:any;
 targetScope:TransformTargetScope;
 onSelectTargetScope:(scope:TransformTargetScope)=>void;
 theme?:'light'|'dark';
 selectionMode?:'pointer'|'lasso'|'unpick';
 onSelectSelectionMode?:(mode:'pointer'|'lasso'|'unpick')=>void;
 transformMode?:'move'|'rotate'|'look'|'scale';
 onSelectTransformMode?:(mode:'move'|'rotate'|'look'|'scale')=>void;
 autoSelect?:boolean;
 onSetAutoSelect?:(next:boolean)=>void;
 keepModelsOnGround?:boolean;
 onSetKeepModelsOnGround?:(next:boolean)=>void;
 missFeedback?:boolean;
 onResolvedChange?:(resolved:ResolvedBookMenu)=>void;
}

export const SelectPanel:React.FC<SelectPanelProps>=({
 engine,tool,setTool,targetScope,selectionMode='pointer',onSelectSelectionMode,missFeedback:missProp=false,onResolvedChange,
})=>{
 const [missEvent,setMissEvent]=React.useState(false);
 React.useEffect(()=>{
  let timer=0;
  const onMiss=()=>{setMissEvent(true);window.clearTimeout(timer);timer=window.setTimeout(()=>setMissEvent(false),2500);};
  window.addEventListener('STUDIO_SELECT_MISS',onMiss);
  return()=>{window.removeEventListener('STUDIO_SELECT_MISS',onMiss);window.clearTimeout(timer);};
 },[]);
 const missFeedback=missProp||missEvent;
 const [summary,setSummary]=React.useState<SelectionSummary|null>(null);
 React.useEffect(()=>{
  if(!engine){setSummary(null);return;}
  let lastRevision=-1;
  const refresh=()=>{lastRevision=engine.getSelectionRevision();setSummary(engine.getSelectionSummary(targetScope));};
  refresh();
  const poll=window.setInterval(()=>{if(engine.getSelectionRevision()!==lastRevision)refresh();},300);
  window.addEventListener('STUDIO_SELECTION_TARGET_CHANGED',refresh);
  return()=>{window.clearInterval(poll);window.removeEventListener('STUDIO_SELECTION_TARGET_CHANGED',refresh);};
 },[engine,targetScope]);

 const modeValue=selectionMode==='pointer'?'tap':selectionMode==='lasso'?'lasso':'unpick';
 const stateId=missFeedback?'select-miss-feedback':summary&&!summary.isEmpty?'select-picked-line':'select-more-closed';
 const resolved=React.useMemo<ResolvedBookMenu|null>(()=>MENU_BOOK.getState(stateId,{
  'selection-mode':modeValue,
  'miss-feedback':missFeedback,
 }),[stateId,modeValue,missFeedback]);
 if(!resolved)throw new Error(`SelectPanel: menu book state "${stateId}" is missing.`);
 React.useEffect(()=>{onResolvedChange?.(resolved);},[onResolvedChange,resolved]);

 const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
  if(action!=='selection.mode')throw new Error(`SelectPanel: no Select menu handler for "${action}" (${item.bookId}).`);
  const next=value==='lasso'?'lasso':value==='unpick'?'unpick':'pointer';
  haptics.trigger('light');
  onSelectSelectionMode?.(next);
  if(tool!=='select')setTool('select');
 };

 return <div className="m-content" data-testid="select-panel"><BookMenuItems items={resolved.items} resolved={resolved}
  onAction={onAction} onNavigate={go=>{throw new Error(`SelectPanel: unexpected Select navigation "${go}".`);}}/></div>;
};
