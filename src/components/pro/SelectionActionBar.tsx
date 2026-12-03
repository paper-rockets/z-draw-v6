import React from 'react';

import { QuietSelectionStrip } from './QuietSelectionStrip';
import type {SelectionWorkspaceActions} from './SelectionWorkspaceBook';

export interface SelectionInfo {
  type: 'model' | 'stroke';
  id: string;
  name: string;
}

interface SelectionActionBarProps extends Pick<SelectionWorkspaceActions,'onSelectFilter'|'onSelectAll'|'onCopy'|'onPaste'|'onStamp'> {
  selection: SelectionInfo | null;
  onClone: () => void;
  onDelete: () => void;
  onResetTransform?: () => void;
  onDeselect: () => void;
  /** Lines only: opens the shared More tools area at the line tools (Liquify, Loft, Smooth). */
  onMoreTools?: () => void;
  /** New layout only: copy of the lines flipped across the middle of the scene. */
  onMirror?: () => void;
  /** Lines only: select everything that is not selected now. */
  onInvert?: () => void;
  selectionFilter?: import('../../types').TransformTargetScope;
  clipboardReady?: boolean;
  guideAvailable?: boolean;
  autoSelectAvailable?:boolean;
  stampActive?:boolean;
  onMirrorAxis?:(axis:'x'|'y'|'z')=>void;
  mirrorAxes?:Array<'x'|'y'|'z'>;
  theme?: 'light' | 'dark';
}

const barButton: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 44,
  padding: '0 12px',
  borderRadius: 14,
  fontSize: 14,
  fontWeight: 500,
};

export const SelectionActionBar: React.FC<SelectionActionBarProps> = ({
  selection,
  onClone,
  onDelete,
  onResetTransform,
  onDeselect,
  onMoreTools,
  onMirror,
  onInvert,
  onSelectFilter,onSelectAll,onCopy,onPaste,onStamp,selectionFilter,clipboardReady,guideAvailable,autoSelectAvailable,stampActive,onMirrorAxis,mirrorAxes,
}) => {
  
  if (!selection) return null;
  
    return (
      <QuietSelectionStrip selection={selection} onClone={onClone} onMirror={onMirrorAxis??(onMirror?axis=>{if(axis==='x')onMirror();}:undefined)} onInvert={onInvert} onDelete={onDelete}
        onResetTransform={onResetTransform} onDeselect={onDeselect} onMoreTools={onMoreTools}
        onSelectFilter={onSelectFilter} onSelectAll={onSelectAll} onCopy={onCopy} onPaste={onPaste} onStamp={onStamp}
        selectionFilter={selectionFilter} clipboardReady={clipboardReady} guideAvailable={guideAvailable}
        autoSelectAvailable={autoSelectAvailable} stampActive={stampActive} mirrorAxes={mirrorAxes??(onMirrorAxis?['x','y','z']:onMirror?['x']:[])} />
    );
};
