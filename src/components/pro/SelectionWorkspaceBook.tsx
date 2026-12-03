import React from 'react';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MenuFrame} from '../menuKit/MenuFrame';
import {MENU_BOOK} from '../menuKit/book';
import {getMenuEdge,getMenuGap} from '../../shell/menuPlace';
import {useDismissibleSurface} from '../../hooks/useDismissibleSurface';
import type {SelectionInfo} from './SelectionActionBar';
import type {TransformTargetScope} from '../../types';
import {runTool,type MoreToolId} from '../studio/panelStore';

export interface SelectionWorkspaceActions {
  onClone:()=>void;
  onDelete:()=>void;
  onDeselect:()=>void;
  onMirror?:(axis:'x'|'y'|'z')=>void;
  onInvert?:()=>void;
  onSelectFilter?:(scope:'auto'|'active_layer'|'selected_strokes'|'model'|'all'|'guide')=>void;
  onSelectAll?:()=>void;
  onCopy?:()=>void;
  onPaste?:()=>void;
  onStamp?:()=>void;
}

interface Props extends SelectionWorkspaceActions {
  isOpen:boolean;
  selection:SelectionInfo;
  onClose:()=>void;
  triggerRef:React.RefObject<HTMLButtonElement|null>;
  selectionFilter?:TransformTargetScope;
  clipboardReady?:boolean;
  guideAvailable?:boolean;
  autoSelectAvailable?:boolean;
  stampActive?:boolean;
  mirrorAxes?:Array<'x'|'y'|'z'>;
}

