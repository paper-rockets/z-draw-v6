// Isolated verification fixture, never mounted by App.
import React from 'react';
import {MenuFrame,MenuSlider,MenuSwitch,MenuRow} from './menuKit';
export function ControlsSample(){
 const [value,setValue]=React.useState(10),[checked,setChecked]=React.useState(false),[rows,setRows]=React.useState(0);
 React.useEffect(()=>{(window as any).__kitControls={value,checked,setRows};},[value,checked]);
 return <MenuFrame bookId="kit-verification" title="Controls" icon="settings" style={{left:16,top:16,width:320,height:240}} onClose={()=>{}}>
  <MenuSlider bookId="kit-verification.size" action="verification.size" label="Brush size" value={value} onChange={setValue} min={0} max={20} step={2} unit="mm"/>
  <MenuSwitch bookId="kit-verification.switch" label="Enabled" checked={checked} onChange={setChecked}/>
  {Array.from({length:rows},(_,i)=><MenuRow key={i} bookId={'kit-verification.row'+i} label={'Row '+i}/>)}
 </MenuFrame>;
}
