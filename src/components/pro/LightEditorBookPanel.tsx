import React from 'react';
import * as THREE from 'three';
import type {StudioEngine} from '../../core/studioEngine';
import {ADDED_LIGHTS_EVENT,type AddedLightInfo} from '../../core/addedLights';
import {MENU_BOOK} from '../menuKit/book';
import {MenuFrame} from '../menuKit/MenuFrame';
import {BookMenuItems,type BookMenuItem} from '../menuKit/BookMenuItems';

/** Fired by the viewport when a light's dot is tapped (not dragged). detail = { id }. */
export const LIGHT_PICKED_EVENT='zd:light-picked';

// The sliders show whole numbers 1 to 100 (owner 2026-11-14); the engine keeps brightness 0.1 to 3 and size / scale 0.3 to 3.
const toPct=(value:number,min:number,max:number)=>Math.max(1,Math.min(100,Math.round((value-min)/(max-min)*99+1)));
const fromPct=(pct:number,min:number,max:number)=>min+(Math.max(1,Math.min(100,pct))-1)/99*(max-min);
const PANEL_WIDTH=300;

/** Owner 2026-11-14 ("Need editor"): tap a light's dot in the scene and this small menu opens beside it:
 *  on/off, colour, intensity, size, scale (how far it spreads) and delete. Dragging the dot still moves the light. */
