import React from 'react';
import {BookMenuItems, type BookMenuItem, type ResolvedBookMenu} from '../menuKit/BookMenuItems';
import {MenuNote} from '../menuKit/MenuNote';
import {MenuList} from '../menuKit/MenuList';
import {renderMenuIcon} from '../menuKit/MenuIcon';
import {MenuPanel} from '../menuKit/MenuPanel';
import {MENU_BOOK, MENU_CATALOGUE} from '../menuKit/book';
import {CURATED_BRUSHES, applyCuratedBrush, getActiveCuratedBrush} from '../../presets/curatedBrushes';
import {PAPERROCKETS_BRUSHES, applyPaperRocketsBrush, type PaperRocketsBrush} from '../../presets/paperrocketsBrushes';
import {LAB_BRUSHES, applyLabBrush} from '../../presets/labBrushes';
import {displayBrushSize, worldSizeFromDisplay, sizeMm} from '../../shell/brushSize';
import {isPlaced} from './appLayout';
import {BrushStrokePreview} from '../studio/BrushStrokePreview';
import {haptics} from '../../utils/haptics';
import {openSheetId, useOpenSheet} from '../studio/panelStore';
import {BrushEditorPanel, type BrushEditorSession} from './BrushEditorPanel';
import type {StudioEngine} from '../../core/studioEngine';
import {QUICK_BRUSH_LABELS, PAPERROCKETS_PREVIEW} from './dockData';
import type {BrushSettings, ToolType} from '../../types';

const MY_BRUSHES_KEY = 'zd.myBrushes';
const PREVIEW_COLOUR_KEY = 'zd.brushPreviewUsesColour';
const MY_BRUSHES_MAX = 6; // owner 2026-11-15: 6 saved brushes

interface SavedBrush {
  id: string;
  name: string;
  settings: Partial<BrushSettings>;
}

interface BrushBookPanelProps {
  settings: BrushSettings;
  setBrushSettings?: React.Dispatch<React.SetStateAction<BrushSettings>>;
  setTool?: (tool: ToolType) => void;
  engine?: StudioEngine | null;
}

const readSavedBrushes = (): SavedBrush[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(MY_BRUSHES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is SavedBrush => Boolean(item && typeof item.id === 'string' && item.settings && typeof item.settings === 'object'))
      .slice(0, MY_BRUSHES_MAX).map(item => ({...item, name: typeof item.name === 'string' ? item.name : 'Brush'}));
  } catch { return []; }
};

const snapshot = (settings: BrushSettings): Partial<BrushSettings> => {
  const {matcapTexture: _texture, ...plain} = settings;
  return JSON.parse(JSON.stringify(plain));
};

function brushPreviewId(id: string): string {
  const paperBrush = PAPERROCKETS_BRUSHES.find(brush => brush.id === id);
  return paperBrush ? PAPERROCKETS_PREVIEW[paperBrush.shape] : id;
}

interface BrushChoice {
  id: string;
  words: string;
  group: string;
}

const brushChoices: BrushChoice[] = (MENU_CATALOGUE['brushes.curatedAndPaperRockets'] || [])
  .map(({id, words, group}) => ({id, words, group}));

const BookBrushChoices: React.FC<{
  item: BookMenuItem;
  group: string;
  selectedId: string;
  tint?: string;
  disabled: boolean;
  onSelect: (id: string) => void;
}> = ({item, group, selectedId, tint, disabled, onSelect}) => (
  <MenuList bookId={item.bookId} action={item.action} display="tiles"
    columns={item.columns} scroll={item.scroll} items={brushChoices.filter(row => row.group === group)}
    renderItem={row => (
      <button key={row.id} type="button" className="m-tile" data-testid={`brush-${row.id}`}
        data-book-id={`${item.bookId}.${row.id}`} data-item={item.bookId} data-list-value={row.id}
        data-action={item.action} aria-pressed={row.id === selectedId}
        disabled={disabled} onClick={() => onSelect(row.id)}>
        {/* Owner 2026-11-22 (Brushes menu): the name above a short close-up strip of the brush. */}
        <span className="m-brush-strip-name">{row.words}</span>
        <BrushStrokePreview brushId={brushPreviewId(row.id)} strip tint={tint} />
        {row.id === selectedId && <span className="m-brush-strip-check" aria-hidden="true">{renderMenuIcon('check')}</span>}
      </button>
    )}
  />
);

