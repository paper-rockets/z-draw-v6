import React from 'react';
import type {BentGuideConfig,NumpadTarget} from '../types';
import type {StudioEngine} from '../core/studioEngine';
import {MenuFrame} from './menuKit/MenuFrame';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from './menuKit/BookMenuItems';
import {MENU_BOOK} from './menuKit/book';
import {useMenuPlace} from '../shell/menuPlace';
import {useDismissibleSurface} from '../hooks/useDismissibleSurface';

interface BentGuideModalProps {
 isOpen:boolean;
 onClose:()=>void;
 engine:StudioEngine|null;
 /** Kept for existing callers; editable values now stay inline in the menu. */
 onOpenNumpad?:NumpadTarget|((target:NumpadTarget)=>void)|any;
 theme?:'light'|'dark';
 onResolvedChange?:(resolved:ResolvedBookMenu)=>void;
}

const initialMenu=MENU_BOOK.getState('edit-bend-path');
if(!initialMenu)throw new Error('BentGuideModal: menu book state "edit-bend-path" is missing.');

export const BentGuideModal:React.FC<BentGuideModalProps>=({isOpen,onClose,engine,onResolvedChange,theme='dark'})=>{
 const ref=React.useRef<HTMLElement>(null);
 const [pathShape,setPathShape]=React.useState<'wave'|'arch'|'spiral'|'saddle'>('wave');
 const [profile,setProfile]=React.useState<'ribbon'|'arc'|'uchannel'|'pipe'>('ribbon');
 const [widthMetres,setWidthMetres]=React.useState(.35);
 const [tension,setTension]=React.useState(.5);
 const [divisions,setDivisions]=React.useState(64);
 const [twist,setTwist]=React.useState(0);
 const [guides,setGuides]=React.useState<BentGuideConfig[]>(()=>engine?.getBentGuides()||[]);
 const [selectedId,setSelectedId]=React.useState<string|null>(null);
 const selected=guides.find(guide=>guide.id===selectedId);

 const resolved=React.useMemo<ResolvedBookMenu|null>(()=>MENU_BOOK.getState('edit-bend-path',{
  'path-shape':pathShape,
  'cross-section':profile,
  'bend-tightness':Math.round(tension*100),
  'bend-width':Math.round(widthMetres*100),
  'bend-density':divisions,
  'bend-twist':twist,
  selectedGuide:selectedId||'',
  bentGuides:guides.map(guide=>({id:guide.id,words:guide.name,hint:`${guide.profileCurve||'ribbon'}${selectedId===guide.id?' · Selected':''}`,visible:guide.visible})),
 }),[pathShape,profile,widthMetres,tension,divisions,twist,guides,selectedId]);
 if(!resolved)throw new Error('BentGuideModal: menu book state "edit-bend-path" is missing.');
 React.useEffect(()=>{onResolvedChange?.(resolved);},[onResolvedChange,resolved]);
 useMenuPlace(ref,isOpen);
 useDismissibleSurface({isOpen,onClose,surfaceRef:ref,ignoreSelector:'[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]'});

 const refresh=(selectedGuideId?:string|null)=>{
  const next=engine?.getBentGuides()||[];setGuides(next);
  if(selectedGuideId!==undefined)setSelectedId(selectedGuideId);
 };
 const updateSelected=(updates:Partial<BentGuideConfig>)=>{
  if(!engine||!selectedId)return;
  engine.updateBentGuideParameters(selectedId,updates);refresh(selectedId);
 };
 const applyParameters=(guide:BentGuideConfig)=>engine?.updateBentGuideParameters(guide.id,{
  profileCurve:profile,tension,divisions,twist,
 });
 const createFromPreset=()=>{
  if(!engine)return;
  const guide=engine.createPresetBentGuide(pathShape,widthMetres,.55);
  if(!guide)return;
  applyParameters(guide);refresh(guide.id);
 };
 const createFromStroke=()=>{
  if(!engine)return;
  const guide=engine.createBentGuideFromSelectedStroke(widthMetres,.55);
  if(!guide)return;
  applyParameters(guide);refresh(guide.id);
 };

 const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
  switch(action){
   case'lines.bend.pathShape':setPathShape(value as typeof pathShape);return;
   case'lines.bend.profile':{
    const next=value as typeof profile;setProfile(next);updateSelected({profileCurve:next});return;
   }
   case'lines.bend.tightness':{
    const next=Number(value)/100;setTension(next);updateSelected({tension:next});return;
   }
   case'lines.bend.width':{
    const next=Number(value)/100;setWidthMetres(next);updateSelected({width:next});return;
   }
   case'lines.bend.density':{
    const next=Number(value);setDivisions(next);updateSelected({divisions:next});return;
   }
   case'lines.bend.twist':{
    const next=Number(value);setTwist(next);updateSelected({twist:next});return;
   }
   case'lines.bend.create':createFromPreset();return;
   case'lines.bend.fromLastLine':createFromStroke();return;
   case'lines.bend.selectGuide':{
    const guide=guides.find(candidate=>candidate.id===String(value));if(guide)setSelectedId(guide.id);return;
   }
   case'lines.bend.toggleGuideVisibility':
    if(selected&&engine){engine.toggleBentGuideVisibility(selected.id,!selected.visible);refresh(selected.id);}return;
   case'lines.bend.deleteGuide':
    if(selected&&engine){engine.removeBentGuide(selected.id);refresh(null);}return;
   default:throw new Error(`BentGuideModal: no Bend action handler for "${action}" (${item.bookId}).`);
  }
 };

 const items=resolved.items.map(item=>{
  if(item.id==='active-bent-guides')return {...item,dataKey:'bentGuides'};
  const needsEngine=['lines.bend.create','lines.bend.fromLastLine'].includes(item.action);
  const needsSelected=['lines.bend.toggleGuideVisibility','lines.bend.deleteGuide'].includes(item.action);
  const numeric=/^lines\.bend\.(tightness|width|density|twist)$/.test(item.action||'');
  return {...item,expressions:numeric,disabled:(needsEngine&&!engine)||(needsSelected&&!selected)};
 });
 if(!isOpen)return null;
 return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="panel-bend-path"
  bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
  className={resolved.width==='wide'?'m-wide':undefined} onClose={onClose}>
  <div className="m-content" data-theme={theme}>
   <BookMenuItems items={items} resolved={resolved} onAction={onAction}
    onNavigate={go=>{throw new Error(`BentGuideModal: unexpected Bend navigation "${go}".`);}}/>
  </div>
 </MenuFrame>;
};
