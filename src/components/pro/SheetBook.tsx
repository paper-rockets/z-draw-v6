import React from 'react';
import * as THREE from 'three';
import type {StudioEngine} from '../../core/studioEngine';
import type {PlanePreset} from '../../core/sheetPresets';
import {haptics} from '../../utils/haptics';
import {setSheetTurning,useSheetTurning} from '../../shell/sheetTurnStore';
import {SheetTurnRing} from '../../shell/SheetTurnRing';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MenuFrame} from '../menuKit/MenuFrame';
import {MENU_BOOK} from '../menuKit/book';
import {useMenuPlace} from '../../shell/menuPlace';
import {useDismissibleSurface} from '../../hooks/useDismissibleSurface';
import {getSheetPattern,onSheetPatternChange,setSheetPattern} from '../../core/sheetDots';

type SheetShape='portrait'|'square'|'landscape';
type SheetPage='look'|'operations';

export interface SheetBookProps {
  isOpen:boolean;
  appearance:'grid'|'paper';
  onAppearanceChange?:(appearance:'grid'|'paper')=>void;
  width:number;
  height:number;
  onSizeChange?:(width:number,height:number)=>void;
  seeThrough:number;
  onSeeThroughChange?:(percent:number)=>void;
  onHideSheet?:()=>void;
  onClose:()=>void;
  engine?:StudioEngine|null;
  canvasFormat?:SheetShape|'custom';
  onCanvasFormatChange?:(format:SheetShape)=>void;
  isStylusDetected?:boolean;
  keepOpenOn?:string;
  /** Plan move M1 (2026-11-13): Sheet colour left View and lives on Sheet > Look. */
  canvasColor?:string;
  onCanvasColorChange?:(color:string)=>void;
}

const LONG_PRESS_SLOP=8;
const GLIDE_MS=240;

