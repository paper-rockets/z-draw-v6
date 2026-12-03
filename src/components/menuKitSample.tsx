// Phase 4 verification surface only. The app's Erase menu is not migrated here.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {MenuFrame} from './menuKit/MenuFrame';
import {MenuTiles} from './menuKit/MenuTiles';
import {MenuNote} from './menuKit/MenuNote';
import {APP_LAYOUT,editorColourVars,menuStyleVars} from './pro/appLayout';
import {loadBook,isShown} from '../../layout-studio/menu-book-runtime.mjs';
import '../../layout-studio/menu-kit.css';
import {ControlsSample} from './menuKitControlsSample';
import {WorkLossDecisionSheet} from './WorkLossDecisionSheet';

function AlertSample(){
 const params=new URLSearchParams(location.search);
 const [open,setOpen]=React.useState(false),[busy,setBusy]=React.useState(params.has('busy'));
 const counts=React.useRef({save:0,replace:0,cancel:0});
 const finish=(key:keyof typeof counts.current)=>{counts.current[key]++;setOpen(false);};
 React.useEffect(()=>{(window as any).__alertSample={ready:true,setBusy,counts:counts.current};},[]);
 return <><button data-testid="alert-opener" onClick={()=>setOpen(true)}>Open alert</button>
  <WorkLossDecisionSheet isOpen={open} busy={busy} hideSaveOption={params.has('hide-save')}
   title="Clear drawing?" description="This removes every line, model, added shape, layer and sky, and goes back to the starting look."
   actionLabel="Clear drawing" onSave={()=>finish('save')} onReplace={()=>finish('replace')} onCancel={()=>finish('cancel')}/></>;
}

async function start(){
 if(!APP_LAYOUT)throw Error('Sample requires the current editor layout');
 const layout=APP_LAYOUT;
 for(const [key,value]of Object.entries({...editorColourVars(layout.colours),...menuStyleVars(layout.menuStyle)}))document.documentElement.style.setProperty(key,value);
 document.body.style.margin='0';
 const book=await loadBook('/layout-studio/');
 function Sample(){
  const [mode,setMode]=React.useState('partial'),[closed,setClosed]=React.useState(false);
  const frame=React.useRef<HTMLElement>(null);
  const resolved=book.getState('erase',{mode}),choice=resolved.items.find(item=>item.id==='mode');
  const [position,setPosition]=React.useState<React.CSSProperties>({});
  React.useLayoutEffect(()=>{
   const place=()=>{
    const width=Math.min(layout.menuStyle?.width||320,innerWidth-16);
    const height=Math.min(frame.current?.scrollHeight||0,innerHeight-16);
    setPosition({width,maxHeight:innerHeight-16,left:Math.max(8,(innerWidth-width)/2),top:Math.max(8,(innerHeight-height)/2)});
   };
   place();addEventListener('resize',place);return()=>removeEventListener('resize',place);
  },[mode,closed]);
  React.useEffect(()=>{(window as any).__kitSample={ready:true,mode,closed};},[mode,closed]);
  if(closed)return null;
  return <MenuFrame ref={frame} bookId={resolved.id} menuId={resolved.menuId} title={resolved.title} icon={resolved.icon} onClose={()=>setClosed(true)} style={position}>
   <MenuTiles bookId={choice.bookId} action={choice.action} label={choice.words} columns={choice.columns} value={mode} choices={choice.choices.map(item=>({value:item.value,label:item.words,action:item.action}))} onChange={setMode}/>
   {resolved.items.filter(item=>item.kind==='note'&&isShown(item,resolved.values)).map(item=><MenuNote key={item.bookId} bookId={item.bookId}>{item.words}</MenuNote>)}
  </MenuFrame>;
 }
 await document.fonts.load("500 15px 'Geist Variable'");
 const params=new URLSearchParams(location.search);
 createRoot(document.querySelector('#root')!).render(params.has('work-loss')?<AlertSample/>:params.has('controls')?<ControlsSample/>:<Sample/>);
}
start().catch(error=>{document.querySelector('#root')!.textContent=error.message;throw error;});
