import type { DotState, DotMode, DotVariant, DotSpace } from './types';
import type * as THREE from 'three';
export interface Handle { i: number; sign: number; dir: THREE.Vector3; p: {x:number;y:number;depth:number;len:number;rad:number}; }
export function buildDotSvg(options: {filterId?:string;camera:THREE.Camera;target:DotState['selection'];mode:DotMode;variant:DotVariant;space:DotSpace;hover?:{i:number;sign:number}|null;active?:{hit?:Handle|null;type?:string}|null}):{svg:string;handles:Handle[]};