export const SelectionWorkspaceBook:React.FC<Props>=({
  isOpen,selection,onClose,triggerRef,selectionFilter='all',clipboardReady=false,guideAvailable=false,autoSelectAvailable=false,stampActive=false,mirrorAxes=['x'],
  onClone,onDelete,onDeselect,onMirror,onInvert,onSelectFilter,onSelectAll,onCopy,onPaste,onStamp,
})=>{
  const ref=React.useRef<HTMLElement>(null);
  const kind=selection.type==='stroke'?'lines':selection.type==='model'?'model':'none';
  const stateId=kind==='lines'?'selection-workspace-lines':kind==='model'?'selection-workspace-model':'selection-workspace-empty';
  const resolved=MENU_BOOK.getState(stateId,{
    'selection.summary':selection.name,
    'selection.kind':kind,
    'selection.hasSelection':kind!=='none',
    'selection-summary':selection.name,
    'selection-kind':kind,
    'selection-ready':kind!=='none',
    'selection-filter':selectionFilter==='active_layer'?'active_layer':selectionFilter==='selected_strokes'?'selected_strokes':selectionFilter==='model'?'model':selectionFilter==='all'?'all':'auto',
    'guide-available':guideAvailable,
    'selection.clipboardState':clipboardReady?'ready':'empty',
    'clipboard-state':clipboardReady?'ready':'empty',
  }) as ResolvedBookMenu|null;
  if(!resolved)throw new Error(`SelectionWorkspaceBook: missing state "${stateId}".`);
  React.useLayoutEffect(()=>{
    if(!isOpen)return;
    const panel=ref.current,trigger=triggerRef.current;
    if(!panel||!trigger)return;
    const place=()=>{
      // The strip is not a toolbar box, so the panel sits straight above it, centred, inside the screen.
      const edge=getMenuEdge(),gap=getMenuGap(),t=trigger.closest('[data-selection-action-bar]')?.getBoundingClientRect()??trigger.getBoundingClientRect();
      const maxWidth=innerWidth-2*edge,width=Math.min(panel.offsetWidth||320,maxWidth);
      // Owner 2026-11-19: the strip now sits in the top bar, so the menu opens below it when there is more room there.
      const below=innerHeight-t.bottom>t.top;
      const maxHeight=Math.max(120,below?innerHeight-t.bottom-gap-edge:t.top-gap-edge),height=Math.min(panel.scrollHeight,maxHeight);
      panel.style.setProperty('--zd-menu-left',`${Math.max(edge,Math.min(t.left+t.width/2-width/2,innerWidth-edge-width))}px`);
      panel.style.setProperty('--zd-menu-top',`${below?Math.round(t.bottom+gap):Math.max(edge,t.top-gap-height)}px`);
      panel.style.setProperty('--zd-menu-max-height',`${maxHeight}px`);
      panel.style.setProperty('--zd-menu-max-width',`${maxWidth}px`);
      panel.dataset.menuPlaced=below?'bottom':'top';
    };
    place();
    const observer=new ResizeObserver(place);observer.observe(panel);observer.observe(trigger);
    window.addEventListener('resize',place);document.addEventListener('scroll',place,true);
    return()=>{observer.disconnect();window.removeEventListener('resize',place);document.removeEventListener('scroll',place,true);panel.removeAttribute('data-menu-placed');};
  },[isOpen,triggerRef]);
  useDismissibleSurface({isOpen,onClose,surfaceRef:ref,triggerRef,ignoreSelector:'[data-keep-panels],[data-selection-action-bar]'});

  // The first four notes only carry state for the book's conditions; the summary line above already shows the name.
  const stateNotes=['selection-summary','selection-kind','selection-ready','clipboard-state'];
  const items:BookMenuItem[]=resolved.items.filter(item=>!stateNotes.includes(item.id)).map(item=>{
    if(item.id==='selection-filter')return {...item,disabled:!onSelectFilter,choices:item.choices.map((choice:Record<string,any>)=>choice.value==='auto'?{...choice,disabled:!autoSelectAvailable}:choice)};
    if(item.id==='selection-guide-filter')return {...item,disabled:!onSelectFilter||!guideAvailable};
    if(item.id==='line-edits')return item;
    if(item.id==='select-all')return {...item,disabled:!onSelectAll};
    if(item.id==='invert-selection')return {...item,disabled:!onInvert};
    if(item.id==='copy-selection')return {...item,disabled:!onCopy};
    if(item.id==='paste-selection')return {...item,disabled:!onPaste||!clipboardReady};
    if(item.id==='duplicate-selection')return {...item,disabled:!onClone};
    if(item.id==='mirror-copy')return {...item,choices:item.choices.map((choice:Record<string,any>)=>({...choice,disabled:!onMirror||!mirrorAxes.includes(choice.value)}))};
    if(item.id==='stamp-selection')return {...item,words:stampActive?'Done stamping':item.words,disabled:!onStamp};
    if(item.id==='delete-selection')return {...item,disabled:!onDelete};
    if(item.id==='deselect-all')return {...item,disabled:!onDeselect};
    return item;
  });
  const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
    switch(action){
      case'selection.filter':if(value==='guide'&&!guideAvailable)throw new Error('SelectionWorkspaceBook: guide selection is unavailable.');onSelectFilter?.(value as 'auto'|'active_layer'|'selected_strokes'|'model'|'all'|'guide');return;
      case'selection.selectAll':if(!onSelectAll)throw new Error('SelectionWorkspaceBook: select-all handler unavailable.');onSelectAll();return;
      case'selection.invert':if(!onInvert)throw new Error('SelectionWorkspaceBook: invert handler unavailable.');onInvert();return;
      case'selection.copy':if(!onCopy)throw new Error('SelectionWorkspaceBook: copy handler unavailable.');onCopy();return;
      case'selection.paste':if(!onPaste)throw new Error('SelectionWorkspaceBook: paste handler unavailable.');onPaste();return;
      case'selection.duplicate':onClone();return;
      case'selection.mirrorCopy':if((value!=='x'&&value!=='y'&&value!=='z')||!onMirror||!mirrorAxes.includes(value))throw new Error(`SelectionWorkspaceBook: mirror-copy axis "${String(value)}" is unavailable.`);onMirror(value);return;
      case'selection.stamp':if(!onStamp)throw new Error('SelectionWorkspaceBook: Stamp handler unavailable.');onStamp();onClose();return;
      case'selection.delete':onDelete();return;
      case'selection.deselectAll':onDeselect();return;
      default:throw new Error(`SelectionWorkspaceBook: unexpected action "${action}" at ${item.bookId}.`);
    }
  };
  const onNavigate=(go:string,item:BookMenuItem)=>{
    const tool=go==='edit-push-pull'?'liquify':go==='edit-smooth-lines'?'smooth':go==='edit-bend-path'?'guides':null;
    if(!tool)throw new Error(`SelectionWorkspaceBook: unexpected navigation "${go}" at ${item.bookId}.`);
    runTool(tool as MoreToolId);onClose();
  };
  if(!isOpen)return null;
  return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="selection-workspace"
    bookValues={resolved.values} title="Selection" icon="select" surface="menu" onClose={onClose}
    style={{position:'fixed',inset:'auto',left:'var(--zd-menu-left)',top:'var(--zd-menu-top)',maxHeight:'var(--zd-menu-max-height)',maxWidth:'var(--zd-menu-max-width)',margin:0,zIndex:60}}>
    <p className="m-note">{selection.name}</p>
    <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={onNavigate}/>
  </MenuFrame>;
};
