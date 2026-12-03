import React, {useCallback, useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import type {StudioEngine} from '../core/studioEngine';
import {haptics} from '../utils/haptics';
import type {BookMenuItem} from './menuKit/BookMenuItems';
import {lightBallLook, pointerFromView, viewFromPointer} from '../../layout-studio/light-ball.mjs';

/*
 * Studio light controls (lit ball, light from view, colour, shadows, brightness) for the Studio light window.
 * Owner 2026-11-17 (picked option C): the ball-on-a-dome is replaced by a lit ball you drag. The ball is the scene
 * seen from the camera: the bright spot sits where the light comes from on screen and the shadow falls on the other
 * side; dragging past the edge moves the light round behind. The layout editor draws the same ball
 * (layout-studio/light-ball.mjs, used by menu-book-render.mjs); styles in layout-studio/menu-kit.css.
 */

const LOWEST_ELEVATION = 15 * Math.PI / 180;  // the light never goes lower than this, as before
const KEY_STEP = 0.12;
const DEFAULT_DIRECTION = {x: 0.5, y: 0.8, z: 0.55};
type Vec = {x:number;y:number;z:number};

/** Camera axes in the world: right, up and back (towards the person looking). */
function viewAxes(engine: StudioEngine | null) {
  const camera = engine?.camera;
  if (!camera) return {right:new THREE.Vector3(1,0,0),up:new THREE.Vector3(0,1,0),back:new THREE.Vector3(0,0,1)};
  camera.updateMatrixWorld();
  return {
    right:new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0).normalize(),
    up:new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1).normalize(),
    back:new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,2).normalize(),
  };
}

function viewFromWorld(dir: Vec, engine: StudioEngine | null): Vec {
  const {right,up,back} = viewAxes(engine);
  const w = new THREE.Vector3(dir.x,dir.y,dir.z).normalize();
  return {x:w.dot(right),y:w.dot(up),z:w.dot(back)};
}

function worldFromView(view: Vec, engine: StudioEngine | null): Vec {
  const {right,up,back} = viewAxes(engine);
  const w = right.multiplyScalar(view.x).add(up.multiplyScalar(view.y)).add(back.multiplyScalar(view.z)).normalize();
  if (Math.asin(Math.max(-1,Math.min(1,w.y))) < LOWEST_ELEVATION) {
    const flat = Math.hypot(w.x,w.z) || 1;
    return {x:w.x/flat*Math.cos(LOWEST_ELEVATION),y:Math.sin(LOWEST_ELEVATION),z:w.z/flat*Math.cos(LOWEST_ELEVATION)};
  }
  return {x:w.x,y:w.y,z:w.z};
}

export interface StudioLightControls {
  /** Book values for the studio light items. */
  values: {intensity:number; shadowSoftness:'hard'|'soft'; color:string; direction:Vec; preset:string};
  /** Handles studio.light.* actions; returns false for any other action. */
  onAction: (action: string, value: unknown) => boolean;
  /** Draws the lit ball for a book item with widget "light-direction". */
  renderLightBall: (item: BookMenuItem) => React.ReactNode;
  /** Reads the light back from the engine after something else (sky, sun height) moved it. */
  sync: () => void;
}