export function LightEditorBookPanel({getEngine}:{getEngine:()=>StudioEngine|null|undefined}){
 const [id,setId]=React.useState<number|null>(null);
 const [,setTick]=React.useState(0);
 const [pos,setPos]=React.useState<{left:number;top:number}>({left:8,top:80});
 const [armed,setArmed]=React.useState(false);
 const [note,setNote]=React.useState<string|null>(null);
 // Aim mode (owner 2026-11-14): after 'Aim at a point' the next tap in the scene sets where the spotlight / sun points.
 const [aiming,setAiming]=React.useState(false);
 React.useEffect(()=>{setAiming(false);},[id]);
 const ref=React.useRef<HTMLElement|null>(null);
 // The tap that opens the menu also sends a click a moment later; the menu ignores touches for 400 ms so that click cannot press a button (it deleted the light once).
 React.useEffect(()=>{setArmed(false);if(id===null)return;const timer=window.setTimeout(()=>setArmed(true),400);return()=>window.clearTimeout(timer);},[id]);
 React.useEffect(()=>{
  const onPicked=(event:Event)=>{const detail=(event as CustomEvent<{id:number}>).detail;if(detail&&typeof detail.id==='number')setId(detail.id);};
  const onChange=()=>setTick(t=>t+1);
  window.addEventListener(LIGHT_PICKED_EVENT,onPicked);window.addEventListener(ADDED_LIGHTS_EVENT,onChange);
  return()=>{window.removeEventListener(LIGHT_PICKED_EVENT,onPicked);window.removeEventListener(ADDED_LIGHTS_EVENT,onChange);};
 },[]);
 const engine=getEngine();
 const controller=engine?.lightingController?.addedLights;
 const info:AddedLightInfo|undefined=id===null?undefined:controller?.list().find(l=>l.id===id);
 // The light was deleted somewhere else: close.
 React.useEffect(()=>{if(id!==null&&controller&&!info)setId(null);});
  // The light being edited shows its bulb and aim arrow even when its bulb is hidden.
 React.useEffect(()=>{
  const lights=getEngine()?.lightingController?.addedLights;
  lights?.setEditing(id);
  return()=>{lights?.setEditing(null);};
 },[id,getEngine]);
 // The menu keeps its own place (owner 2026-11-14: it must not move when the light is moved): it opens beside the dot once, then stays.
 const getEngineRef=React.useRef(getEngine);getEngineRef.current=getEngine;
 const placeMenu=React.useCallback(()=>{
  const eng=getEngineRef.current();const light=id===null?undefined:eng?.lightingController?.addedLights.list().find(l=>l.id===id);
  const canvas=(eng as unknown as {renderer?:{domElement?:HTMLCanvasElement}})?.renderer?.domElement??document.querySelector('canvas');
  if(!eng||!light||!canvas)return;
  const rect=canvas.getBoundingClientRect();
  const v=new THREE.Vector3(light.x,light.y,light.z).project(eng.camera);
  const dotX=rect.left+(v.x+1)/2*rect.width,dotY=rect.top+(1-v.y)/2*rect.height;
  const width=Math.min(PANEL_WIDTH,innerWidth-16),height=ref.current?.getBoundingClientRect().height??300;
  const left=Math.round(Math.max(8,Math.min(innerWidth-width-8,dotX<innerWidth/2?dotX+110:dotX-110-width)));
  const top=Math.round(Math.max(8,Math.min(innerHeight-height-8,dotY-height/2)));
  setPos(prev=>prev.left===left&&prev.top===top?prev:{left,top});
 },[id]);
 React.useLayoutEffect(()=>{placeMenu();},[id,placeMenu]);
 // The menu keeps its own place but can never leave the screen: it is clamped on every draw to the visible area
 // (the real visible area, which on a phone is the visual viewport, not always the page size).
 const [box,setBox]=React.useState<{w:number;h:number}>({w:PANEL_WIDTH,h:300});
 const [view,setView]=React.useState(0);
 // What the measured corner positions say after drawing: if any edge is still outside the visible area (page zoom, phone scaling), push the menu back in.
 const [nudge,setNudge]=React.useState({x:0,y:0});
 React.useEffect(()=>{setNudge({x:0,y:0});},[id]);
 React.useLayoutEffect(()=>{
  const rc=ref.current?.getBoundingClientRect();if(!rc||id===null)return;
  const vv=window.visualViewport;
  const l=vv?vv.offsetLeft:0,t=vv?vv.offsetTop:0,w=Math.min(vv?vv.width:innerWidth,innerWidth),h=Math.min(vv?vv.height:innerHeight,innerHeight);
  const dx=rc.right>l+w-8?(l+w-8)-rc.right:rc.left<l+8?(l+8)-rc.left:0;
  const dy=rc.bottom>t+h-8?(t+h-8)-rc.bottom:rc.top<t+8?(t+8)-rc.top:0;
  if(Math.abs(dx)>1||Math.abs(dy)>1)setNudge(n=>({x:n.x+dx,y:n.y+dy}));
 });
 React.useEffect(()=>{
  const node=ref.current;
  const measure=()=>{const r=ref.current?.getBoundingClientRect();if(r)setBox(prev=>Math.abs(prev.h-r.height)<1&&Math.abs(prev.w-r.width)<1?prev:{w:r.width,h:r.height});};
  const bump=()=>setView(v=>v+1);
  const watcher=node&&typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
  if(node&&watcher)watcher.observe(node);
  measure();
  window.addEventListener('resize',bump);window.visualViewport?.addEventListener('resize',bump);window.visualViewport?.addEventListener('scroll',bump);
  return()=>{watcher?.disconnect();window.removeEventListener('resize',bump);window.visualViewport?.removeEventListener('resize',bump);window.visualViewport?.removeEventListener('scroll',bump);};
 });
 void view;
 if(id===null||!info||!controller)return null;
 const resolved=MENU_BOOK.getState('light-editor-popup',{on:info.on,color:info.color,intensity:toPct(info.brightness,0.1,3),size:toPct(info.size,0.3,3),scale:toPct(info.scale,0.3,3),hasSpread:info.type!=='sun',hasAim:info.type==='spot'||info.type==='sun',bulb:info.bulb,aimTurn:toPct(info.aimTurn,0,360),aimTilt:toPct(info.aimTilt,0,150),softness:toPct(info.softness,0,1),diffuse:toPct(info.diffuse,0,1),glow:toPct(info.glow,0,2),floor:toPct(info.floor,0,2)});
 if(!resolved)throw new Error('Light editor book state is missing');
 const vv=window.visualViewport;
 const vL=vv?vv.offsetLeft:0,vT=vv?vv.offsetTop:0,vW=vv?vv.width:innerWidth,vH=vv?vv.height:innerHeight;
 const fit={left:Math.round(Math.max(vL+8,Math.min(vL+vW-box.w-8,pos.left))),top:Math.round(Math.max(vT+8,Math.min(vT+vH-box.h-8,pos.top))),maxH:vH-16};
 const items=resolved.items.map((item:BookMenuItem)=>({...item}));
 const onAction=(action:string,value:unknown)=>{
  switch(action){
   case 'light.on':controller.update(info.id,{on:Boolean(value)});break;
   case 'light.colour':if(/^#[0-9a-f]{6}$/i.test(String(value)))controller.update(info.id,{color:String(value)});break;
   case 'light.intensity':controller.update(info.id,{brightness:fromPct(Number(value),0.1,3)});break;
   case 'light.size':controller.update(info.id,{size:fromPct(Number(value),0.3,3)});break;
   case 'light.scale':controller.update(info.id,{scale:fromPct(Number(value),0.3,3)});break;
   case 'light.bulb':controller.update(info.id,{bulb:Boolean(value)});break;
   case 'light.aimTurn':controller.update(info.id,{aimTurn:fromPct(Number(value),0,360)});break;
   case 'light.aimTilt':controller.update(info.id,{aimTilt:fromPct(Number(value),0,150)});break;
   case 'light.softness':controller.update(info.id,{softness:fromPct(Number(value),0,1)});break;
   case 'light.diffuse':controller.update(info.id,{diffuse:fromPct(Number(value),0,1)});break;
   case 'light.glow':controller.update(info.id,{glow:fromPct(Number(value),0,2)});break;
   case 'light.floor':controller.update(info.id,{floor:fromPct(Number(value),0,2)});break;
   case 'light.copy':{const made=controller.duplicate(info.id);if(made.ok&&made.id!==undefined)setId(made.id);else{setNote(made.reason||'Could not copy the light.');window.setTimeout(()=>setNote(null),3000);}break;}
   case 'light.aimAt':setAiming(true);break;
   case 'light.delete':controller.remove(info.id);setId(null);break;
   default:throw new Error(`Unknown light editor action ${action}`);
  }
 };
 const aimTap=(event:React.PointerEvent<HTMLDivElement>)=>{
  event.stopPropagation();event.preventDefault();
  const eng=getEngine();if(!eng)return;
  const canvas=(eng as unknown as {renderer?:{domElement?:HTMLCanvasElement}})?.renderer?.domElement??document.querySelector('canvas');
  if(!canvas)return;
  const rc=canvas.getBoundingClientRect();
  const ndc=new THREE.Vector2(((event.clientX-rc.left)/rc.width)*2-1,-(((event.clientY-rc.top)/rc.height)*2-1));
  const ray=new THREE.Raycaster();ray.setFromCamera(ndc,eng.camera);
  const isLightPart=(o:THREE.Object3D|null)=>{for(let n=o;n;n=n.parent)if(n.name.startsWith('AddedLight'))return true;return false;};
  const hits=ray.intersectObjects(eng.scene.children,true).filter(h=>(h.object as THREE.Mesh).isMesh&&h.object.visible&&!isLightPart(h.object));
  const target=new THREE.Vector3();
  if(hits.length)target.copy(hits[0].point);
  else if(!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),target)){setAiming(false);return;}
  const dir=target.sub(new THREE.Vector3(info.x,info.y,info.z));
  if(dir.lengthSq()>1e-6){
   dir.normalize();
   const tilt=THREE.MathUtils.radToDeg(Math.acos(Math.max(-1,Math.min(1,-dir.y))));
   let turn=THREE.MathUtils.radToDeg(Math.atan2(dir.x,dir.z));if(turn<0)turn+=360;
   controller.update(info.id,{aimTilt:Math.min(150,tilt),aimTurn:turn});
  }
  setAiming(false);
 };
 return <>
  {aiming&&<div data-testid="light-aim-catcher" style={{position:'fixed',inset:0,zIndex:68,pointerEvents:'auto',touchAction:'none',cursor:'crosshair'}} onPointerDown={e=>{e.stopPropagation();e.preventDefault();}} onPointerUp={aimTap}/>}
  {aiming&&<div role="status" style={{position:'fixed',left:0,right:0,bottom:24,zIndex:71,textAlign:'center',pointerEvents:'none'}}><span style={{background:'#2b2b2b',color:'#fff',padding:'10px 16px',borderRadius:12,fontSize:16}}>Tap where the light should point</span></div>}
  <LightMoveGizmo getEngine={getEngine} id={info.id}/>
  <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="panel-light" bookValues={resolved.values} title={info.label} icon={resolved.icon}
  surface={resolved.surface} onClose={()=>setId(null)}
  style={{position:'fixed',left:fit.left+nudge.x,top:fit.top+nudge.y,width:Math.min(PANEL_WIDTH,innerWidth-16),maxHeight:fit.maxH,zIndex:70,pointerEvents:armed?undefined:'none'}}>
  <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={go=>{throw new Error(`Unexpected light editor destination ${go}`);}}/>
  {note&&<div role="status" style={{fontSize:13,padding:'6px 4px',opacity:.85}}>{note}</div>}
 </MenuFrame>
 </>;
}

