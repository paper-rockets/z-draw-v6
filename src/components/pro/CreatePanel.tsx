import React from 'react';
import {isPlaced} from './appLayout';
import {SampleModelFactory} from '../../core/sampleModels';
import type {StudioEngine} from '../../core/studioEngine';
import type {ModelDisplayMode} from '../../types';
import {closeSheet,openSceneTab} from '../studio/panelStore';
import {haptics} from '../../utils/haptics';
import {BookMenuItems,type BookMenuItem,type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MENU_BOOK} from '../menuKit/book';
import {MenuToast} from '../menuKit/MenuToast';

interface CreatePanelProps {
 engine:StudioEngine|null;
 activeModelName?:string;
 modelDisplayMode:ModelDisplayMode;
 onSetModelDisplayMode:(mode:ModelDisplayMode)=>void;
 onOpenModelLibrary?:()=>void;
 onOpenImporter?:()=>void;
 onOpenClipboard?:()=>void;
 onOpenScaffolding?:()=>void;
 onOpenBentGuide?:()=>void;
 onShapeSpawned?:(shapeName:string)=>void;
 onResolvedChange?:(resolved:ResolvedBookMenu)=>void;
 theme?:'light'|'dark';
}

type ShapeId='cube'|'sphere'|'cylinder'|'pyramid'|'plane';
const SHAPES:Record<ShapeId,{name:string;create:()=>any}>={
 cube:{name:'Cube',create:SampleModelFactory.createCube},
 sphere:{name:'Sphere',create:SampleModelFactory.createSphere},
 cylinder:{name:'Cylinder',create:SampleModelFactory.createCylinder},
 pyramid:{name:'Pyramid',create:SampleModelFactory.createPyramid},
 plane:{name:'Plane',create:SampleModelFactory.createDrawingPlane},
};
const GUIDE_FOR:Record<string,'cube'|'sphere'|'tube'|'pyramid'|undefined>={cube:'cube',sphere:'sphere',cylinder:'tube',tube:'tube',pyramid:'pyramid'};
const SHAPE_AS_KEY='zd.addShapeAs';
const PROXY_TYPES:Record<string,string>={
 'scaffold.proxy.mannequin_torso':'mannequin_torso',
 'scaffold.proxy.head_sphere':'head_sphere',
 'scaffold.proxy.cylinder_limb':'cylinder_limb',
 'scaffold.proxy.car_chassis':'car_chassis',
 'scaffold.proxy.dome_column':'dome_column',
 'scaffold.proxy.capsule':'capsule',
};