export function useStudioLightControls(engine: StudioEngine | null, isOpen: boolean): StudioLightControls {
  const ballRef = useRef<HTMLDivElement>(null);
  const initial = engine?.getStudioLightingState?.();
  const [intensity,setIntensity] = useState(initial?.intensity ?? 1.6);
  const [softness,setSoftness] = useState(initial?.softness ?? 0.65);
  const [lightColor,setLightColor] = useState(initial?.color || '#fff6ea');
  const [direction,setDirection] = useState<Vec>(initial?.direction || DEFAULT_DIRECTION);
  const dragging = useRef(false);
  const pending = useRef<Vec|null>(null);
  const frame = useRef<number|null>(null);

  const applyLighting = useCallback((options: {
    intensity?:number; softness?:number; color?:string; direction?:Vec;
  }) => {
    if (!engine) return;
    if (options.intensity !== undefined) engine.setStudioLightIntensity(options.intensity);
    if (options.softness !== undefined) engine.setStudioSoftness(options.softness);
    if (options.color !== undefined) engine.setStudioLightColor(options.color);
    if (options.direction !== undefined) engine.setStudioLightDirection(options.direction);
    engine.markDirty();
  },[engine]);

  /** Moves the light; while dragging, the engine is told at most once per frame. */
  const aim = useCallback((next: Vec)=>{
    setDirection(next);
    pending.current = next;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(()=>{
      frame.current = null;
      if (pending.current) applyLighting({direction:pending.current});
      pending.current = null;
    });
  },[applyLighting]);

  useEffect(()=>()=>{ if (frame.current !== null) cancelAnimationFrame(frame.current); },[]);
  /** Reads the light back from the engine (on open, and after the sky or sun moved it). */
  const sync = useCallback(()=>{
    if (!engine) return;
    const state=engine.getStudioLightingState?.();
    if (!state) return;
    setIntensity(state.intensity); setSoftness(state.softness); setLightColor(state.color);
    setDirection({...state.direction});
  },[engine]);
  useEffect(()=>{ if (isOpen) sync(); },[isOpen,sync]);

  const aimAtPointer = (event: React.PointerEvent<HTMLDivElement>)=>{
    const rect = event.currentTarget.getBoundingClientRect();
    const r = rect.width / 2;
    const x = (event.clientX - (rect.left + r)) / r, y = -(event.clientY - (rect.top + rect.height / 2)) / r;
    aim(worldFromView(viewFromPointer(x,y),engine));
  };
  const onPointerDown=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(!engine)return;
    event.preventDefault();event.stopPropagation();
    try{event.currentTarget.setPointerCapture(event.pointerId);}catch{}
    dragging.current=true;event.currentTarget.classList.add('dragging');haptics.trigger('light');
    aimAtPointer(event);
  };
  const onPointerMove=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(!engine||!dragging.current)return;
    event.preventDefault();event.stopPropagation();
    aimAtPointer(event);
  };
  const onPointerUp=(event:React.PointerEvent<HTMLDivElement>)=>{
    dragging.current=false;event.currentTarget.classList.remove('dragging');
    try{event.currentTarget.releasePointerCapture(event.pointerId);}catch{}
  };

  const onAction=(action:string,value:unknown):boolean=>{
    switch(action){
      case 'studio.light.from_view': {
        if(!engine)return true;
        const view=engine.cameraController.getViewState();
        const vector=new THREE.Vector3().setFromSpherical(new THREE.Spherical(1,view.phi,view.theta));
        const next={x:vector.x,y:vector.y,z:vector.z};
        setDirection(next);applyLighting({direction:next});haptics.trigger('light');return true;
      }
      case 'studio.light.colour': {
        const normalized=String(value).toLowerCase();setLightColor(normalized);applyLighting({color:normalized});return true;
      }
      case 'studio.light.softness': {
        const next=value==='hard'?0.1:0.85;setSoftness(next);applyLighting({softness:next});return true;
      }
      case 'studio.light.intensity': {
        const next=Number(value);setIntensity(next);applyLighting({intensity:next});return true;
      }
      case 'studio.light.direction':
        throw new Error('useStudioLightControls: direction is handled by the lit ball widget.');
      default: return false;
    }
  };

  const renderLightBall=(item:BookMenuItem)=>{
    const view = viewFromWorld(direction,engine);
    const look = lightBallLook(view);
    const onKeyDown=(event:React.KeyboardEvent<HTMLDivElement>)=>{
      const step:Record<string,[number,number]>={ArrowLeft:[-KEY_STEP,0],ArrowRight:[KEY_STEP,0],ArrowUp:[0,KEY_STEP],ArrowDown:[0,-KEY_STEP]};
      const move=step[event.key];if(!move||!engine)return;
      event.preventDefault();
      const at=pointerFromView(view);
      aim(worldFromView(viewFromPointer(at.x+move[0],at.y+move[1]),engine));
    };
    return <div key={item.bookId} className="m-light-ball-wrap" data-book-id={item.bookId} data-action={item.action}>
      <div ref={ballRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown} className="m-light-ball" data-menu-widget="light-direction" data-book-kind="field" data-book-id={item.bookId}
        data-action={item.action} title="Drag on the ball to move the light" tabIndex={engine?0:-1} role="group" aria-label={item.words}
        aria-description="Drag on the ball, or use the arrow keys. Past the edge lights from behind." aria-disabled={!engine}
        style={{background:look.ball}}/>
    </div>;
  };

  return {
    values:{intensity,shadowSoftness:softness<0.45?'hard':'soft',color:lightColor,direction,preset:initial?.mode||'studio'},
    onAction,renderLightBall,sync,
  };
}