type Axis='x'|'y'|'z';
const AXES:{axis:Axis;vec:[number,number,number];colour:string}[]=[
 {axis:'x',vec:[1,0,0],colour:'#e0524a'},{axis:'y',vec:[0,1,0],colour:'#3fa34d'},{axis:'z',vec:[0,0,1],colour:'#3b7ddd'},
];

/** Three small arrows on the light being edited (red left/right, green up/down, blue near/far): drag one to move the light along that line.
 *  The arrows follow the light as the camera moves; the menu does not. */
function LightMoveGizmo({getEngine,id}:{getEngine:()=>StudioEngine|null|undefined;id:number}){
 const [,setFrame]=React.useState(0);
 const aimDrag=React.useRef<{plane:THREE.Plane}|null>(null);
 const drag=React.useRef<{axis:Axis;startX:number;startY:number;origin:number;dirX:number;dirY:number;perUnit:number}|null>(null);
 React.useEffect(()=>{let raf=0;const loop=()=>{setFrame(f=>(f+1)%1000000);raf=requestAnimationFrame(loop);};loop();return()=>cancelAnimationFrame(raf);},[]);
 const eng=getEngine();
 const lights=eng?.lightingController?.addedLights;
 const light=lights?.list().find(l=>l.id===id);
 const canvas=(eng as unknown as {renderer?:{domElement?:HTMLCanvasElement}})?.renderer?.domElement??document.querySelector('canvas');
 if(!eng||!lights||!light||!canvas)return null;
 const rect=canvas.getBoundingClientRect();
 const toScreen=(x:number,y:number,z:number)=>{const v=new THREE.Vector3(x,y,z).project(eng.camera);return{x:rect.left+(v.x+1)/2*rect.width,y:rect.top+(1-v.y)/2*rect.height};};
 const o=toScreen(light.x,light.y,light.z);
 const LEN=64;
 const arrows=AXES.map(a=>{
  const e=toScreen(light.x+a.vec[0],light.y+a.vec[1],light.z+a.vec[2]);
  const dx=e.x-o.x,dy=e.y-o.y,mag=Math.hypot(dx,dy);
  const ux=mag>1e-3?dx/mag:0,uy=mag>1e-3?dy/mag:-1;
  return{...a,perUnit:mag,ux,uy,tipX:o.x+ux*(a.axis==='z'?LEN*0.62:LEN),tipY:o.y+uy*(a.axis==='z'?LEN*0.62:LEN)};
 });
 const down=(a:typeof arrows[number])=>(event:React.PointerEvent<SVGElement>)=>{
  event.stopPropagation();event.preventDefault();
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  drag.current={axis:a.axis,startX:event.clientX,startY:event.clientY,origin:light[a.axis],dirX:a.ux,dirY:a.uy,perUnit:a.perUnit};
 };
 const move=(event:React.PointerEvent<SVGElement>)=>{
  const d=drag.current;if(!d||d.perUnit<1)return;
  event.stopPropagation();
  const along=((event.clientX-d.startX)*d.dirX+(event.clientY-d.startY)*d.dirY)/d.perUnit;
  const value=d.axis==='y'?Math.max(-1.1,d.origin+along):d.origin+along;
  lights.update(id,{[d.axis]:value} as Partial<AddedLightInfo>);
 };
 const up=(event:React.PointerEvent<SVGElement>)=>{event.stopPropagation();drag.current=null;};
 // Spotlight and Sun: a white diamond at the end of the aim arrow. Drag it to point the light anywhere.
 const hasAim=light.type==='spot'||light.type==='sun';
 const aimDir=hasAim?lights.aimDirection(light):null;
 const aimTip=aimDir?{x:light.x+aimDir.x*1.4,y:light.y+aimDir.y*1.4,z:light.z+aimDir.z*1.4}:null;
 const aimScreen=aimTip?toScreen(aimTip.x,aimTip.y,aimTip.z):null;
 const aimDown=(event:React.PointerEvent<SVGElement>)=>{
  if(!aimTip)return;
  event.stopPropagation();event.preventDefault();
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  const normal=new THREE.Vector3();eng.camera.getWorldDirection(normal);
  aimDrag.current={plane:new THREE.Plane().setFromNormalAndCoplanarPoint(normal,new THREE.Vector3(aimTip.x,aimTip.y,aimTip.z))};
 };
 const aimMove=(event:React.PointerEvent<SVGElement>)=>{
  const d=aimDrag.current;if(!d)return;
  event.stopPropagation();
  const ndc=new THREE.Vector2(((event.clientX-rect.left)/rect.width)*2-1,-(((event.clientY-rect.top)/rect.height)*2-1));
  const ray=new THREE.Raycaster();ray.setFromCamera(ndc,eng.camera);
  const hit=new THREE.Vector3();
  if(!ray.ray.intersectPlane(d.plane,hit))return;
  const dir=hit.sub(new THREE.Vector3(light.x,light.y,light.z));
  if(dir.lengthSq()<1e-6)return;dir.normalize();
  const tilt=THREE.MathUtils.radToDeg(Math.acos(Math.max(-1,Math.min(1,-dir.y))));
  let turn=THREE.MathUtils.radToDeg(Math.atan2(dir.x,dir.z));if(turn<0)turn+=360;
  lights.update(id,{aimTilt:Math.min(150,tilt),aimTurn:turn});
 };
 const aimUp=(event:React.PointerEvent<SVGElement>)=>{event.stopPropagation();aimDrag.current=null;};
 return <svg data-testid="light-move-gizmo" style={{position:'fixed',left:0,top:0,width:'100vw',height:'100vh',zIndex:69,pointerEvents:'none',overflow:'visible'}}>
  {arrows.map(a=><g key={a.axis}>
   <line x1={o.x} y1={o.y} x2={a.tipX} y2={a.tipY} stroke={a.colour} strokeWidth={3} strokeLinecap="round"/>
   <circle cx={a.tipX} cy={a.tipY} r={9} fill={a.colour} stroke="#fff" strokeWidth={2}/>
   <circle cx={a.tipX} cy={a.tipY} r={20} fill="transparent" style={{pointerEvents:'auto',touchAction:'none',cursor:'grab'}}
    onPointerDown={down(a)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}/>
  </g>)}
 </svg>;
}
