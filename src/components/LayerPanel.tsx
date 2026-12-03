import React,{ useMemo,useState } from 'react';
import { StudioEngine } from '../core/studioEngine';
import { GuideState,Layer,ReferenceImageItem } from '../types';

import { BLEND_MODES,LayersTabId } from './layers/layerTypes';
import { GUIDES_CHANGED_EVENT } from '../core/guideShapes';
import { QuietLayerRow } from './layers/QuietLayerRow';
import { SceneTab } from './layers/SceneTab';
import { useLayerSolo } from './layers/useLayerSolo';
import {SceneBook} from './SceneBook';
import {MENU_BOOK} from './menuKit/book';
import type {BookMenuItem,ResolvedBookMenu} from './menuKit/BookMenuItems';

export { BLEND_MODES };

export interface LayerPanelProps {
  layers: Layer[];
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  activeLayerId: string;
  setActiveLayerId: (id: string) => void;
  onClose?: () => void;
  onClearLayerStrokes?: (layerId: string) => void;
  onMergeLayerDown?: (layerId: string) => void;
  onBeforeDestructiveAction?: (
    title: string,
    description: string,
    actionLabel: string,
    action: () => Promise<void> | void
  ) => void;
  inline?: boolean;
  theme?: 'light' | 'dark';
  // New props for Quiet layout mode (step 6)
  engine?: StudioEngine | null;
  activeTab?: LayersTabId;
  onTabChange?: (tab: LayersTabId) => void;
  referenceImages?: ReferenceImageItem[];
  setReferenceImages?: React.Dispatch<React.SetStateAction<ReferenceImageItem[]>>;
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
  layerPage?: 'layers' | 'layer-actions';
  onLayerPage?: (page: 'layers' | 'layer-actions') => void;
  onResolvedChange?: (resolved: ResolvedBookMenu) => void;
}

