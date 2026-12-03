import React from 'react';
import type {NumpadTarget} from '../types';
import type {StudioEngine} from '../core/studioEngine';
import {MenuFrame} from './menuKit/MenuFrame';
import {MENU_BOOK} from './menuKit/book';
import {type ResolvedBookMenu} from './menuKit/BookMenuItems';
import {FormsBookPanel} from './FormsBookPanel';
import {useMenuPlace} from '../shell/menuPlace';
import {useDismissibleSurface} from '../hooks/useDismissibleSurface';

interface ScaffoldingModalProps {
 isOpen:boolean;
 onClose:()=>void;
 onBack?:()=>void;
 engine:StudioEngine|null;
 onOpenNumpad?:(target:NumpadTarget)=>void;
 theme?:'light'|'dark';
}

const initialForms=MENU_BOOK.getState('forms-3d');
if(!initialForms)throw new Error('ScaffoldingModal: menu book state "forms-3d" is missing.');

const ScaffoldingModalBody:React.FC<ScaffoldingModalProps>=({isOpen,onClose,onBack,engine,theme='dark' as const})=>{
 const ref=React.useRef<HTMLElement>(null);
 const [resolved,setResolved]=React.useState<ResolvedBookMenu>(initialForms);
 const reportResolved=React.useCallback((next:ResolvedBookMenu)=>setResolved(next),[]);
 useMenuPlace(ref,isOpen);
 useDismissibleSurface({isOpen,onClose,surfaceRef:ref,ignoreSelector:'[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]'});
 if(!isOpen)return null;
 return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="panel-forms"
  sheetId="create" bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
  className={resolved.width==='wide'?'m-wide':undefined} onClose={onClose} back={Boolean(onBack)} onBack={onBack}>
  <div className="m-content" data-theme={theme}>
   <FormsBookPanel engine={engine} onClose={onClose} onResolvedChange={reportResolved} theme={theme}/>
  </div>
 </MenuFrame>;
};

export const ScaffoldingModal:React.FC<ScaffoldingModalProps>=props=>props.isOpen?<ScaffoldingModalBody {...props}/>:null;