const BookSavedBrushes: React.FC<{
  item: BookMenuItem;
  brushes: SavedBrush[];
  disabled: boolean;
  onApply: (brush: SavedBrush) => void;
  onHold: (brush: SavedBrush) => void;
}> = ({item, brushes, disabled, onApply, onHold}) => {
  const press = React.useRef<{id:string;timer:ReturnType<typeof setTimeout>;fired:boolean}|null>(null);
  const consumeHoldClick = React.useRef(false);
  const clearPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  React.useEffect(() => clearPress, []);
  return (
    <section className="m-group" data-book-id={item.bookId} data-book-kind="list" data-action={item.action}>
      <h3 className="m-section">{item.words}</h3>
      {item.hint && <small>{item.hint}</small>}
      {brushes.length ? brushes.map((brush,index) => (
        <div key={brush.id} className="m-list-row">
          <button type="button" className="m-row" data-testid={`mybrush-item-${index+1}`}
            data-book-id={`${item.bookId}.${brush.id}`} data-item={item.bookId} data-list-value={brush.id}
            data-action={item.action} aria-label={brush.name} disabled={disabled}
            onPointerDown={() => {
              // A new gesture must not inherit a stale suppression flag when the
              // platform omitted the click event after the previous long press.
              consumeHoldClick.current=false;
              clearPress();
              const next={id:brush.id,fired:false,timer:setTimeout(()=>{next.fired=true;consumeHoldClick.current=true;haptics.trigger('medium');onHold(brush);},500)};
              press.current=next;
            }}
            onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){consumeHoldClick.current=false;clearPress();}}}
            onPointerUp={() => {if(press.current?.id===brush.id)clearPress();}}
            onPointerLeave={clearPress} onPointerCancel={clearPress}
            onClick={() => {
              if(consumeHoldClick.current){consumeHoldClick.current=false;press.current=null;return;}
              clearPress();onApply(brush);
            }}>
            <span>{brush.name}</span>
          </button>
          <button type="button" className="m-row m-brush-options" data-book-id={`${item.bookId}.${brush.id}.options`}
            data-action="brush.saved.options.open" aria-label={`Options for ${brush.name}`}
            disabled={disabled} onClick={() => onHold(brush)}>
            {renderMenuIcon('more')}
          </button>
        </div>
      )) : <MenuNote>{item.emptyWords || 'Save a brush to keep it here.'}</MenuNote>}
    </section>
  );
};

