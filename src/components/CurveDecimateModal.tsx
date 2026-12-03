import React from 'react';
import type {StudioEngine} from '../core/studioEngine';
import type {NumpadTarget} from '../types';
import {haptics} from '../utils/haptics';
import {MenuFrame} from './menuKit/MenuFrame';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from './menuKit/BookMenuItems';
import {MENU_BOOK} from './menuKit/book';
import {useMenuPlace} from '../shell/menuPlace';
import {useDismissibleSurface} from '../hooks/useDismissibleSurface';

interface CurveDecimateModalProps {
 isOpen:boolean;
 onClose:()=>void;
 engine?:StudioEngine|null;
 onApplyDecimation?:(epsilon:number,preserveTopology:boolean)=>void;
 /** Kept for existing callers; direct numeric entry now stays inline in millimetres. */
 onOpenNumpad?:(target:NumpadTarget)=>void;
 theme?:'light'|'dark';
 onResolvedChange?:(resolved:ResolvedBookMenu)=>void;
}

const initialMenu=MENU_BOOK.getState('edit-smooth-lines');
if(!initialMenu)throw new Error('CurveDecimateModal: menu book state "edit-smooth-lines" is missing.');

export const CurveDecimateModal:React.FC<CurveDecimateModalProps>=({isOpen,onClose,engine=null,onApplyDecimation,onResolvedChange})=>{
 const ref=React.useRef<HTMLElement>(null);
 const [toleranceMm,setToleranceMm]=React.useState(6);
 const [scope,setScope]=React.useState<'layer'|'all'>('layer');
 const [lastStats,setLastStats]=React.useState<{before:number;after:number}|null>(null);
 const resolved=React.useMemo<ResolvedBookMenu|null>(()=>MENU_BOOK.getState('edit-smooth-lines',{
  'lines-to-smooth':scope,
  'smoothing-distance':String(toleranceMm),
 }),[scope,toleranceMm]);
 if(!resolved)throw new Error('CurveDecimateModal: menu book state "edit-smooth-lines" is missing.');
 React.useEffect(()=>{onResolvedChange?.(resolved);},[onResolvedChange,resolved]);
 useMenuPlace(ref,isOpen);
 useDismissibleSurface({isOpen,onClose,surfaceRef:ref,ignoreSelector:'[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]'});

 const apply=()=>{
  haptics.trigger('medium');
  const toleranceMetres=toleranceMm/1000;
  if(onApplyDecimation){onApplyDecimation(toleranceMetres,scope==='layer');return;}
  if(!engine)return;
  setLastStats(engine.decimateCurves(toleranceMetres,scope));
 };
 const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
  switch(action){
   case'lines.smooth.scope':setScope(value==='all'?'all':'layer');setLastStats(null);return;
   case'lines.smooth.distance':{
    const mm=Number(value);if(!Number.isFinite(mm))throw new Error('CurveDecimateModal: smoothing distance must be a number in millimetres.');
    setToleranceMm(mm);setLastStats(null);return;
   }
   case'lines.smooth.apply':apply();return;
   case'lines.smooth.cancel':onClose();return;
   default:throw new Error(`CurveDecimateModal: no Smooth Lines action handler for "${action}" (${item.bookId}).`);
  }
 };
 const items=resolved.items.map(item=>item.id==='smooth-apply'?{...item,disabled:!engine&&!onApplyDecimation}:item);
 if(!isOpen)return null;
 return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="panel-smooth-lines"
  bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
  className={resolved.width==='wide'?'m-wide':undefined} onClose={onClose}>
  <BookMenuItems items={items} resolved={resolved} onAction={onAction}
   onNavigate={go=>{throw new Error(`CurveDecimateModal: unexpected Smooth Lines navigation "${go}".`);}}
   />
  {lastStats&&<p className="m-note" role="status">{lastStats.before} → {lastStats.after} points · {Math.round((lastStats.before-lastStats.after)/Math.max(1,lastStats.before)*100)}% fewer</p>}
 </MenuFrame>;
};
