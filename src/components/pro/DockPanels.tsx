import React from 'react';
import type {ActiveGuideReference,BrushSettings,ToolType,TransformTargetScope} from '../../types';
import type {StudioEngine} from '../../core/studioEngine';
import {BrushBookPanel} from './BrushBookPanel';
import {BrushSizeBookPanel} from './BrushSizeBookPanel';
import {BrushOpacityBookPanel} from './BrushOpacityBookPanel';
export interface DockPanelsProps {
 tool?:ToolType;setTool?:(tool:ToolType)=>void;
 settings:BrushSettings;setBrushSettings?:React.Dispatch<React.SetStateAction<BrushSettings>>;
 activeGuide?:ActiveGuideReference|null;targetScope?:TransformTargetScope;
 onSelectTargetScope?:(scope:TransformTargetScope)=>void;
 fingerDraw?:boolean;onToggleFingerDraw?:(value:boolean)=>void;isStylusDetected?:boolean;
 engine?:StudioEngine|null;
}
/** Shared Brush and reachable Brush size popup. D24 retires the test-only side panels. */
export const DockPanels:React.FC<DockPanelsProps>=({settings,setBrushSettings,setTool,engine})=><>
 <BrushBookPanel settings={settings} setBrushSettings={setBrushSettings} setTool={setTool} engine={engine}/>
 <BrushSizeBookPanel settings={settings} setBrushSettings={setBrushSettings} setTool={setTool}/>
 <BrushOpacityBookPanel settings={settings} setBrushSettings={setBrushSettings}/>
</>;
