import type { DotMode } from './types';
import type { Handle } from './appearance';
export function rotationTicks(handle:Handle|null,hand?:number):string;
export interface DetailHooks {
  mode():DotMode;
  canEdit():boolean;
  axisName(axis:number):string;
  read(mode:DotMode,axis:number):number;
  apply(mode:'move'|'turn'|'size',axis:number,value:number):void;
  isInteracting?():boolean;
  cancelPointer():void;
  onEditPivot?:()=>void;
  onOptions?:()=>void;
}
export function mountDotDetails(svg:SVGSVGElement,hooks:DetailHooks):{
  feedback(mode:DotMode,axis:number,x:number,y:number):void;
  end():void;close():void;dispose():void;
};