export const SheetBook:React.FC<SheetBookProps>=({
  isOpen,appearance,onAppearanceChange,width,height,onSizeChange,seeThrough,onSeeThroughChange,
  onHideSheet,onClose,engine=null,canvasFormat='landscape',onCanvasFormatChange,isStylusDetected=false,
  keepOpenOn='[data-testid="dock-where-sheet"]',canvasColor='#f3f1eb',onCanvasColorChange,
})=>{
  const ref=React.useRef<HTMLElement>(null);
  const [page,setPage]=React.useState<SheetPage>('look');
  const turning=useSheetTurning();
  const [sheetInfo,setSheetInfo]=React.useState(()=>engine?.getSheetInfo()||{count:0,index:0,hasPicture:false,pictureOpacity:1});
  const glideFrame=React.useRef(0);
  const slide=React.useRef<{id:number;x:number;y:number;sliding:boolean;before:NonNullable<ReturnType<StudioEngine['getActiveSheetPose']>>;grab:THREE.Vector3|null;start:THREE.Vector3|null}|null>(null);
  const pointerActivated=React.useRef(false);
  const [pattern,setPatternState]=React.useState(getSheetPattern);
  React.useEffect(()=>onSheetPatternChange(()=>setPatternState(getSheetPattern())),[]);

  useMenuPlace(ref,isOpen,'dock-where-sheet');
  useDismissibleSurface({isOpen,onClose,surfaceRef:ref,ignoreSelector:
    `[data-shell-trigger],[data-pro-rail-button],[data-bottom-dock-button],.zd-applayout-bar,[data-keep-panels],.zd-sheet-ring,${keepOpenOn}`});
  React.useEffect(()=>{
    if(!engine)return;
    const refresh=()=>setSheetInfo(engine.getSheetInfo());
    refresh();window.addEventListener('zd:sheets-changed',refresh);window.addEventListener('MODELS_CHANGED',refresh);
    return()=>{window.removeEventListener('zd:sheets-changed',refresh);window.removeEventListener('MODELS_CHANGED',refresh);};
  },[engine]);
  const refreshSheetInfo=()=>{if(engine)setSheetInfo(engine.getSheetInfo());};
  React.useEffect(()=>()=>{cancelAnimationFrame(glideFrame.current);setSheetTurning(false);},[]);

  const plane=engine?.getDrawingPlane();
  const sheetHeight=plane?.position.y??0;
  const multipleSheets=sheetInfo.count>1;
  const currentSeeThrough=sheetInfo.hasPicture?Math.round((1-sheetInfo.pictureOpacity)*100):seeThrough;
  const stateId=page==='look'?'sheet-look-size-box':multipleSheets?'sheet-menu-multiple':'sheet-menu';
  const resolved=MENU_BOOK.getState(stateId,{
    sheetTask:page,appearance,width,height,seeThrough:currentSeeThrough,turning,multipleSheets,
    shape:canvasFormat,sheetHeight,sheetColour:canvasColor,sheetPattern:pattern.pattern,patternSize:pattern.size,
  }) as ResolvedBookMenu|null;
  if(!resolved)throw new Error(`SheetBook: menu book state "${stateId}" is missing.`);

  const glide=(run:()=>void)=>{
    if(!engine)return;
    haptics.trigger('light');
    const sheet=engine.getDrawingPlane();
    const from=sheet?.quaternion.clone();
    run();
    if(!sheet||!from)return;
    const to=sheet.quaternion.clone();
    if(from.angleTo(to)<.01)return;
    cancelAnimationFrame(glideFrame.current);
    const start=performance.now();
    const step=(now:number)=>{
      const t=Math.min(1,(now-start)/GLIDE_MS),eased=1-Math.pow(1-t,3);
      engine.setDrawingPlaneRotation(new THREE.Quaternion().copy(from).slerp(to,eased).toArray() as [number,number,number,number]);
      if(t<1)glideFrame.current=requestAnimationFrame(step);else refreshSheetInfo();
    };
    engine.setDrawingPlaneRotation(from.toArray() as [number,number,number,number]);
    glideFrame.current=requestAnimationFrame(step);
  };
  const quarterTurn=()=>{
    if(!engine)return;
    const sheet=engine.getDrawingPlane(),before=engine.getActiveSheetPose();
    if(!sheet||!before)return;
    haptics.trigger('light');cancelAnimationFrame(glideFrame.current);
    const startQuat=sheet.quaternion.clone(),start=performance.now();
    const step=(now:number)=>{
      const t=Math.min(1,(now-start)/GLIDE_MS),eased=1-Math.pow(1-t,3);
      const turn=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-Math.PI/2*eased);
      sheet.quaternion.copy(turn).multiply(startQuat);sheet.updateMatrixWorld(true);engine.markDirty();
      if(t<1)glideFrame.current=requestAnimationFrame(step);else{engine.commitSheetTransform(before);refreshSheetInfo();}
    };
    glideFrame.current=requestAnimationFrame(step);
  };
  const floorPoint=(clientX:number,clientY:number,heightAt:number):THREE.Vector3|null=>{
    if(!engine)return null;
    const rect=engine.container.getBoundingClientRect();
    const ndc=new THREE.Vector2(((clientX-rect.left)/rect.width)*2-1,-((clientY-rect.top)/rect.height)*2+1);
    const ray=new THREE.Raycaster();ray.setFromCamera(ndc,engine.getCamera());
    const hit=new THREE.Vector3();return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-heightAt),hit)?hit:null;
  };
  const slideDown=(event:React.PointerEvent<HTMLButtonElement>)=>{
    if(!engine)return;
    pointerActivated.current=true;
    const before=engine.getActiveSheetPose();if(!before)return;
    event.currentTarget.setPointerCapture(event.pointerId);
    slide.current={id:event.pointerId,x:event.clientX,y:event.clientY,sliding:false,before,grab:null,start:null};
    quarterTurn();
  };
  const slideMove=(event:React.PointerEvent<HTMLButtonElement>)=>{
    const state=slide.current,sheet=engine?.getDrawingPlane();
    if(!state||state.id!==event.pointerId||!sheet||!engine)return;
    if(!state.sliding){
      if(Math.hypot(event.clientX-state.x,event.clientY-state.y)<LONG_PRESS_SLOP)return;
      if(isStylusDetected&&event.pointerType==='touch')return;
      state.sliding=true;state.before=engine.getActiveSheetPose()??state.before;
      state.grab=floorPoint(state.x,state.y,sheet.getWorldPosition(new THREE.Vector3()).y);state.start=sheet.position.clone();
    }
    if(!state.grab||!state.start)return;
    const here=floorPoint(event.clientX,event.clientY,state.start.y);if(!here)return;
    sheet.position.set(state.start.x+here.x-state.grab.x,state.start.y,state.start.z+here.z-state.grab.z);
    sheet.updateMatrixWorld(true);engine.markDirty();
  };
  const slideUp=(event:React.PointerEvent<HTMLButtonElement>)=>{
    const state=slide.current;if(!state||state.id!==event.pointerId)return;
    slide.current=null;if(state.sliding&&engine){engine.commitSheetTransform(state.before);refreshSheetInfo();}
  };

  const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
    switch(action){
      case 'sheet.colour':if(!onCanvasColorChange)throw new Error('SheetBook: sheet colour callback is unavailable.');onCanvasColorChange(String(value));return;
      case 'sheet.appearance':if(!onAppearanceChange)throw new Error('SheetBook: appearance callback is unavailable.');onAppearanceChange(value as 'grid'|'paper');return;
      case 'sheet.pattern':setSheetPattern({pattern:value==='dots'?'dots':'lines'});engine?.markDirty();return;
      case 'sheet.pattern_size':setSheetPattern({size:Number(value)});engine?.markDirty();return;
      case 'sheet.width':if(!onSizeChange)throw new Error('SheetBook: size callback is unavailable.');onSizeChange(Number(value),height);return;
      case 'sheet.size_height':if(!onSizeChange)throw new Error('SheetBook: size callback is unavailable.');onSizeChange(width,Number(value));return;
      case 'sheet.opacity':{
        const percent=Number(value);
        if(sheetInfo.hasPicture&&engine){engine.setActiveSheetPictureOpacity(1-percent/100);refreshSheetInfo();}
        else if(onSeeThroughChange)onSeeThroughChange(percent);
        else throw new Error('SheetBook: see-through callback is unavailable.');
        return;
      }
      case 'sheet.hide':if(!onHideSheet)throw new Error('SheetBook: hide callback is unavailable.');setSheetTurning(false);onHideSheet();onClose();return;
      case 'sheet.face_camera':if(!engine)throw new Error('SheetBook: engine is unavailable.');glide(()=>engine.faceActiveSheetToCamera());return;
      case 'sheet.plane.ground':case 'sheet.plane.front':case 'sheet.plane.side':{
        if(!engine)throw new Error('SheetBook: engine is unavailable.');
        const kind=action.endsWith('ground')?'ground':action.endsWith('front')?'front':'side';glide(()=>engine.setActiveSheetPlane(kind as PlanePreset));return;
      }
      case 'sheet.turn.quarter':quarterTurn();return;
      case 'sheet.turn.start':setSheetTurning(true);haptics.trigger('light');return;
      case 'sheet.turn.finish':setSheetTurning(false);haptics.trigger('light');return;
      case 'sheet.add':if(!engine)throw new Error('SheetBook: engine is unavailable.');haptics.trigger('light');setSheetTurning(false);engine.addSheet();refreshSheetInfo();return;
      case 'sheet.next':if(!engine)throw new Error('SheetBook: engine is unavailable.');haptics.trigger('light');engine.cycleActiveSheet(1);refreshSheetInfo();return;
      case 'sheet.delete':if(!engine)throw new Error('SheetBook: engine is unavailable.');if(engine.getSheetInfo().count>1){haptics.trigger('light');engine.deleteActiveSheet();refreshSheetInfo();}return;
      case 'sheet.shape':if(!onCanvasFormatChange)throw new Error('SheetBook: sheet shape callback is unavailable.');onCanvasFormatChange(value as SheetShape);return;
      case 'sheet.height.set':{
        if(!engine)throw new Error('SheetBook: engine is unavailable.');
        const y=Number(value);if(!Number.isFinite(y))throw new Error('SheetBook: sheet height must be a finite number of metres.');
        const active=engine.getDrawingPlane(),before=engine.getActiveSheetPose();if(!active||!before)return;
        active.position.y=y;active.updateMatrixWorld(true);engine.markDirty();engine.commitSheetTransform(before);refreshSheetInfo();return;
      }
      default:throw new Error(`SheetBook: unexpected action "${action}" at ${item.bookId}.`);
    }
  };

  const items:BookMenuItem[]=resolved.items.map(item=>{
    if(item.id==='sheet-task-tabs')return {...item,choices:item.choices.map((choice:Record<string,any>)=>choice.go==='operations'&&!engine?{...choice,disabled:true}:choice)};
    if(item.id==='appearance')return {...item,disabled:!onAppearanceChange};
    if(item.id==='width'||item.id==='height')return {...item,disabled:!onSizeChange};
    if(item.id==='see-through')return {...item,disabled:!onSeeThroughChange&&!sheetInfo.hasPicture};
    if(item.id==='hide-sheet')return {...item,disabled:!onHideSheet};
    if(['face-me','floor','front','side','turn-90','turn','finish-turn','new-sheet','next-sheet','delete-sheet','elevation'].includes(item.id))return {...item,disabled:!engine};
    if(item.id==='shape')return {...item,disabled:!onCanvasFormatChange};
    return item;
  });
  const onNavigate=(go:string)=>{
    if(go==='look'){setPage('look');return;}
    if(go==='operations'&&engine){setPage('operations');return;}
    throw new Error(`SheetBook: unexpected or unavailable navigation "${go}".`);
  };
  if(!isOpen)return null;
  return <MenuFrame ref={ref} bookId={resolved.id} menuId={resolved.menuId} testId="sheet-menu" sheetId="sheet"
    bookValues={resolved.values} title={resolved.title} icon={resolved.icon} surface={resolved.surface}
    className="zd-sheetlook" onClose={onClose}>
    {items.map(item=>item.id==='turn-90'?<button key={item.bookId} type="button" className="m-row" data-book-id={item.bookId} data-book-kind="button"
      data-action={item.action} data-testid={item.testId} disabled={Boolean(item.disabled)} onPointerDown={slideDown} onPointerMove={slideMove}
      onPointerUp={slideUp} onPointerCancel={()=>{slide.current=null;pointerActivated.current=false;}} onClick={()=>{if(!pointerActivated.current)quarterTurn();pointerActivated.current=false;}}
      title={item.hint} aria-label={`${item.words} ${item.hint||''}`.trim()}><span>{item.words}<small>{item.hint}</small></span></button>
      :<React.Fragment key={item.bookId}><BookMenuItems items={[item]} resolved={resolved} onAction={onAction} onNavigate={onNavigate}/></React.Fragment>)}
    {turning&&engine&&<SheetTurnRing engine={engine}/>}
  </MenuFrame>;
};
