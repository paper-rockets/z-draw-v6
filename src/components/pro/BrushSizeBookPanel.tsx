import React from 'react';
import type {BrushSettings,ToolType} from '../../types';
import {MENU_BOOK} from '../menuKit/book';
import {MenuPanel} from '../menuKit/MenuPanel';
import {BookMenuItems,type BookMenuItem} from '../menuKit/BookMenuItems';
import {displayBrushSize,worldSizeFromDisplay} from '../../shell/brushSize';
export function BrushSizeBookPanel({settings,setBrushSettings,setTool}:{settings:BrushSettings;setBrushSettings?:React.Dispatch<React.SetStateAction<BrushSettings>>;setTool?:(tool:ToolType)=>void}){
 // Owner 2026-11-14: the same whole number 1 to 100 as the button on the bar (it showed 80.162 mm before).
 const size=displayBrushSize(settings);
 const resolved=MENU_BOOK.getState('brush-size-popup',{size,rocketShape:Boolean(settings.rocketShape),sizePreset:String(size)});
 if(!resolved)throw new Error('Brush size book state is missing');
 const items=resolved.items.map((item:BookMenuItem)=>({...item,min:1,max:100,step:1,unit:'',disabled:!setBrushSettings}));
 const onAction=(action:string,value:unknown)=>{
  if(!setBrushSettings)throw new Error('Brush size callback unavailable');
  if(action!=='brush.size'&&action!=='brush.size.preset')throw new Error(`Unknown brush size action ${action}`);
  const shown=Number(value);if(!Number.isFinite(shown))throw new Error('Invalid brush size');
  setBrushSettings(previous=>({...previous,size:worldSizeFromDisplay(shown,previous)}));setTool?.('brush');
 };
 return <MenuPanel sheetId="size" resolved={resolved} trigger="layout-brushsize">
  <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={go=>{throw new Error(`Unexpected Brush size destination ${go}`);}}/>
 </MenuPanel>;
}
