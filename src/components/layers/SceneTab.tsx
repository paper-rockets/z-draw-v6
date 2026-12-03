import React from 'react';
import type {StudioEngine} from '../../core/studioEngine';
import type {SkyPresetName} from '../../core/proceduralSky';
import {ADDED_LIGHTS_EVENT} from '../../core/addedLights';
import {MENU_BOOK} from '../menuKit/book';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {useStudioLightControls} from '../useStudioLightControls';
import {haptics} from '../../utils/haptics';

export interface SceneTabProps {
  onResolvedChange?: (resolved: ResolvedBookMenu) => void;
  engine?: StudioEngine | null;
  showGrid?: boolean;
  onToggleGrid?: () => void;
  showPlane?: boolean;
  onTogglePlane?: () => void;
  canvasColor?: string;
  onCanvasColorChange?: (color: string) => void;
  canvasAppearance?: 'grid' | 'paper';
  onCanvasAppearanceChange?: (appearance: 'grid' | 'paper') => void;
  canvasWidth?: number;
  canvasHeight?: number;
  onCanvasSizeChange?: (width: number, height: number) => void;
  canvasTransparency?: number;
  onCanvasTransparencyChange?: (percent: number) => void;
  onOpenIllumination?: () => void;
  activeModelName?: string;
  onOpenModelLibrary?: () => void;
  onOpenImporter?: () => void;
}

/** The Light button's "Studio light" menu (owner 2026-11-17: one light button): the lit ball for the main light,
 *  sky, brightness, clouds, sun height, floor shadow / toon shading and the added lights, from the shared Look book. */