export const BrushBookPanel: React.FC<BrushBookPanelProps> = ({settings,setBrushSettings,setTool,engine}) => {
  const [savedBrushes,setSavedBrushes] = React.useState<SavedBrush[]>(readSavedBrushes);
  const [selectedSavedBrush,setSelectedSavedBrush] = React.useState<string|undefined>();
  const [savedBrushMenuOpen,setSavedBrushMenuOpen] = React.useState(false);
  const [savedBrushRenameOpen,setSavedBrushRenameOpen] = React.useState(false);
  const [renameName,setRenameName] = React.useState('Brush');
  const [brushGroup,setBrushGroup] = React.useState<string>();
  const [previewUsesColour,setPreviewUsesColour] = React.useState(() => {
    try { return localStorage.getItem(PREVIEW_COLOUR_KEY) !== '0'; } catch { return true; }
  });
  // Edit brush (owner 2026-11-21): its own menu; the session remembers the brush as it was (for Cancel) and which saved brush it changes.
  const [editor,setEditor] = React.useState<BrushEditorSession>();
  const openSheet = useOpenSheet();
  const editorWasOpen = React.useRef(false);
  React.useEffect(()=>{
    // Closed with its X (or another menu opened): the changes stay on the brush you draw with, nothing is saved.
    if(openSheet==='brush-editor'){editorWasOpen.current=true;return;}
    if(editorWasOpen.current){editorWasOpen.current=false;setEditor(undefined);}
  },[openSheet]);

  const [placed,setPlaced] = React.useState(()=>({pressure:isPlaced('pressure'),opacity:isPlaced('opacity'),size:isPlaced('size'),brushsize:isPlaced('brushsize')}));

  React.useEffect(()=>{
    const sync=()=>setPlaced({pressure:isPlaced('pressure'),opacity:isPlaced('opacity'),size:isPlaced('size'),brushsize:isPlaced('brushsize')});
    window.addEventListener('resize',sync);
    return()=>window.removeEventListener('resize',sync);
  },[]);

  const currentBrush=getActiveCuratedBrush(settings);
  const selectedId=settings.brushPresetId || currentBrush.id;
  const visibleGroup = brushGroup ?? brushChoices.find(row => row.id === selectedId)?.group ?? 'sketch';
  const previewColour = settings.color;
  const brushName=brushChoices.find(brush=>brush.id===selectedId)?.words || QUICK_BRUSH_LABELS[currentBrush.id] || currentBrush.name;
  const values={
    selectedBrush:selectedId,
    brushGroup:visibleGroup,
    previewUsesColour,
    previewColour,
    placed,
    pressure:Boolean(settings.pressureSensitivity),
    opacity:Math.round((settings.opacity??1)*100),
    size:displayBrushSize(settings),
    sizeMm:sizeMm(settings),
    rocketShape:Boolean(settings.rocketShape),
    // Owner 2026-11-22 (Brushes + Brush Studio): Smoothing moved here from Edit brush; Steady hand (Line help) takes over while it is on.
    smoothing:settings.smoothingAlgorithm==='none'?0:Math.round((settings.smoothingStrength??0.55)*100),
    canSmooth:!((settings.steadyStrokeLevel??0)>0),
    savedCount:savedBrushes.length,
    savedBrushes:savedBrushes.map(brush=>({id:brush.id,words:brush.name,value:brush.id})),
    selectedSavedBrush,
    savedBrushMenuOpen,
    savedBrushRenameOpen,
    renameAvailable:savedBrushMenuOpen&&!savedBrushRenameOpen,
    renameName,
  };
  const stateId=savedBrushRenameOpen?'brush-saved-rename':savedBrushMenuOpen?'brush-saved-options':'brush';
  const base:ResolvedBookMenu|null=MENU_BOOK.getState(stateId,values);
  if(!base)throw new Error(`BrushBookPanel: menu book state "${stateId}" is missing.`);

  const items:BookMenuItem[]=base.items.map(item=>{
    if(item.id==='brushes')return {...item,kind:'list',widget:'brush-catalogue',disabled:!setBrushSettings||!setTool};
    if(item.id==='saved-brushes')return {...item,kind:'list',widget:'saved-brush-list',disabled:!setBrushSettings};
    if(['edit-saved-brush','edit-brush'].includes(item.id)&&!setBrushSettings)return {...item,disabled:true};
    // Brush settings section: its sliders need the brush settings callback.
    if(item.id==='settings'&&!setBrushSettings)return {...item,items:(item.items||[]).map((child:BookMenuItem)=>({...child,disabled:child.kind!=='note'}))};
    return item;
  });
  const resolved:ResolvedBookMenu={...base,items};

  const persistSaved=(next:SavedBrush[])=>{
    setSavedBrushes(next);
    try{localStorage.setItem(MY_BRUSHES_KEY,JSON.stringify(next));}catch{}
  };
  const applySaved=(brush:SavedBrush)=>{
    if(!setBrushSettings)return;
    haptics.trigger('medium');
    // Owner 2026-11-22: saved brushes have their own tab (My brushes); picking one keeps that tab open.
    // Owner 2026-11-21 ("clicking on my brush changed the color??"): like the built-in brushes, a saved brush keeps the colour in hand.
    setBrushSettings(previous=>({...previous,brushEndTaper:undefined,...brush.settings,color:previous.color,solidColor:previous.solidColor}));
    setTool?.('brush');
    setSavedBrushMenuOpen(false);setSavedBrushRenameOpen(false);
  };
  const holdSaved=(brush:SavedBrush)=>{
    setSelectedSavedBrush(brush.id);setRenameName(brush.name);
    setSavedBrushMenuOpen(true);setSavedBrushRenameOpen(false);
  };
  const onAction=(action:string,value:unknown,item:BookMenuItem,extra?:unknown)=>{
    switch(action){
      case 'brush.group':
        setBrushGroup(String(value));return;
      case 'brush.preview.colour':{
        const enabled=Boolean(value);
        setPreviewUsesColour(enabled);
        try { localStorage.setItem(PREVIEW_COLOUR_KEY,enabled?'1':'0'); } catch {}
        return;
      }
      case 'brush.select':{
        if(!setBrushSettings||!setTool)throw new Error('BrushBookPanel: brush selection callbacks are unavailable.');
        const id=String(value);
        const curated=CURATED_BRUSHES.find(brush=>brush.id===id);
        const paper=PAPERROCKETS_BRUSHES.find(brush=>brush.id===id);
        const lab=LAB_BRUSHES.find(brush=>brush.id===id);
        if(curated)setBrushSettings(previous=>applyCuratedBrush(curated,previous));
        else if(paper)setBrushSettings(previous=>applyPaperRocketsBrush(paper,previous));
        else if(lab)setBrushSettings(previous=>applyLabBrush(lab,previous));
        else throw new Error(`BrushBookPanel: unknown brush "${id}" at ${item.bookId}.`);
        haptics.trigger('medium');setTool('brush');return;
      }
      case 'brush.pressure.toggle':
        if(!setBrushSettings)throw new Error('BrushBookPanel: pressure callback is unavailable.');
        setBrushSettings(previous=>({...previous,pressureSensitivity:Boolean(value)}));return;
      case 'brush.smoothing':{
        if(!setBrushSettings)throw new Error('BrushBookPanel: smoothing callback is unavailable.');
        const n=Number(value);
        setBrushSettings(previous=>({...previous,smoothingStrength:n/100,smoothingAlgorithm:n>0&&previous.smoothingAlgorithm==='none'?'streamline':n===0?'none':previous.smoothingAlgorithm}));
        return;
      }
      case 'brush.opacity':
        if(!setBrushSettings)throw new Error('BrushBookPanel: opacity callback is unavailable.');
        setBrushSettings(previous=>({...previous,opacity:Number(value)/100}));return;
      case 'brush.size.display':
        if(!setBrushSettings)throw new Error('BrushBookPanel: size callback is unavailable.');
        setBrushSettings(previous=>({...previous,size:worldSizeFromDisplay(Number(value),previous)}));setTool?.('brush');return;
      case 'brush.size.mm':
        if(!setBrushSettings)throw new Error('BrushBookPanel: size callback is unavailable.');
        setBrushSettings(previous=>({...previous,size:Number(value)/1000}));setTool?.('brush');return;
      case 'brush.saved.edit':{
        const saved=savedBrushes.find(brush=>brush.id===selectedSavedBrush);
        if(!saved||!setBrushSettings)return;
        const previous=settings;
        applySaved(saved);
        setEditor({savedId:saved.id,previous,name:saved.name});openSheetId('brush-editor');
        return;
      }
      case 'brush.saved.create':{
        const entry:SavedBrush={id:`mb${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`,name:brushName||'Brush',settings:snapshot(settings)};
        persistSaved([...savedBrushes,entry].slice(-MY_BRUSHES_MAX));haptics.trigger('light');return;
      }
      case 'brush.saved.apply':{
        const id=String((extra as {row?:{id?:string}}|undefined)?.row?.id??value);
        const brush=savedBrushes.find(candidate=>candidate.id===id);
        if(!brush)throw new Error(`BrushBookPanel: saved brush "${id}" is unavailable.`);
        applySaved(brush);return;
      }
      case 'brush.saved.rename.open':{
        if(!selectedSavedBrush)throw new Error('BrushBookPanel: no saved brush is selected for rename.');
        setSavedBrushRenameOpen(true);return;
      }
      case 'brush.saved.rename.name':setRenameName(String(value));return;
      case 'brush.saved.rename.save':{
        if(!selectedSavedBrush)throw new Error('BrushBookPanel: no saved brush is selected for rename.');
        const name=renameName.trim()||savedBrushes.find(brush=>brush.id===selectedSavedBrush)?.name||'Brush';
        persistSaved(savedBrushes.map(brush=>brush.id===selectedSavedBrush?{...brush,name}:brush));
        setRenameName(name);setSavedBrushRenameOpen(false);setSavedBrushMenuOpen(false);return;
      }
      case 'brush.saved.delete':{
        if(!selectedSavedBrush)throw new Error('BrushBookPanel: no saved brush is selected for deletion.');
        persistSaved(savedBrushes.filter(brush=>brush.id!==selectedSavedBrush));
        setSelectedSavedBrush(undefined);setSavedBrushMenuOpen(false);setSavedBrushRenameOpen(false);return;
      }
      case 'brush.saved.options.close':setSavedBrushMenuOpen(false);setSavedBrushRenameOpen(false);return;
      default:throw new Error(`BrushBookPanel: unexpected Brush action "${action}" at ${item.bookId}.`);
    }
  };

  const onNavigate=(go:string)=>{
    if(go==='brush-size'){openSheetId('size');return;}
    // 'Advanced brush settings' (owner 2026-11-22): opens Brush Studio for the brush in hand.
    if(go==='brush-editor'){
      if(!setBrushSettings)throw new Error('BrushBookPanel: Brush Studio needs the brush settings callback.');
      setEditor({previous:settings,name:brushName||'Brush'});setTool?.('brush');openSheetId('brush-editor');return;
    }
    throw new Error(`BrushBookPanel: unexpected Brush navigation to "${go}".`);
  };
  const renderWidget=(item:BookMenuItem)=>{
    if(item.widget==='brush-catalogue'){
      return <BookBrushChoices key={`${item.bookId}:${visibleGroup}`} item={item} group={visibleGroup} selectedId={selectedId}
        tint={previewUsesColour?previewColour:undefined} disabled={!setBrushSettings||!setTool}
        onSelect={id=>onAction('brush.select',id,item)} />;
    }
    if(item.widget==='saved-brush-list'){
      return <BookSavedBrushes key={item.bookId} item={item} brushes={savedBrushes} disabled={!setBrushSettings}
        onApply={applySaved} onHold={holdSaved} />;
    }
    throw new Error(`BrushBookPanel: unexpected Brush widget "${item.widget}" at ${item.bookId}.`);
  };

  const editorSaving=Boolean(editor?.savedId&&savedBrushes.some(brush=>brush.id===editor.savedId));
  const saveEditor=()=>{
    if(!editor)return;
    if(editorSaving)persistSaved(savedBrushes.map(brush=>brush.id===editor.savedId?{...brush,settings:snapshot(settings)}:brush));
    else{
      if(savedBrushes.length>=MY_BRUSHES_MAX)return;
      persistSaved([...savedBrushes,{id:`mb${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`,name:editor.name,settings:snapshot(settings)}]);
    }
    haptics.trigger('light');setEditor(undefined);openSheetId('brushes');
  };
  const cancelEditor=()=>{
    if(editor)setBrushSettings?.(editor.previous);
    setEditor(undefined);openSheetId('brushes');
  };
  return <>
    <MenuPanel sheetId="brushes" resolved={resolved} trigger="tool-brush">
      <BookMenuItems items={resolved.items} resolved={resolved} onAction={onAction}
        onNavigate={go=>onNavigate(go)} renderWidget={renderWidget} />
    </MenuPanel>
    {editor&&setBrushSettings&&<BrushEditorPanel settings={settings} setBrushSettings={setBrushSettings} engine={engine} session={editor}
      saveLabel={editorSaving?'Save':savedBrushes.length>=MY_BRUSHES_MAX?'Full':'Save new'}
      saveBlocked={!editorSaving&&savedBrushes.length>=MY_BRUSHES_MAX} onSave={saveEditor} onCancel={cancelEditor} />}
  </>;
};
