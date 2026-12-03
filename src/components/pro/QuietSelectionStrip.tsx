import React from 'react';
import {createPortal} from 'react-dom';
import {pickDockRow} from '../DotGizmo/pickDock';
import type { SelectionInfo } from './SelectionActionBar';
import {SelectionWorkspaceBook} from './SelectionWorkspaceBook';
import type {SelectionWorkspaceActions} from './SelectionWorkspaceBook';
import {MenuStrip} from '../menuKit/MenuStrip';
import {MenuButton} from '../menuKit/MenuButton';
import {MenuNote} from '../menuKit/MenuNote';
import {haptics} from '../../utils/haptics';
import type {TransformTargetScope} from '../../types';

export interface QuietSelectionStripProps extends Omit<SelectionWorkspaceActions,'onMirror'> {
  selection: SelectionInfo;
  onClone: () => void;
  onMirror?: (axis:'x'|'y'|'z') => void;
  onInvert?: () => void;
  onDelete: () => void;
  onResetTransform?: () => void;
  onDeselect: () => void;
  onMoreTools?: () => void;
  selectionFilter?:TransformTargetScope;
  clipboardReady?:boolean;
  guideAvailable?:boolean;
  autoSelectAvailable?:boolean;
  stampActive?:boolean;
  mirrorAxes?:Array<'x'|'y'|'z'>;
}

/** Selection actions now live in the book workspace anchored to this contextual strip. */
export const QuietSelectionStrip: React.FC<QuietSelectionStripProps> = ({
  selection,onClone,onMirror,onInvert,onDelete,onResetTransform,onDeselect,
  onSelectFilter,onSelectAll,onCopy,onPaste,onStamp,selectionFilter:currentFilter,clipboardReady,guideAvailable,autoSelectAvailable,stampActive,mirrorAxes,
}) => {
  const [workspaceOpen,setWorkspaceOpen]=React.useState(false);
  const workspaceButtonRef=React.useRef<HTMLButtonElement|null>(null);
  React.useEffect(()=>{
    if(!workspaceOpen)return;
    document.documentElement.setAttribute('data-selection-book-open','');
    return()=>document.documentElement.removeAttribute('data-selection-book-open');
  },[workspaceOpen]);
  // Owner 2026-11-19 ("move all of these combined together up there"): the strip sits in the top bar (pickDock.ts), row 1.
  const dockRow=pickDockRow(1);
  const selectionFilter=currentFilter??(selection.type==='stroke'?'selected_strokes':'model');
  const strip=(
    <div onPointerDown={e=>e.stopPropagation()} onPointerMove={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}
      onPointerCancel={e=>e.stopPropagation()} data-selection-action-bar="" data-keep-panels="" className="zd-selection-bar">
      <MenuStrip testId="selection-strip" bookId="selection-strip" menuId="selection-strip" aria-label="Selection actions" style={{position:'relative',width:'max-content',flexDirection:'row',alignItems:'center',maxWidth:'calc(100vw - 32px)'}}
        bookValues={{'selection-summary':selection.name,'selection-kind':selection.type==='stroke'?'lines':'model','selection-ready':true}}>
        <MenuNote bookId="selection-strip.selection-summary">{selection.name}</MenuNote>
        <MenuButton ref={workspaceButtonRef} testId="select-workspace" aria-label="Selection actions and filters" label="Actions"
          onClick={e=>{e.stopPropagation();setWorkspaceOpen(open=>!open);}}/>
        {selection.type==='model'&&onResetTransform&&<MenuButton testId="select-reset" aria-label="Reset position" label="Reset"
          onClick={e=>{e.stopPropagation();haptics.trigger('light');onResetTransform();}}/>}
      </MenuStrip>
    </div>);
  return <>
    {dockRow?createPortal(strip,dockRow):strip}
    {/* Pointer events inside the Actions menu must not reach the drawing area: a tap on a menu row counted as a tap on empty space and cleared the selection. */}
    <div style={{display:'contents'}} onPointerDown={e=>e.stopPropagation()} onPointerMove={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()} onPointerCancel={e=>e.stopPropagation()}>
    <SelectionWorkspaceBook isOpen={workspaceOpen} selection={selection} triggerRef={workspaceButtonRef} selectionFilter={selectionFilter}
      onClose={()=>setWorkspaceOpen(false)} onClone={onClone} onMirror={onMirror}
      onInvert={onInvert} onDelete={onDelete} onDeselect={onDeselect}
      onSelectFilter={onSelectFilter} onSelectAll={onSelectAll} onCopy={onCopy} onPaste={onPaste} onStamp={onStamp}
      clipboardReady={clipboardReady} guideAvailable={guideAvailable} autoSelectAvailable={autoSelectAvailable} stampActive={stampActive} mirrorAxes={mirrorAxes}/>
    </div>
  </>;
};