export const LayerPanelComponent: React.FC<LayerPanelProps> = ({
  layers,
  setLayers,
  activeLayerId,
  setActiveLayerId,
  onClose,
  onClearLayerStrokes,
  onMergeLayerDown,
  onBeforeDestructiveAction,
  inline = false,
  theme = 'dark',
  engine = null,
  activeTab = 'groups',
  referenceImages = [],
  setReferenceImages,
  showGrid = true,
  onToggleGrid,
  showPlane = false,
  onTogglePlane,
  canvasColor = '#f3f1eb',
  onCanvasColorChange,
  canvasAppearance,
  onCanvasAppearanceChange,
  canvasWidth,
  canvasHeight,
  onCanvasSizeChange,
  canvasTransparency,
  onCanvasTransparencyChange,
  onOpenIllumination,
  activeModelName,
  onOpenModelLibrary,
  onOpenImporter,
  layerPage = 'layers',
  onLayerPage,
  onResolvedChange,
}) => {
  
  
  const isLight = theme === 'light';

  const { soloId, toggleSolo } = useLayerSolo(setLayers);
  const [actionsOpenId, setActionsOpenId] = useState<string | null>(null);
  const [chooser, setChooser] = useState<'blend' | 'tag' | null>(null);
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [nameInputValue, setNameInputValue] = useState<string>('');

  // Build tree structure
  const layerMap = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);

  // Compute effective hierarchy state (inherited visibility, opacity, lock)
  const getInheritedState = (layer: Layer) => {
    let curr: Layer | undefined = layer;
    let effVisible = layer.visible;
    let effOpacity = layer.opacity;
    let effLocked = layer.locked;
    const visited = new Set<string>();

    while (curr && curr.parentId && !visited.has(curr.parentId)) {
      visited.add(curr.parentId);
      const parent = layerMap.get(curr.parentId);
      if (!parent) break;
      effVisible = effVisible && parent.visible;
      effOpacity = effOpacity * parent.opacity;
      effLocked = effLocked || parent.locked;
      curr = parent;
    }

    return { effVisible, effOpacity, effLocked };
  };

  // Get depth of a node in the tree
  const getNodeDepth = (layer: Layer): number => {
    let depth = 0;
    let curr = layer;
    const visited = new Set<string>();
    while (curr && curr.parentId && !visited.has(curr.parentId)) {
      visited.add(curr.parentId);
      const parent = layerMap.get(curr.parentId);
      if (!parent) break;
      depth++;
      curr = parent;
    }
    return depth;
  };

  // Check if any ancestor is collapsed
  const isAncestorCollapsed = (layer: Layer): boolean => {
    let curr = layer;
    const visited = new Set<string>();
    while (curr && curr.parentId && !visited.has(curr.parentId)) {
      visited.add(curr.parentId);
      const parent = layerMap.get(curr.parentId);
      if (!parent) break;
      if (parent.collapsed) return true;
      curr = parent;
    }
    return false;
  };

  // Visible items in hierarchy order
  const visibleHierarchyList = useMemo(() => {
    return layers.filter((l) => !isAncestorCollapsed(l));
  }, [layers]);

  const handleAddLayer = (parentId: string | null = null) => {
    const newId = 'layer_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const newLayer: Layer = {
      id: newId,
      name: `Layer ${layers.length + 1}`,
      type: 'layer',
      visible: true,
      locked: false,
      opacity: 1.0,
      blendMode: 'normal',
      strokeIds: [],
      parentId: parentId,
    };

    setLayers((prev) => [newLayer, ...prev]);
    setActiveLayerId(newId);
  };

  const handleAddGroup = (parentId: string | null = null) => {
    const newId = 'group_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const newGroup: Layer = {
      id: newId,
      name: `Group Folder ${layers.filter((l) => l.type === 'group').length + 1}`,
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1.0,
      blendMode: 'normal',
      strokeIds: [],
      parentId: parentId,
      collapsed: false,
      children: [],
    };

    setLayers((prev) => [newGroup, ...prev]);
    setActiveLayerId(newId);
  };

  const handleToggleCollapse = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, collapsed: !l.collapsed } : l))
    );
  };

  const handleDuplicate = (item: Layer, e: React.MouseEvent) => {
    e.stopPropagation();
    const newId = (item.type === 'group' ? 'group_' : 'layer_') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const duplicate: Layer = {
      id: newId,
      name: `${item.name} (Copy)`,
      type: item.type || 'layer',
      visible: item.visible,
      locked: false,
      opacity: item.opacity,
      blendMode: item.blendMode || 'normal',
      strokeIds: [...item.strokeIds],
      parentId: item.parentId,
      collapsed: item.collapsed,
      colorTag: item.colorTag,
    };
    const targetIdx = layers.findIndex((l) => l.id === item.id);
    const updated = [...layers];
    updated.splice(targetIdx, 0, duplicate);
    setLayers(updated);
    setActiveLayerId(newId);
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const clearStrokes=onClearLayerStrokes;
    if (layers.length <= 1 || !clearStrokes) return;

    // Collect all descendant IDs if deleting a group
    const toDelete = new Set<string>([id]);
    let changed = true;
    while (changed) {
      changed = false;
      layers.forEach((l) => {
        if (l.parentId && toDelete.has(l.parentId) && !toDelete.has(l.id)) {
          toDelete.add(l.id);
          changed = true;
        }
      });
    }

    const performDelete = () => {
      toDelete.forEach((delId) => clearStrokes(delId));
      setLayers((prev) => prev.filter((l) => !toDelete.has(l.id)));

      if (toDelete.has(activeLayerId)) {
        const remaining = layers.filter((l) => !toDelete.has(l.id));
        if (remaining.length > 0) setActiveLayerId(remaining[0].id);
      }
    };

    const selected = layers.find((layer) => layer.id === id);
    if (onBeforeDestructiveAction) {
      onBeforeDestructiveAction(
        `Delete “${selected?.name || 'layer'}”?`,
        toDelete.size > 1
          ? `This removes the group, ${toDelete.size - 1} nested item${toDelete.size === 2 ? '' : 's'}, and all of their lines.`
          : 'This removes the layer and every line on it.',
        'Delete Layer',
        performDelete,
      );
      return;
    }
    performDelete();
  };

  const handleToggleVisibility = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
    );
  };

  const handleToggleLock = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l))
    );
  };

  const handleSetOpacity = (id: string, opacity: number) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, opacity } : l))
    );
  };

  const handleSetColorTag = (id: string, colorTag: string) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, colorTag: colorTag === 'none' ? undefined : colorTag } : l))
    );
  };

  const handleMoveUp = (index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (index === 0) return;
    setLayers((prev) => {
      const updated = [...prev];
      const temp = updated[index];
      updated[index] = updated[index - 1];
      updated[index - 1] = temp;
      return updated;
    });
  };

  const handleMoveDown = (index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (index === layers.length - 1) return;
    setLayers((prev) => {
      const updated = [...prev];
      const temp = updated[index];
      updated[index] = updated[index + 1];
      updated[index + 1] = temp;
      return updated;
    });
  };

  const handleIndent = (layer: Layer, e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = layers.findIndex((l) => l.id === layer.id);
    if (idx <= 0) return;
    for (let i = idx - 1; i >= 0; i--) {
      if (layers[i].type === 'group' && layers[i].id !== layer.id) {
        setLayers((prev) =>
          prev.map((l) => (l.id === layer.id ? { ...l, parentId: layers[i].id } : l))
        );
        return;
      }
    }
  };

  const handleOutdent = (layer: Layer, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!layer.parentId) return;
    const parent = layerMap.get(layer.parentId);
    const newParentId = parent ? parent.parentId || null : null;
    setLayers((prev) =>
      prev.map((l) => (l.id === layer.id ? { ...l, parentId: newParentId } : l))
    );
  };

  const handleStartRename = (layer: Layer, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingNameId(layer.id);
    setNameInputValue(layer.name);
  };

  const handleSaveRename = () => {
    if (!editingNameId) return;
    const trimmed = nameInputValue.trim();
    if (trimmed) {
      setLayers((prev) =>
        prev.map((l) => (l.id === editingNameId ? { ...l, name: trimmed } : l))
      );
    }
    setEditingNameId(null);
  };

  const fake={stopPropagation(){}} as unknown as React.MouseEvent;
  const [,refreshScene]=React.useReducer((n:number)=>n+1,0);
  const [selectedPictureId,setSelectedPictureId]=useState<string|null>(null);
  const [selectedGuideId,setSelectedGuideId]=useState<string|null>(null);
  const fileInputRef=React.useRef<HTMLInputElement|null>(null);
  const backplateInputRef=React.useRef<HTMLInputElement|null>(null);
  React.useEffect(()=>{
    window.addEventListener('zd:background-changed',refreshScene);
    window.addEventListener(GUIDES_CHANGED_EVENT,refreshScene);
    return ()=>{window.removeEventListener('zd:background-changed',refreshScene);window.removeEventListener(GUIDES_CHANGED_EVENT,refreshScene);};
  },[]);
  const active=layers.find(l=>l.id===activeLayerId);
  const activeIdx=active?layers.findIndex(l=>l.id===active.id):-1;
  const onActionsPage=activeTab!=='pictures'&&layerPage==='layer-actions'&&Boolean(active);
  const savedGuides=engine?.guideController.getSavedGuides()||[];
  const selectedGuide=savedGuides.find(g=>g.id===selectedGuideId);
  const selectedPicture=referenceImages.find(pic=>pic.id===selectedPictureId);
  const sceneStateId=activeTab==='pictures'?'scene-pictures':onActionsPage?'scene-layer-actions':'scene-layers';
  const sceneResolved=MENU_BOOK.getState(sceneStateId,{
    sceneTab:activeTab==='pictures'?'pictures':'layers',
    layers:visibleHierarchyList.map(layer=>({id:layer.id,active:layer.id===activeLayerId,words:layer.name,type:layer.type||'layer',opacity:layer.opacity,visible:layer.visible,locked:layer.locked,blendMode:layer.blendMode||'normal',colorTag:layer.colorTag||'transparent',strokeCount:layer.strokeIds?.length||0})),
    activeLayerId,
    layerName:active?.name??'',layerType:active?.type||'layer',visible:active?.visible??true,solo:soloId===active?.id,locked:active?.locked??false,
    collapsed:active?.collapsed??false,opacity:active?.opacity??1,blendMode:active?.blendMode||'normal',colorTag:active?.colorTag||'transparent',
    // Plan 7a item 6: blend modes left the menu; a layer from an old drawing that still has one gets a single "Reset blend" row.
    blendChanged:Boolean(active?.blendMode&&active.blendMode!=='normal'),
    editingName:editingNameId!==null&&editingNameId===active?.id,
    canMoveUp:activeIdx>0,canMoveDown:activeIdx>=0&&activeIdx<layers.length-1,
    canMergeDown:Boolean(onMergeLayerDown)&&activeIdx>=0&&activeIdx<layers.length-1&&layers[activeIdx+1]?.type!=='group'&&active?.type!=='group',
    canIndent:activeIdx>0&&layers.slice(0,activeIdx).some(l=>l.type==='group'&&l.id!==active?.parentId),
    layerDepth:active?.parentId?'nested':'root',canDelete:layers.length>1&&Boolean(onClearLayerStrokes),
    referenceImages:referenceImages.map(pic=>({id:pic.id,words:pic.name,picture:pic.url||pic.dataUrl,value:pic.id,visible:pic.visible!==false})),
    hasBackplate:Boolean(engine?.hasBackplate?.()),
    selectedPicture:Boolean(selectedPicture),pictureVisible:selectedPicture?selectedPicture.visible!==false:true,
    savedGuides:savedGuides.map(g=>({id:g.id,words:g.name,value:g.id,hint:g.state||'draw'})),
    selectedGuide:Boolean(selectedGuide),guideState:selectedGuide?.state||'draw',
  }) as ResolvedBookMenu|null;
  if(!sceneResolved)throw new Error(`LayerPanel: missing Scene book state "${sceneStateId}".`);
  React.useEffect(()=>{onResolvedChange?.(sceneResolved);},[sceneStateId,JSON.stringify(sceneResolved.values)]);
  const sceneItems:BookMenuItem[]=sceneResolved.items.filter(item=>item.id!=='scene-tabs').map(item=>
    item.id==='layer-actions-open'?{...item,disabled:!active}:item);
  const readFile=(file:File,done:(result:string,name:string)=>void)=>{const reader=new FileReader();reader.onload=()=>done(reader.result as string,file.name);reader.readAsDataURL(file);};
  const sceneAction=(action:string,value:unknown,item:BookMenuItem)=>{
    const n=Number(value);
    const need=()=>{if(!active)throw new Error('LayerPanel: no active layer for '+action);return active;};
    switch(action){
      case 'scene.layer.select':setActiveLayerId(String(value));return;
      case 'scene.layer.create':handleAddLayer();return;
      case 'scene.group.create':handleAddGroup();return;
      case 'scene.layer.rename.open':{const l=need();if(editingNameId===l.id)setEditingNameId(null);else{setEditingNameId(l.id);setNameInputValue(l.name);}return;}
      case 'scene.layer.rename':{const l=need();setLayers(prev=>prev.map(x=>x.id===l.id?{...x,name:String(value)}:x));setNameInputValue(String(value));return;}
      case 'scene.layer.visibility.toggle':handleToggleVisibility(need().id,fake);return;
      case 'scene.layer.solo.toggle':toggleSolo(need().id);return;
      case 'scene.layer.lock.toggle':handleToggleLock(need().id,fake);return;
      case 'scene.group.collapse.toggle':handleToggleCollapse(need().id,fake);return;
      case 'scene.layer.opacity':handleSetOpacity(need().id,n);return;
      case 'scene.layer.blend':{const l=need();setLayers(prev=>prev.map(x=>x.id===l.id?{...x,blendMode:String(value) as Layer['blendMode']}:x));return;}
      case 'scene.layer.blend.reset':{const l=need();setLayers(prev=>prev.map(x=>x.id===l.id?{...x,blendMode:'normal'}:x));return;}
      case 'scene.layer.colour_tag':handleSetColorTag(need().id,String(value));return;
      case 'scene.layer.move_up':handleMoveUp(activeIdx,fake);return;
      case 'scene.layer.move_down':handleMoveDown(activeIdx,fake);return;
      case 'scene.layer.merge_down':{const l=need();if(onMergeLayerDown)onMergeLayerDown(l.id);return;}
      case 'scene.layer.clear':{const l=need();if(!onClearLayerStrokes)return;const clear=()=>onClearLayerStrokes(l.id);
        if(onBeforeDestructiveAction)onBeforeDestructiveAction(`Clear "${l.name}"?`,'This removes every line on this layer. The layer itself stays.','Clear Layer',clear);else clear();return;}
      case 'scene.layer.duplicate':handleDuplicate(need(),fake);return;
      case 'scene.layer.indent':handleIndent(need(),fake);return;
      case 'scene.layer.outdent':handleOutdent(need(),fake);return;
      case 'scene.layer.delete':handleDelete(need().id,fake);onLayerPage?.('layers');return;
      case 'scene.group.add_layer':handleAddLayer(need().id);return;
      case 'scene.picture.select':setSelectedPictureId(String(value));return;
      case 'scene.picture.import':fileInputRef.current?.click();return;
      case 'scene.picture.visibility.toggle':if(selectedPicture&&setReferenceImages)setReferenceImages(prev=>prev.map(x=>x.id===selectedPicture.id?{...x,visible:x.visible===false}:x));return;
      case 'scene.picture.remove':if(selectedPicture&&setReferenceImages){setReferenceImages(prev=>prev.filter(x=>x.id!==selectedPicture.id));setSelectedPictureId(null);}return;
      case 'scene.picture.backplate.choose':backplateInputRef.current?.click();return;
      case 'scene.picture.backplate.remove':void engine?.setBackplate(null);return;
      case 'scene.guide.activate':setSelectedGuideId(String(value));engine?.guideController.activateGuide(String(value));return;
      case 'scene.guide.state':if(selectedGuide)engine?.guideController.setGuideState(selectedGuide.id,String(value) as GuideState);return;
      case 'scene.guide.delete':if(selectedGuide){engine?.guideController.deleteSavedGuide(selectedGuide.id);setSelectedGuideId(null);}return;
      default:throw new Error(`LayerPanel: unhandled Scene action "${action}" at ${item.bookId}.`);
    }
  };
  const sceneNavigate=(go:string,item:BookMenuItem)=>{
    if(go==='layer-actions'){if(!active)throw new Error('LayerPanel: layer actions requested without an active layer.');onLayerPage?.('layer-actions');return;}
    if(go==='layers'){onLayerPage?.('layers');return;}
    throw new Error(`LayerPanel: unhandled Scene destination "${go}" at ${item.bookId}.`);
  };
  const onPictureFile=(event:React.ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file||!setReferenceImages)return;
    readFile(file,(result,name)=>setReferenceImages(prev=>[...prev,{id:`ref_${Date.now()}_${Math.random().toString(36).slice(2,6)}`,name:name.replace(/\.[^/.]+$/,'').trim()||'Reference',url:result,dataUrl:result,opacity:.8,scale:1,visible:true}]));
  };
  const onBackplateFile=(event:React.ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];event.target.value='';
    if(!file||!engine)return;
    readFile(file,result=>{void engine.setBackplate(result).catch(err=>console.warn('Could not open that picture:',err));});
  };

  // If in Quiet layout mode, render Quiet structure
  
    return (
      <div className="w-full select-none" data-testid="quiet-layers-panel">
        <div className="zd-tab-body" data-body={activeTab==='pictures'?'pictures':'groups'}>
        {(activeTab==='groups'||activeTab==='pictures')&&<>
          <SceneBook resolved={sceneResolved} items={sceneItems} onAction={sceneAction} onNavigate={sceneNavigate}/>
          <input ref={fileInputRef} type="file" accept="image/*" style={{display:'none'}} onChange={onPictureFile} aria-label="Import picture"/>
          <input ref={backplateInputRef} type="file" accept="image/*" style={{display:'none'}} onChange={onBackplateFile} aria-label="Background picture file"/>
        </>}
        {activeTab === 'scene' && (
          <SceneTab
            engine={engine}
            showGrid={showGrid}
            onToggleGrid={onToggleGrid}
            showPlane={showPlane}
            onTogglePlane={onTogglePlane}
            canvasColor={canvasColor}
            onCanvasColorChange={onCanvasColorChange}
            canvasAppearance={canvasAppearance}
            onCanvasAppearanceChange={onCanvasAppearanceChange}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            onCanvasSizeChange={onCanvasSizeChange}
            canvasTransparency={canvasTransparency}
            onCanvasTransparencyChange={onCanvasTransparencyChange}
            onOpenIllumination={onOpenIllumination}
            activeModelName={activeModelName}
            onOpenModelLibrary={onOpenModelLibrary}
            onOpenImporter={onOpenImporter}
          />
        )}
        </div>
      </div>
    );
};

export const LayerPanel = React.memo(LayerPanelComponent);