export const SceneTab:React.FC<SceneTabProps>=({engine,onResolvedChange})=>{
 const [,refresh]=React.useReducer((n:number)=>n+1,0);
 const [lightNotice,setLightNotice]=React.useState<string|null>(null);
 const studio=useStudioLightControls(engine??null,true);
 const [selectedLightId,setSelectedLightId]=React.useState<number|null>(null);
 const controller=engine?.lightingController?.addedLights;
 React.useEffect(()=>{
  window.addEventListener(ADDED_LIGHTS_EVENT,refresh);
  return ()=>window.removeEventListener(ADDED_LIGHTS_EVENT,refresh);
 },[]);
 const sky=engine?.getSkySettings();
 const skyEnabled=Boolean(engine?.skyEnabled&&sky&&sky.preset!=='off');
 const lights=controller?.list()??[];
 const selected=lights.find(light=>light.id===selectedLightId);
 const post=engine?.getPostProcessSettings();
 const values={
  floorShadow:engine?.lightingController?.studioLightingState?.shadowFloor??true,
  toonShading:post?.toonShading??false,toonSteps:post?.toonSteps??3,
  ground:engine?.getSkyGroundKind()??'none',skyPreset:skyEnabled?sky!.preset:'off',skyEnabled,
  skyHue:sky?.skyHue??0,skyStrength:sky?.skyStrength??1,skyBrightness:sky?.skyBrightness??1,
  cloudCoverage:skyEnabled&&sky?.enableClouds?sky.cloudCoverage:0,
  cloudsActive:Boolean(skyEnabled&&sky?.enableClouds),cloudSpeed:sky?.cloudSpeed??.02,cloudDirection:sky?.cloudWindAngle??45,
  sunHeight:sky?.sunElevation??30,sunDirection:sky?.sunAzimuth??0,sunBrightness:sky?.sunIntensity??2,
  addedLights:lights.map(light=>({id:String(light.id),words:light.label,value:light.id,hint:light.on?'On':'Off'})),
  hasAddedLights:lights.length>0,selectedAddedLight:Boolean(selected),addedLightOn:selected?.on??false,
  addedLightColor:selected?.color??'#ffffff',addedLightBrightness:selected?.brightness??1,
  addedLightX:selected?.x??0,addedLightY:selected?.y??0,addedLightZ:selected?.z??0,
  intensity:studio.values.intensity,direction:studio.values.direction,
 };
 const state=selected?'look-added-light':skyEnabled?'look-sky-expanded':'look';
 const base=MENU_BOOK.getState(state,values) as ResolvedBookMenu;
 if(!base)throw new Error('Look book state missing: '+state);
 const disable=(item:BookMenuItem):BookMenuItem=>({...item,disabled:!engine||item.disabled,items:item.items?.map(disable)});
 const resolved={...base,items:base.items.map(disable)};
 const signature=JSON.stringify(resolved.values);
 React.useEffect(()=>{onResolvedChange?.(resolved);},[state,signature,onResolvedChange]);
 const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
  if(!engine)throw new Error('Look: engine unavailable.');
  if(studio.onAction(action,value)){refresh();return;} // lit ball, brightness (the studio lamp; with a sky on it is the sun)
  const n=Number(value);
  const updateLight=(patch:Parameters<NonNullable<typeof controller>['update']>[1])=>{
   if(!selected||!controller)throw new Error('Look: select a light first.');
   controller.update(selected.id,patch);
  };
  switch(action){
   case 'look.floor_shadow.toggle':engine.lightingController.setStudioFloorShadow(Boolean(value));break;
   case 'look.toon.toggle':engine.setPostProcessSettings({toonShading:Boolean(value),...(value&&post?.renderMode==='draft'?{renderMode:'render' as const}:{})});break;
   case 'look.toon.steps':engine.setPostProcessSettings({toonSteps:n});break;
   case 'look.ground.set':engine.setSkyGround(value as 'none'|'grass'|'sand');break;
   case 'look.sky.preset':engine.setSkyPreset(value as SkyPresetName);if(value!=='off')engine.setEnableClouds(true);break;
   case 'look.sky.hue':engine.setSkyLook({hue:n});break;
   case 'look.sky.strength':engine.setSkyLook({strength:n});break;
   case 'look.sky.brightness':engine.setSkyLook({brightness:n});break;
   case 'look.sky.clouds':engine.setEnableClouds(n>=.1);if(n>=.1)engine.setCloudCoverage(n);break;
   case 'look.sky.cloud_speed':engine.setCloudSpeed(n);break;
   case 'look.sky.cloud_direction':engine.setCloudWindAngle(n);break;
   case 'look.sun.height':engine.setSunAngles(sky?.sunAzimuth??0,n);break;
   case 'look.sun.direction':engine.setSunAngles(n,sky?.sunElevation??30);break;
   case 'look.sun.brightness':engine.setSunIntensity(n);break;
   case 'look.added_light.add':{
    if(!controller)throw new Error('Look: added lights are unavailable.');
    haptics.trigger('medium');
    const result=controller.add(String(value) as 'bulb'|'spot'|'sun'|'candle');
    if(result.ok)refresh();
    else{setLightNotice(result.reason||'Could not add this light.');window.setTimeout(()=>setLightNotice(null),2400);}
    break;}
   case 'look.added_light.select':setSelectedLightId(n);window.dispatchEvent(new CustomEvent('zd:light-picked',{detail:{id:n}}));break;
   case 'look.added_light.toggle':updateLight({on:Boolean(value)});break;
   case 'look.added_light.colour':updateLight({color:String(value)});break;
   case 'look.added_light.brightness':updateLight({brightness:n});break;
   case 'look.added_light.x':updateLight({x:n});break;
   case 'look.added_light.y':updateLight({y:n});break;
   case 'look.added_light.z':updateLight({z:n});break;
   case 'look.added_light.delete':if(selected&&controller){controller.remove(selected.id);setSelectedLightId(null);}break;
   default:throw new Error('Look: unhandled action '+action+' at '+item.bookId);
  }
  engine.markDirty();
  if(action.startsWith('look.sky.')||action.startsWith('look.sun.'))studio.sync(); // with a sky on, the sun is the studio lamp
  refresh();
 };
 const renderWidget=(item:BookMenuItem)=>{
  if(item.widget!=='light-direction')throw new Error(`Look: unsupported widget "${item.widget}".`);
  return studio.renderLightBall(item);
 };
 return <div className="m-content"><BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction}
  onNavigate={go=>{throw new Error('Look has no navigation target: '+go);}} renderWidget={renderWidget}/>{lightNotice&&<p className="m-note" role="status">{lightNotice}</p>}</div>;
};
