import React from 'react';
import type {CollisionGuideMeshConfig,PrimitiveTopologyConfig,ScaffoldProxyType,ScaffoldRenderMode} from '../types';
import type {StudioEngine} from '../core/studioEngine';
import {PrimitiveGenerator} from '../core/primitiveGenerator';
import {modelLoader} from '../core/modelLoader';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from './menuKit/BookMenuItems';
import {MENU_BOOK} from './menuKit/book';
import {haptics} from '../utils/haptics';

export interface FormsBookPanelProps {
 engine:StudioEngine|null;
 onClose:()=>void;
 onResolvedChange?:(resolved:ResolvedBookMenu)=>void;
 theme?:'light'|'dark';
}

const INITIAL_CONFIG:PrimitiveTopologyConfig={type:'sphere',radius:.8,height:1.2,radialSegments:24,heightSegments:16,tubeRadius:.25,tubularSegments:24,width:1.2,depth:1.2,wireframeOverlay:true};
const PROXY_TYPES:Record<string,ScaffoldProxyType>={
 'scaffold.proxy.mannequin_torso':'mannequin_torso','scaffold.proxy.head_sphere':'head_sphere',
 'scaffold.proxy.cylinder_limb':'cylinder_limb','scaffold.proxy.car_chassis':'car_chassis',
 'scaffold.proxy.dome_column':'dome_column','scaffold.proxy.capsule':'capsule',
};
const ENGINE_ACTIONS=new Set(['scaffold.proxy.mannequin_torso','scaffold.proxy.head_sphere','scaffold.proxy.cylinder_limb','scaffold.proxy.car_chassis','scaffold.proxy.dome_column','scaffold.proxy.capsule','scaffold.import.open','forms.primitive.type','forms.primitive.radial_segments','forms.primitive.height_segments','forms.primitive.radius','forms.primitive.add_guide','forms.primitive.add_model','scaffold.select','scaffold.visibility.toggle','scaffold.render_mode','scaffold.opacity','scaffold.delete']);
const applyAvailability=(items:BookMenuItem[],engineAvailable:boolean):BookMenuItem[]=>items.map(item=>({...item,disabled:!engineAvailable&&ENGINE_ACTIONS.has(item.action),items:item.items?applyAvailability(item.items,engineAvailable):undefined}));

