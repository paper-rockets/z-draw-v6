import React from 'react';
import type {BrushSettings} from '../../types';
import {MENU_BOOK} from '../menuKit/book';
import {MenuPanel} from '../menuKit/MenuPanel';
import {BookMenuItems,type BookMenuItem} from '../menuKit/BookMenuItems';
/** Owner 2026-11-13 (option B): the Opacity button on the bar shows the number; tapping it opens this one-slider menu beside it, like Brush size. */
export function BrushOpacityBookPanel({settings,setBrushSettings}:{settings:BrushSettings;setBrushSettings?:React.Dispatch<React.SetStateAction<BrushSettings>>}){
 const opacity=Math.round((settings.opacity??1)*100);
 const resolved=MENU_BOOK.getState('brush-opacity-popup',{opacity});
 if(!resolved)throw new Error('Brush opacity book state is missing');
 const items=resolved.items.map((item:BookMenuItem)=>({...item,disabled:!setBrushSettings}));
 const onAction=(action:string,value:unknown)=>{
  if(!setBrushSettings)throw new Error('Brush opacity callback unavailable');
  if(action!=='brush.opacity')throw new Error(`Unknown brush opacity action ${action}`);
  const pct=Number(value);if(!Number.isFinite(pct))throw new Error('Invalid brush opacity');
  setBrushSettings(previous=>({...previous,opacity:Math.max(5,Math.min(100,pct))/100}));
 };
 return <MenuPanel sheetId="opacity" resolved={resolved} trigger="layout-opacity">
  <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={go=>{throw new Error(`Unexpected Opacity destination ${go}`);}}/>
 </MenuPanel>;
}
