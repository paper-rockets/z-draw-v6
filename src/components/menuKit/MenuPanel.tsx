import React from 'react';
import {MenuFrame} from './MenuFrame';
import type {ResolvedBookMenu} from './BookMenuItems';
import {useMenuPlace} from '../../shell/menuPlace';
import {useDismissibleSurface} from '../../hooks/useDismissibleSurface';
import {closeSheet,useOpenSheet,type SheetId} from '../studio/panelStore';

/** Existing panel lifecycle, shared book content and kit frame. Placement is refined in Phase 6. */
export function MenuPanel({sheetId,resolved,trigger='top-project',onNavigate,children,dismissOnOutside=true}:{
 sheetId:Exclude<SheetId,null>;resolved:ResolvedBookMenu;trigger?:string;
 onNavigate?:(go:string)=>void;children:React.ReactNode;
 dismissOnOutside?:boolean;
}){
 const open=useOpenSheet()===sheetId,ref=React.useRef<HTMLElement>(null);
 useMenuPlace(ref,open,trigger);
 useDismissibleSurface({isOpen:open,onClose:closeSheet,surfaceRef:ref,
  ignoreSelector:dismissOnOutside?'[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels]':'body'});
 if(!open)return null;
 return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId={'panel-'+sheetId}
    sheetId={sheetId} bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
  className={resolved.width==='wide'?'m-wide':undefined} onClose={closeSheet}
  onBack={resolved.back&&onNavigate?()=>onNavigate(resolved.back):undefined}>
  {children}
 </MenuFrame>;
}
