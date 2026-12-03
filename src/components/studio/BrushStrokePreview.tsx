import React, {useId} from 'react';
import previewRegistry from '../../../layout-studio/brush-previews.json';
import {brushPreviewSvg} from '../../../layout-studio/brush-preview-svg.mjs';

interface BrushStrokePreviewProps {
  brushId:string;
  className?:string;
  lookUrl?:string;
  large?:boolean;
  /** Short wide strip (Brushes menu, owner 2026-11-22): the stroke fills the width, cropped to its middle band. */
  strip?:boolean;
  tint?:string;
}

/** Shape samples made from strokes in the drawing engine. */
export const BrushStrokePreview:React.FC<BrushStrokePreviewProps>=({brushId,className='',lookUrl,large,strip,tint})=>{
  const uniqueId=useId().replace(/:/g,'');
  const svg=brushPreviewSvg(previewRegistry,brushId,uniqueId,lookUrl,{large,strip,tint});
  const viewBox=svg.match(/viewBox="([^"]+)"/)?.[1];
  const inner=svg.replace(/^<svg\b[^>]*>/,'').replace(/<\/svg>$/,'');
  return <svg viewBox={viewBox} preserveAspectRatio={strip?'xMidYMid slice':'xMidYMid meet'}
    className={`h-9 w-full text-current ${className}`} aria-hidden="true" data-brush-preview={brushId}
    dangerouslySetInnerHTML={{__html:inner}} />;
};