/** The parent ProPanel owns the existing Add sheet frame and lifecycle. */
export const CreatePanel:React.FC<CreatePanelProps>=({engine,onOpenModelLibrary,onOpenImporter,onOpenClipboard,onOpenScaffolding,onShapeSpawned,onResolvedChange})=>{
 const [shapeAs,setShapeAs]=React.useState<'model'|'guide'>(()=>{
  try{return localStorage.getItem(SHAPE_AS_KEY)==='guide'?'guide':'model';}catch{return'model';}
 });
 const [notice,setNotice]=React.useState<string|null>(null);
 const [addedModel,setAddedModel]=React.useState<string|null>(null);
 const [lightError,setLightError]=React.useState<string|null>(null);

 // Owner 2026-11-15: the Light button (key look) opens Look with Studio light inside, so the Add > Scene rows hide too.
 const toolsPlaced=isPlaced('tools')||isPlaced('look');
 const canRecallGuide=shapeAs==='guide'&&Boolean(engine?.guideController.canRecallGuide());
 const stateId=toolsPlaced?'add-tools-placed':shapeAs==='guide'?'add-guide':'add';
 const resolved=React.useMemo<ResolvedBookMenu|null>(()=>MENU_BOOK.getState(stateId,{
  shapeAs,toolsPlaced,canRecallGuide,
 }),[stateId,shapeAs,toolsPlaced,canRecallGuide]);
 if(!resolved)throw new Error('CreatePanel: menu book state "add" is missing.');
 React.useEffect(()=>{onResolvedChange?.(resolved);},[onResolvedChange,resolved]);

 const showNotice=(message:string)=>{setNotice(message);window.setTimeout(()=>setNotice(null),2400);};
 const spawnModel=(shape:string)=>{
  const def=SHAPES[shape as ShapeId];
  if(!engine||!def)throw new Error(`CreatePanel: unsupported model primitive "${shape}".`);
  haptics.trigger('medium');
  const mesh=def.create();
  if(!mesh)throw new Error(`CreatePanel: model factory did not create ${shape}.`);
  mesh.userData.primitiveKind=shape;
  engine.addPrimitiveToScene(mesh,def.name);
  setAddedModel(def.name);window.setTimeout(()=>setAddedModel(null),2400);
  onShapeSpawned?.(def.name);
 };
 const spawnGuide=(shape:string)=>{
  const guide=GUIDE_FOR[shape];
  if(!engine||!guide)throw new Error(`CreatePanel: unsupported guide primitive "${shape}".`);
  haptics.trigger('medium');
  const made=engine.guideController.createPrimitiveGuide(guide);
  engine.setActiveGuide({type:'scaffold',id:made.id,name:made.name});
  closeSheet();
 };

 const disabledActions=new Set<string>();
 if(!engine){
  for(const action of ['add.model_primitive','add.primitive_guide','scene.add_light','guide.recall_recent',...Object.keys(PROXY_TYPES)])disabledActions.add(action);
 }
 if(!onOpenClipboard)disabledActions.add('reference.open');
 if(!onOpenModelLibrary)disabledActions.add('model.library.open');
 if(!onOpenImporter)disabledActions.add('models.import.file');
 if(!engine?.lightingController?.addedLights)disabledActions.add('scene.add_light');
 const items=resolved.items.map(item=>{
  const unavailable=Boolean(item.action&&disabledActions.has(item.action));
  const choices=item.choices?.map((choice:Record<string,any>)=>({
   ...choice,
   disabled:Boolean(choice.disabled)||unavailable||(
    item.action==='add.model_primitive'&&!SHAPES[choice.value as ShapeId]
   )||(
    item.action==='add.primitive_guide'&&!GUIDE_FOR[choice.value]
   ),
  }));
  return {...item,disabled:unavailable||(item.go==='forms-3d'&&!onOpenScaffolding),choices};
 });

 const onAction=(action:string,value:unknown,item:BookMenuItem)=>{
  switch(action){
   case'add.shape_mode':{
    const next=value==='guide'?'guide':'model';haptics.trigger('light');setShapeAs(next);
    try{localStorage.setItem(SHAPE_AS_KEY,next);}catch{}
    return;
   }
   case'add.model_primitive':return spawnModel(String(value));
   case'add.primitive_guide':return spawnGuide(String(value));
   case'guide.recall_recent':
    if(!engine?.guideController.canRecallGuide())throw new Error('CreatePanel: no recent guide is available.');
    haptics.trigger('light');engine.guideController.recallGuide();closeSheet();return;
   case'scene.add_light':{
    const type=String(value) as 'bulb'|'spot'|'sun'|'neon'|'candle';
    if(!engine?.lightingController?.addedLights)throw new Error('CreatePanel: added lights are unavailable.');
    haptics.trigger('medium');
    const result=engine.lightingController.addedLights.add(type);
    setLightError(result.ok?null:(result.reason||'Could not add this light.'));
    if(result.ok)showNotice(`Added ${type[0].toUpperCase()+type.slice(1)} · change it in Scene > Look`);
    else window.setTimeout(()=>setLightError(null),2400);
    return;
   }
   case'add.file':
    if(value==='library')return onAction('model.library.open',value,item);
    if(value==='import')return onAction('models.import.file',value,item);
    if(value==='reference')return onAction('reference.open',value,item);
    throw new Error(`CreatePanel: unknown file choice "${String(value)}".`);
   case'model.library.open':if(!onOpenModelLibrary)throw new Error('Model library unavailable');closeSheet();onOpenModelLibrary();return;
   case'models.import.file':if(!onOpenImporter)throw new Error('Model import unavailable');closeSheet();onOpenImporter();return;
   case'reference.open':
    if(!onOpenClipboard)throw new Error('CreatePanel: reference pictures are unavailable.');
    closeSheet();onOpenClipboard();return;
   case'studio.light.open':
    closeSheet();window.dispatchEvent(new Event('remix3d:close-color-studio'));window.dispatchEvent(new Event('remix3d:open-lights'));return;
   case'look.open':openSceneTab('scene');return;
   case'scaffold.import.open':
    if(!onOpenScaffolding)throw new Error('CreatePanel: guide import is unavailable.');
    closeSheet();onOpenScaffolding();return;
   default:
    throw new Error(`CreatePanel: no Add action handler for "${action}" (${item.bookId}).`);
  }
 };
 const onNavigate=(go:string)=>{
  if(go==='forms-3d'){
   if(!onOpenScaffolding)throw new Error('CreatePanel: Forms callback is unavailable.');
   closeSheet();onOpenScaffolding();
   return;
  }
  throw new Error(`CreatePanel: no Add navigation handler for "${go}".`);
 };

 return <div className="m-content" data-menu-book="add">
  {(notice||lightError)&&<p className="m-note" role="status">{lightError||notice}</p>}
  {addedModel&&(()=>{
   const toast=MENU_BOOK.getState('added-model-note',{feedbackKind:'added-model',modelName:addedModel});
   if(!toast)throw new Error('Added model note book state is missing');
   return <div role="status" aria-live="polite" style={{position:'fixed',top:'calc(var(--zd-safe-top, 0px) + 64px)',left:'50%',transform:'translateX(-50%)',zIndex:30,pointerEvents:'none'}}>
    <MenuToast bookId={toast.id} menuId={toast.menuId} testId="added-model-toast" bookValues={toast.values} style={{position:'relative'}}>
     <BookMenuItems items={toast.items} resolved={toast} onAction={()=>{throw new Error('Added model note has no actions');}} onNavigate={go=>{throw new Error(`Unexpected navigation ${go}`);}}/>
    </MenuToast>
   </div>;
  })()}
  <BookMenuItems items={items} resolved={resolved} onAction={onAction} onNavigate={onNavigate}/>
 </div>;
};
