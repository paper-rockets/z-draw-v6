// Data resolution shared by the editor, app and audit scripts. No DOM or engine.
export const MENU_VIEWPORTS={landscape:{width:1333,height:800},portrait:{width:800,height:1333}};
// 'panes' (owner 2026-11-22, Brush Studio): one pane per tab, all drawn in the same spot so the menu never changes height.
export const BLOCK_KINDS=new Set(['row','switch','slider','pills','tiles','swatches','radio','section','button','field','note','list','row-group','panes']);
export const DEFAULT_HIDES=['selection-actions','clipboard','guide-controls','guide-segments','gizmo'];
export const readValue=(values,key)=>key in values?values[key]:key.split('.').reduce((v,k)=>v?.[k],values);
export const words=(text,values={})=>String(text??'').replace(/\{([^}]+)\}/g,(_,key)=>String(readValue(values,key)??''));
export const itemValue=(item,values)=>readValue(values,item.valueKey||item.id)??item.value;
// A row condition is {field, equals} or {field, notEquals}; a list of them must all hold (owner 2026-11-13: Brush rows hide when the bar has them).
const conditionHolds=(c,values)=>{const v=readValue(values,c.field);return 'notEquals' in c?v!==c.notEquals:v===c.equals;};
export const isShown=(item,values)=>!item.when||(Array.isArray(item.when)?item.when:[item.when]).every(c=>conditionHolds(c,values));
export const isPrimary=(item,values)=>!item.primary?false:item.primary===true||readValue(values,item.primary.field)===item.primary.equals;
export const isDisabled=(item,values)=>{
 if(item.disabled)return true;
 const condition=item.disabledWhen;
 if(!condition)return false;
 if(condition.empty===true)return !String(readValue(values,condition.field)??'').trim();
 if(Object.hasOwn(condition,'equals'))return readValue(values,condition.field)===condition.equals;
 if(Object.hasOwn(condition,'notEquals'))return readValue(values,condition.field)!==condition.notEquals;
 if(condition.truthy===true)return !readValue(values,condition.field);
 if(condition.truthy===false)return Boolean(readValue(values,condition.field));
 return false;
};
export function walkItems(items,visit,path=''){
 for(const item of items||[]){const id=path?`${path}.${item.id}`:item.id;visit(item,id);walkItems(item.items,visit,id);}
}
export function makeBook(files){
 const menus=files.flatMap(file=>file.menus||[]),byMenu=new Map(),byState=new Map(),issues=[];
 for(const menu of menus){
  if(byMenu.has(menu.id))issues.push(`Duplicate menu ${menu.id}`);byMenu.set(menu.id,menu);
  if(!menu.title||!menu.icon||!['normal','wide'].includes(menu.width))issues.push(`Incomplete menu ${menu.id}`);
  const inspect=(items,page)=>{
   const ids=new Set();walkItems(items,(item,id)=>{
    if(!item.id||ids.has(id))issues.push(`${menu.id}/${page}: duplicate or absent item ${id}`);ids.add(id);
    if(!BLOCK_KINDS.has(item.kind)||typeof item.words!=='string')issues.push(`${menu.id}/${page}/${id}: invalid block`);
    if(item.disabledWhen&&(typeof item.disabledWhen.field!=='string'||(!item.disabledWhen.empty&& !Object.hasOwn(item.disabledWhen,'equals')&&!Object.hasOwn(item.disabledWhen,'notEquals')&&!Object.hasOwn(item.disabledWhen,'truthy'))))issues.push(`${menu.id}/${page}/${id}: invalid disabledWhen condition`);
    if(!['section','note','row-group','panes'].includes(item.kind)&&item.interactive!==false&&!item.action&&!item.go&&!item.widget&&!item.choices?.every(choice=>choice.action||choice.go))issues.push(`${menu.id}/${page}/${id}: no action or destination`);
    if(['pills','tiles','swatches','radio'].includes(item.kind)&&!Array.isArray(item.choices))issues.push(`${menu.id}/${page}/${id}: no choices`);
   });
  };
  inspect(menu.items,'root');for(const [page,value]of Object.entries(menu.pages||{}))inspect(value.items,page);
  for(const state of menu.states||[]){
   if(byState.has(state.id))issues.push(`Duplicate state ${state.id}`);
   if(state.page&&!menu.pages?.[state.page])issues.push(`${state.id}: missing page ${state.page}`);
   byState.set(state.id,{menu,state});
  }
 }
 const getState=(id,overrides={})=>{
  const entry=byState.get(id)||{menu:byMenu.get(id),state:byMenu.get(id)?.states?.[0]};
  if(!entry.menu||!entry.state)return null;
  const {menu,state}=entry,page=menu.pages?.[state.page],values={};
  walkItems([...menu.items||[],...page?.items||[]],item=>{if(item.value!==undefined)values[item.valueKey||item.id]=item.value;});
  walkItems([...menu.items||[],...page?.items||[]],item=>{
   const choice=item.choices?.find(choice=>choice.go&&(choice.go===state.id||choice.go===state.page||choice.go===page?.back));
   if(choice)values[item.valueKey||item.id]=choice.value;
  });
  Object.assign(values,state.values||{},overrides);
  const decorate=(items,prefix)=>items.map(item=>({...item,bookId:`${prefix}.${item.id}`,items:item.items?decorate(item.items,`${prefix}.${item.id}`):undefined}));
  return {...menu,...state,menuId:menu.id,title:state.title||page?.title||menu.title,values,
   icon:menu.iconMap?.values?.[readValue(values,menu.iconMap.field)]||menu.icon,
   hides:menu.hides||(['strip','toast'].includes(menu.surface)?[]:DEFAULT_HIDES),back:page?.back??menu.back,
   items:[...decorate(menu.items||[],menu.id),...decorate(page?.items||[],`${menu.id}.${state.page}`)]};
 };
 const destination=(go,current)=>{
  if(byState.has(go))return go;
  if(byMenu.has(go))return byMenu.get(go).states?.[0]?.id;
  const menu=byMenu.get(current.menuId);
  return menu?.states.find(state=>state.page===go)?.id||null;
 };
 return {menus,states:[...byState.keys()],byMenu,byState,issues,getState,destination};
}
export async function loadBook(base='./',fetcher=fetch){
 const index=await fetcher(`${base}menu-book/index.json`).then(r=>{if(!r.ok)throw new Error('Menu book index could not load');return r.json();});
 const files=await Promise.all(index.files.map(file=>fetcher(`${base}menu-book/${file}`).then(r=>{if(!r.ok)throw new Error(`Menu book ${file} could not load`);return r.json();})));
 const book=makeBook(files);if(book.issues.length)throw new Error(book.issues.join('\n'));return book;
}
export async function loadCatalogue(base='./',fetcher=fetch){
 const index=await fetcher(`${base}menu-book/catalogue-index.json`).then(r=>r.json());
 return Object.fromEntries(await Promise.all(Object.entries(index.sources).map(async([key,paths])=>[key,(await Promise.all(paths.map(path=>fetcher(`${base}menu-book/${path}`).then(r=>r.json())))).flat()])));
}
export function listRows(item,values,catalogue={}){
 let rows=item.dataKey?readValue(values,item.dataKey):undefined;
 const source=catalogue[item.source]||[],samples=item.sample||[];
 if(rows===undefined)rows=source.length?source:samples;
 rows=rows.map((row,index)=>typeof row==='string'?(source.find(r=>r.id===row)||samples.find(r=>r.id===row)||{id:row,words:row}):({...row,id:row.id||String(index)}));
 rows=rows.map(row=>row.swatchColors?.length===2?{...row,color:'linear-gradient(135deg,'+row.swatchColors[0]+' 50%,'+row.swatchColors[1]+' 50%)'}:row);
 const filter=item.filterKey?String(readValue(values,item.filterKey)||'').toLowerCase():'';
 if(filter)rows=rows.filter(row=>`${row.words} ${row.hint||''}`.toLowerCase().includes(filter));
 // groupKey (owner 2026-11-20, 3D tab Flowers / Orchids / Vines): only rows of the picked group; rows without a group always show.
 const group=item.groupKey?String(readValue(values,item.groupKey)||''):'';
 if(group)rows=rows.filter(row=>!row.group||row.group===group);
 const offset=item.offsetKey?Number(readValue(values,item.offsetKey)||0):0;
 return item.limit?rows.slice(offset,offset+item.limit):rows;
}
export function arrangeItems(items,override){
 if(!override||(!override.order&&!override.rows)||!Array.isArray(items))return items;
 const byId=new Map(items.map(it=>[it.id,it]));
 const result=[];
 const used=new Set();
 if(Array.isArray(override.order)){
  for(const id of override.order){
   if(byId.has(id)&&!used.has(id)){
    result.push(byId.get(id));
    used.add(id);
   }
  }
 }
 for(const it of items){
  if(!used.has(it.id)){
   result.push(it);
  }
 }
 if(Array.isArray(override.rows)&&override.rows.length){
  const rowMap=new Map();
  for(const r of override.rows){
   if(Array.isArray(r)&&r.length>1){
    for(const id of r)rowMap.set(id,r);
   }
  }
  const grouped=[];
  const renderedRow=new Set();
  for(const item of result){
   const group=rowMap.get(item.id);
   if(!group){
    grouped.push(item);
    continue;
   }
   const rowKey=group.join('|');
   if(!renderedRow.has(rowKey)){
    renderedRow.add(rowKey);
    const members=group.map(id=>byId.get(id)).filter(Boolean);
    grouped.push({kind:'row-group',id:`row-${rowKey}`,bookId:`row-${rowKey}`,items:members});
   }
  }
  return grouped;
 }
 return result;
}
// Joined icon bars (owner 2026-11-12, "all mismatch"; Settings look preferred): icon-only controls sit in one joined bar
// like the Settings tabs. A bar holds at most 5; longer runs split into balanced bars (7 -> 4+3).
export const iconColumns=n=>n<=5?n:Math.ceil(n/Math.ceil(n/5));
const soloIcon=item=>(item.kind==='row'||item.kind==='button')&&item.iconOnly&&item.icon;
// Simple menus plan 2026-11-13: a cell word is `short` or `words`: 9 letters or fewer, at most 2 words.
export const cellWord=item=>String(item.short||item.words||'');
export const cellWordOk=item=>{const w=cellWord(item).trim();return w.length>0&&w.length<=9&&w.split(/\s+/).length<=2;};
// Items shown for these values; a row-group keeps only its shown members.
export const shownItems=(items,values)=>items.filter(item=>isShown(item,values)).map(item=>item.kind==='row-group'?{...item,items:(item.items||[]).filter(m=>isShown(m,values))}:item);
// A switch is always its own full-width row (never in a bar). Loose runs of 2 to 4 icon rows/buttons whose cell words fit are joined.
export function joinIconRuns(items){
 const out=[];let run=[];
 const flush=()=>{
  if(run.length>=2&&run.length<=4&&run.every(cellWordOk)){out.push({kind:'row-group',id:`bar-${run[0].id}`,bookId:`${run[0].bookId||run[0].id}-bar`,joined:true,items:run});}
  else out.push(...run);
  run=[];
 };
 for(const item of items){
  if(soloIcon(item))run.push(item);
  else if(item.kind==='row-group'){
   // A row-group written in the book IS the bar: never joined again. Switches leave it and are drawn after it as rows.
   flush();
   // inlineSwitches: the owner wants these switches side by side on ONE line, so the group stays whole.
   if(item.inlineSwitches){const shown=(item.items||[]);if(shown.length)out.push(shown.length===1?shown[0]:item);continue;}
   const switches=(item.items||[]).filter(m=>m.kind==='switch');
   const rest=(item.items||[]).filter(m=>m.kind!=='switch');
   // Only one member shown: a normal full-width row, never a lone small cell. None shown: nothing.
   if(rest.length===1)out.push(rest[0]);else if(rest.length)out.push(switches.length||rest.length!==(item.items||[]).length?{...item,items:rest}:item);
   out.push(...switches);
  }
  else{flush();out.push(item);}
 }
 flush();
 return out;
}
// Tile columns: `columns` from the book when set. Otherwise at most 5 across when every word has 8 letters or fewer, else 4, balanced.
export const iconTileColumns=(item,values)=>{
 if(item.columns)return item.columns;
 const shown=(item.choices||[]).filter(c=>isShown(c,values));
 if(!shown.length)return item.columns;
 const max=shown.every(c=>cellWord(c).length<=8)?5:4;
 return shown.length<=max?shown.length:Math.ceil(shown.length/Math.ceil(shown.length/max));
};
