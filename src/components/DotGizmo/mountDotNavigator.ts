import * as THREE from 'three';
import { mountDotDetails, rotationTicks } from './dot-details.js';
import { buildDotSvg, type Handle } from './appearance.js';
import { copyPose, transformDelta, unitsPerPixel, snap, modes } from './math';
import type { DotPort, DotOptions, DotController, SelectionPose } from './types';

let instanceCount=0;
/** Mount only the approved tripod. The host owns the scene, renderer, selection and history. */
export function mountDotNavigator(svg:SVGSVGElement, port:DotPort, initial:DotOptions={}):DotController {
  let options={variant:'dot',mode:'orbit',space:'world',moveSnap:0,turnSnapDegrees:0,...initial} as Required<Omit<DotOptions,'onModeChange'>> & Pick<DotOptions,'onModeChange'>;
  const filterId=`dot-nav-shadow-${++instanceCount}`;
  let disposed=false, hover:{i:number;sign:number}|null=null;
  let gesture:null|{id:number;x:number;y:number;lastX:number;lastY:number;hit:Handle|null;hub:boolean;moved:boolean;begun:boolean;start:SelectionPose|null;previous:SelectionPose|null;cameraQ:THREE.Quaternion;k:number;angle:number;axisLock?:THREE.Vector3|null}=null;
  const listeners=new AbortController();
  const details=mountDotDetails(svg, {
    mode:()=>options.mode,
    canEdit:()=>!!port.read().selection,
    axisName:(i:number)=>options.variant==='dot2'?['Side','Up','Front'][i]:['X','Y','Z'][i],
    read:(m:string,i:number)=>{
      const p=port.read().selection;if(!p)return 0;
      return m==='turn'?THREE.MathUtils.radToDeg(new THREE.Euler().setFromQuaternion(p.quaternion).toArray()[i] as number):(m==='size'?p.scale:p.position).getComponent(i);
    },
    apply:(m:'move'|'turn'|'size',i:number,value:number)=>{
      const p=port.read().selection;if(!p)throw Error('No selection');
      const next=copyPose(p);
      if(m==='turn'){const e=new THREE.Euler().setFromQuaternion(p.quaternion);const values=[e.x,e.y,e.z];values[i]=THREE.MathUtils.degToRad(value);next.quaternion.setFromEuler(new THREE.Euler(values[0],values[1],values[2]));}
      else (m==='size'?next.scale:next.position).setComponent(i,value);
      port.begin({mode:m,axis:(['x','y','z'] as const)[i]});
      try{port.transform(transformDelta(p,next));port.commit();draw()}catch(error){port.cancel();throw error}
    },
    isInteracting:()=>!!gesture,
    cancelPointer:()=>cancel(),
    onEditPivot:port.editPivot?()=>port.editPivot!():undefined,
    onOptions:port.openOptions?()=>port.openOptions!():undefined
  });
  const point=(e:PointerEvent)=>{const m=svg.getScreenCTM();return m?new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse()):null};
  const draw=()=>{
    if(disposed)return;
    const state=port.read();state.camera.updateMatrixWorld();
    const built=buildDotSvg({filterId,camera:state.camera,target:state.selection,mode:options.mode,variant:options.variant,space:options.space,hover,active:gesture?{hit:gesture.hit,type:gesture.hub?'hub':'axis'}:null});
    const ticks=options.mode==='turn'&&gesture?.moved&&gesture.hit?rotationTicks(gesture.hit):'';
    svg.innerHTML=(built.svg+ticks).replace(/data-kind="/g,'pointer-events="all" data-kind="');
  };
  const pick=(p:DOMPoint)=>{
    const state=port.read();
    const hs=buildDotSvg({filterId,camera:state.camera,target:state.selection,mode:options.mode,variant:options.variant,space:options.space}).handles;
    const near=hs.map(h=>({h,d:Math.hypot(p.x-h.p.x,p.y-h.p.y),front:h.p.depth>=-.04})).filter(v=>v.d<19.38*(v.h.sign>0?1.8:1.45)).sort((a,b)=>a.d-b.d);
    return near.length?(near.find(c=>c.front&&c.d<=near[0].d+19.38*.4)||near[0]).h:null;
  };
  const release=()=>{const g=gesture;gesture=null;if(g&&svg.hasPointerCapture(g.id))svg.releasePointerCapture(g.id);draw()};
  const cancel=()=>{if(!gesture)return;try{if(gesture.begun)port.cancel()}finally{release()}};
  const down=(e:PointerEvent)=>{
    if(gesture||e.button!==0)return;
    if(!(e.target instanceof Element)||!e.target.closest('[data-kind]'))return;
    const p=point(e);if(!p)return;
    const state=port.read();state.camera.updateMatrixWorld();
    let hit=pick(p);const r=Math.hypot(p.x-150,p.y-150);
    const front=hit&&hit.sign>0&&hit.p.depth>=-.04&&Math.hypot(p.x-hit.p.x,p.y-hit.p.y)<19.38*.75;
    const hub=r<=13.68*1.15||(r<=13.68*1.8&&!front);
    if(hub)hit=null;
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,hit,hub,moved:false,begun:false,start:state.selection?copyPose(state.selection):null,previous:state.selection?copyPose(state.selection):null,cameraQ:state.camera.quaternion.clone(),k:unitsPerPixel(state.camera,state.distance,state.viewportHeight,state.orthographicHeight),angle:Math.atan2(p.y-150,p.x-150)};
    svg.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation();draw();
  };
  const move=(e:PointerEvent)=>{
    const g=gesture;
    if(!g){const p=point(e);const h=p?pick(p):null;hover=h?{i:h.i,sign:h.sign}:null;draw();return}
    if(e.pointerId!==g.id)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(!g.moved&&Math.hypot(dx,dy)<4)return;
    if(options.mode!=='orbit'&&!g.start&&(g.hub||g.hit))return;
    g.moved=true;
    if(!g.begun){port.begin({mode:options.mode,axis:g.hit?(['x','y','z'] as const)[g.hit.i]:null});g.begun=true}
    const ddx=e.clientX-g.lastX,ddy=e.clientY-g.lastY;
    g.lastX=e.clientX;g.lastY=e.clientY;
    if(options.mode==='orbit'||(!g.hub&&!g.hit)){port.orbit(-ddx*.0062,ddy*.0062);draw();return}
    if(!g.start||!g.previous)return;
    const next=copyPose(g.start),right=new THREE.Vector3(1,0,0).applyQuaternion(g.cameraQ),up=new THREE.Vector3(0,1,0).applyQuaternion(g.cameraQ);
    const h=g.hit;
    if(options.mode==='move'){
      if(h){let amount=(dx*(h.p.x-150)/h.p.rad+dy*(h.p.y-150)/h.p.rad)*g.k/Math.max(.3,h.p.len);amount=snap(amount,options.moveSnap);next.position.addScaledVector(h.dir,amount)}
      else{
        // Same ten-degree axis rail as the sandbox center drag.
        if(g.axisLock===undefined&&Math.hypot(dx,dy)>=10){
          g.axisLock=null;let best=Math.cos(10*Math.PI/180);const inv=g.cameraQ.clone().invert();
          for(const v of [new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0),new THREE.Vector3(0,0,1)]){
            const p=v.clone().applyQuaternion(inv),len=Math.hypot(p.x,p.y);if(len<.3)continue;
            const cos=Math.abs(dx*p.x/len-dy*p.y/len)/Math.hypot(dx,dy);if(cos>best){best=cos;g.axisLock=v}
          }
        }
        if(g.axisLock){const p=g.axisLock.clone().applyQuaternion(g.cameraQ.clone().invert()),len=Math.hypot(p.x,p.y);next.position.addScaledVector(g.axisLock,(dx*p.x/len-dy*p.y/len)*g.k/len)}
        else if(g.axisLock===null)next.position.addScaledVector(right,dx*g.k).addScaledVector(up,-dy*g.k);
        for(const c of ['x','y','z'] as const)next.position[c]=snap(next.position[c],options.moveSnap);
      }
    } else if(options.mode==='turn'){
      if(h){const p=point(e);if(!p)return;let a=Math.atan2(p.y-150,p.x-150)-g.angle;while(a>Math.PI)a-=Math.PI*2;while(a< -Math.PI)a+=Math.PI*2;
        let deg=-THREE.MathUtils.radToDeg(a)*(h.p.depth>=0?1:-1);
        if(options.turnSnapDegrees)deg=snap(deg,options.turnSnapDegrees);else{const near=snap(deg,15);if(Math.abs(deg-near)<4)deg=near}
        next.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(h.dir,THREE.MathUtils.degToRad(deg)));
      }else{
        const yaw=THREE.MathUtils.degToRad(snap(-dx*.5,options.turnSnapDegrees)),pitch=THREE.MathUtils.degToRad(snap(-dy*.5,options.turnSnapDegrees));
        next.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw).multiply(new THREE.Quaternion().setFromAxisAngle(right,pitch)));
      }
    }else if(options.mode==='size'){
      if(h){const axis=(['x','y','z'] as const)[h.i];const along=ddx*(h.p.x-150)/h.p.rad+ddy*(h.p.y-150)/h.p.rad;next.scale.copy(g.previous.scale);next.scale[axis]=THREE.MathUtils.clamp(next.scale[axis]*Math.exp(along*.006),.15,4)}
      else{next.scale.copy(g.previous.scale).multiplyScalar(Math.exp(-ddy*.006));for(const c of ['x','y','z'] as const)next.scale[c]=THREE.MathUtils.clamp(next.scale[c],.15,4)}
    }
    const delta=transformDelta(g.previous,next);g.previous=next;
    port.transform(delta);const axis=h?h.i:0;const p=h?h.p:{x:150,y:150};details.feedback(options.mode,axis,p.x,p.y);port.readout?.(`${options.mode}: ${next.position.toArray().map(v=>v.toFixed(2)).join(', ')}`);draw();
  };
  const end=(e:PointerEvent)=>{
    const g=gesture;if(!g||e.pointerId!==g.id)return;
    details.end();
    try{if(g.begun)port.commit();else if(g.hit)port.face(g.hit.dir.clone());else if(g.hub){options.mode=modes[(modes.indexOf(options.mode)+1)%4];options.onModeChange?.(options.mode)}}finally{release()}
  };
  svg.setAttribute('viewBox','0 0 300 300');svg.setAttribute('aria-label','Dot navigator');
  svg.style.cssText='width:min(290px,42vw,42vh);height:min(290px,42vw,42vh);touch-action:none;overflow:visible;pointer-events:none;user-select:none;font-family:Geist,system-ui,sans-serif';
  svg.addEventListener('pointerdown',down,{signal:listeners.signal});svg.addEventListener('pointermove',move,{signal:listeners.signal});svg.addEventListener('pointerup',end,{signal:listeners.signal});
  svg.addEventListener('pointercancel',cancel,{signal:listeners.signal});svg.addEventListener('lostpointercapture',cancel,{signal:listeners.signal});
  svg.addEventListener('pointerleave',()=>{if(!gesture){hover=null;draw()}},{signal:listeners.signal});
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()};window.addEventListener('keydown',key,{signal:listeners.signal});
  const unsubscribe=port.subscribe(draw);draw();
  return {setOptions(next){details.close();cancel();options={...options,...next};draw()},refresh:draw,dispose(){if(disposed)return;try{cancel()}finally{disposed=true;listeners.abort();details.dispose();unsubscribe();svg.innerHTML=''}}};
}