export function FormsBookPanel({engine,onClose,onResolvedChange}:FormsBookPanelProps):React.ReactElement {
 const [stateId,setStateId]=React.useState('forms-3d');
 const [config,setConfig]=React.useState<PrimitiveTopologyConfig>(INITIAL_CONFIG);
 const [scaffolds,setScaffolds]=React.useState<CollisionGuideMeshConfig[]>(()=>engine?.getScaffolds()||[]);
 const [selectedId,setSelectedId]=React.useState<string|null>(engine?.getActiveGuide()?.type==='scaffold'?engine.getActiveGuide()!.id:null);
 const [revision,setRevision]=React.useState(0);
 const importRef=React.useRef<HTMLInputElement>(null);
 const geometry=React.useMemo(()=>{
  const result=PrimitiveGenerator.createPrimitiveGeometry(config),stats=PrimitiveGenerator.calculateStats(result);
  result.dispose();return stats;
 },[config]);
 const selected=scaffolds.find(item=>item.id===selectedId);
 const stateValues={
  scaffolds:scaffolds.map(item=>({id:item.id,words:item.name,hint:item.visible?'Visible':'Hidden'})),
  selectedScaffold:Boolean(selected),
  renderMode:selected?.renderMode||'ghost',
  opacityPercent:Math.round((selected?.opacity??.65)*100),
  visible:selected?.visible??true,
  primitiveType:config.type,
  radiusCm:Math.round(config.radius*100),
  radialSegments:config.radialSegments,
  heightSegments:config.heightSegments,
  previewVertices:geometry.vertices,
  previewFaces:geometry.triangles,
 };
 const resolved=React.useMemo<ResolvedBookMenu|null>(()=>MENU_BOOK.getState(stateId,stateValues),[stateId,revision,config,selectedId,scaffolds,geometry.vertices,geometry.triangles]);
 if(!resolved)throw new Error(`FormsBookPanel: missing menu book state "${stateId}".`);
 React.useEffect(()=>{onResolvedChange?.(resolved);},[onResolvedChange,resolved]);
 const items=applyAvailability(resolved.items,Boolean(engine));

 const refresh=(id?:string|null)=>{
  if(!engine)return;
  const latest=engine.getScaffolds();setScaffolds(latest);
  if(id!==undefined)setSelectedId(id);
  setRevision(value=>value+1);
 };
 const importGuide=async(event:React.ChangeEvent<HTMLInputElement>)=>{
  const file=event.target.files?.[0];if(!file||!engine)return;
  try{
   const result=await modelLoader.loadFromFiles([file]);
   if(result?.scene){const guide=engine.loadCollisionMeshFromObject(result.scene,`Collision Guide: ${file.name}`);refresh(guide.id);setStateId('forms-active-tab');}
  }catch(error){console.error('Failed to import collision guide:',error);}
  event.target.value='';
 };

 const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
  if(!engine)throw new Error(`FormsBookPanel: action "${action}" requires the drawing engine.`);
  switch(action){
   case'scaffold.proxy.mannequin_torso':case'scaffold.proxy.head_sphere':case'scaffold.proxy.cylinder_limb':
   case'scaffold.proxy.car_chassis':case'scaffold.proxy.dome_column':case'scaffold.proxy.capsule':{
    haptics.trigger('medium');const guide=engine.createProxyScaffold(PROXY_TYPES[action]);refresh(guide.id);setStateId('forms-active-tab');return;
   }
   case'scaffold.import.open':importRef.current?.click();return;
   case'forms.primitive.type':setConfig(current=>({...current,type:String(value) as PrimitiveTopologyConfig['type']}));return;
   case'forms.primitive.radial_segments':setConfig(current=>({...current,radialSegments:Number(value)}));return;
   case'forms.primitive.height_segments':setConfig(current=>({...current,heightSegments:Number(value),tubularSegments:Number(value)}));return;
   case'forms.primitive.radius':setConfig(current=>({...current,radius:Number(value)/100}));return;
   case'forms.primitive.add_guide':{
    haptics.trigger('medium');const mesh=PrimitiveGenerator.createPrimitiveMesh(config,0x38bdf8,true);
    const guide=engine.loadCollisionMeshFromObject(mesh,`${config.type.charAt(0).toUpperCase()}${config.type.slice(1)} Guide Shape`);
    refresh(guide.id);setStateId('forms-active-tab');return;
   }
   case'forms.primitive.add_model':{
    haptics.trigger('medium');const mesh=PrimitiveGenerator.createPrimitiveMesh(config,0x64748b,false);
    engine.addPrimitiveToScene(mesh,config.type.charAt(0).toUpperCase()+config.type.slice(1));onClose();return;
   }
   case'scaffold.select':refresh(String(value));return;
   case'scaffold.visibility.toggle':if(selected)engine.updateScaffold(selected.id,{visible:Boolean(value)});refresh();return;
   case'scaffold.render_mode':if(selected)engine.updateScaffold(selected.id,{renderMode:String(value) as ScaffoldRenderMode});refresh();return;
   case'scaffold.opacity':if(selected)engine.updateScaffold(selected.id,{opacity:Number(value)/100});refresh();return;
   case'scaffold.delete':if(selected){engine.removeScaffold(selected.id);refresh(null);}return;
   default:throw new Error(`FormsBookPanel: no action handler for "${action}" (${item.bookId}).`);
  }
 };
 const onNavigate=(go:string)=>{
  if(go==='add'){onClose();return;}
  const destination=MENU_BOOK.destination(go,resolved);
  if(!destination)throw new Error(`FormsBookPanel: no menu book destination for "${go}".`);
  setStateId(destination);
 };

 return <><BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={onNavigate}
   onExpandedChange={(id,expanded)=>{if(id==='size-density')setStateId(expanded?'forms-size-density':'forms-basic-tab');}}/>
  <input ref={importRef} type="file" accept=".obj,.gltf,.glb,.fbx" hidden onChange={importGuide}/>
 </>;
}
