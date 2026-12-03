import * as THREE from 'three';

export interface ClaySnapshot {
  capsules: Float32Array;
  count: number;
  smoothness: number;
  showBase: boolean;
  time: number;
}
type Sample = { d: number; color: [number, number, number] };
const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** CPU copy of the studio's distance field, including its smooth unions and carved cavities. */
export function createClaySampler(
  snapshot: ClaySnapshot,
  near?: (x: number, y: number, z: number) => ArrayLike<number>,
): (x: number, y: number, z: number, withColour?: boolean) => Sample {
  const k = Math.max(0.0001, snapshot.smoothness);
  return (x, y, z, withColour = true) => {
    let d = 50;
    let color: [number, number, number] = [0.82, 0.46, 0.34];
    const combine = (distance: number, rgb: [number, number, number], carve = false, blend = k) => {
      if (!carve && d >= 49) { d = distance; color = rgb; return; }
      const h = clamp(0.5 + 0.5 * (carve ? -(d + distance) : distance - d) / blend);
      d = carve ? d * (1 - h) - distance * h + blend * h * (1 - h)
                : distance * (1 - h) + d * h - blend * h * (1 - h);
      color = carve
        ? [color[0]*(1-h)+rgb[0]*h, color[1]*(1-h)+rgb[1]*h, color[2]*(1-h)+rgb[2]*h]
        : [rgb[0]*(1-h)+color[0]*h, rgb[1]*(1-h)+color[1]*h, rgb[2]*(1-h)+color[2]*h];
    };
    if (snapshot.showBase) {
      const qx = Math.abs(x) - 0.95, qy = Math.abs(y + 0.55) - 0.35, qz = Math.abs(z) - 0.95;
      combine(Math.hypot(Math.max(qx,0),Math.max(qy,0),Math.max(qz,0)) + Math.min(Math.max(qx,qy,qz),0) - 0.22,[0.78,0.42,0.32]);
      const angle = 0.35 * Math.sin(snapshot.time * 0.5), c = Math.cos(angle), s = Math.sin(angle);
      const tx = c*x - s*(y-0.15), ty0 = s*x + c*(y-0.15);
      const ty = Math.cos(0.45)*ty0 - Math.sin(0.45)*z, tz = Math.sin(0.45)*ty0 + Math.cos(0.45)*z;
      combine(Math.hypot(Math.hypot(tx,tz)-0.72,ty)-0.24,[0.88,0.64,0.42]);
      combine(Math.hypot(x-Math.sin(snapshot.time*1.1)*0.85,y-0.25-Math.cos(snapshot.time*1.5)*0.35,z-Math.cos(snapshot.time*0.9)*0.85)-0.38,[0.35,0.72,0.68]);
      combine(Math.hypot(x-Math.cos(snapshot.time*0.8)*0.55,y-0.15-Math.sin(snapshot.time*1.2)*0.25,z-Math.sin(snapshot.time*0.8)*0.55)-0.44,[0.92,0.32,0.38],true,k*0.85);
    }
    const data = snapshot.capsules;
    // `near` lists only the pieces close enough to change this point; far pieces leave it as it is.
    const list = near?.(x, y, z);
    const n = list ? list.length : snapshot.count;
    for (let j=0; j<n; j++) {
      const i = list ? list[j] : j;
      const o=i*12, ax=data[o], ay=data[o+1], az=data[o+2];
      const bx=data[o+4]-ax, by=data[o+5]-ay, bz=data[o+6]-az;
      const px=x-ax, py=y-ay, pz=z-az;
      const t=clamp((px*bx+py*by+pz*bz)/Math.max(bx*bx+by*by+bz*bz,1e-6));
      const qx=px-bx*t,qy=py-by*t,qz=pz-bz*t;
      const distance=Math.sqrt(qx*qx+qy*qy+qz*qz)-data[o+3]; // sqrt, not Math.hypot: hypot is several times slower here
      if (!withColour) {
        // The same blend as combine(), shape only: the grid pass never needs the colour.
        const carve=data[o+7]>=0.5;
        if (!carve && d >= 49) { d = distance; continue; }
        const h = clamp(0.5 + 0.5 * (carve ? -(d + distance) : distance - d) / k);
        d = carve ? d * (1 - h) - distance * h + k * h * (1 - h) : distance * (1 - h) + d * h - k * h * (1 - h);
        continue;
      }
      combine(distance,[data[o+8],data[o+9],data[o+10]],data[o+7]>=0.5);
    }
    return {d,color};
  };
}

/** Extract an ordinary, coloured triangle mesh from the exact visible clay field. */
export function buildClayMesh(snapshot: ClaySnapshot, resolution = 48): THREE.Mesh {
  if (!snapshot.showBase && !snapshot.count) throw new Error('Add some clay before placing it.');

  const bounds=new THREE.Box3();
  if(snapshot.showBase) bounds.set(new THREE.Vector3(-1.5,-1.3,-1.5),new THREE.Vector3(1.5,1.3,1.5));
  for(let i=0;i<snapshot.count;i++) {
    const o=i*12;if(snapshot.capsules[o+7]>=0.5)continue;
    const r=snapshot.capsules[o+3];
    for(const j of [0,4]) {
      const p=new THREE.Vector3(snapshot.capsules[o+j],snapshot.capsules[o+j+1],snapshot.capsules[o+j+2]);
      bounds.expandByPoint(p.clone().addScalar(r));bounds.expandByPoint(p.addScalar(-r));
    }
  }
  if(bounds.isEmpty())throw new Error('Add some clay before placing it.');
  bounds.expandByScalar(snapshot.smoothness + 0.08);
  const size=bounds.getSize(new THREE.Vector3());
  const step=Math.max(size.x,size.y,size.z)/Math.max(16,Math.min(80,resolution));
  const nx=Math.ceil(size.x/step)+1,ny=Math.ceil(size.y/step)+1,nz=Math.ceil(size.z/step)+1;
  // Sort the pieces into boxes of space, so each point only looks at the pieces near it. A piece
  // further away than the blend plus two grid steps cannot change the surface, so the shape stays
  // the same while thousands of pieces stay quick.
  const cell=step*2,margin=snapshot.smoothness+step*2;
  const bx=Math.ceil(size.x/cell)+1,by=Math.ceil(size.y/cell)+1,bz=Math.ceil(size.z/cell)+1;
  const bins:number[][]=Array.from({length:bx*by*bz},()=>[]);
  const binOf=(v:number,min:number,count:number)=>Math.max(0,Math.min(count-1,Math.floor((v-min)/cell)));
  for(let i=0;i<snapshot.count;i++) {
    const c=snapshot.capsules,o=i*12,r=c[o+3]+margin;
    const x0=binOf(Math.min(c[o],c[o+4])-r,bounds.min.x,bx),x1=binOf(Math.max(c[o],c[o+4])+r,bounds.min.x,bx);
    const y0=binOf(Math.min(c[o+1],c[o+5])-r,bounds.min.y,by),y1=binOf(Math.max(c[o+1],c[o+5])+r,bounds.min.y,by);
    const z0=binOf(Math.min(c[o+2],c[o+6])-r,bounds.min.z,bz),z1=binOf(Math.max(c[o+2],c[o+6])+r,bounds.min.z,bz);
    for(let z=z0;z<=z1;z++)for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)bins[(z*by+y)*bx+x].push(i);
  }
  const sample=createClaySampler(snapshot,snapshot.showBase?undefined:(x,y,z)=>
    bins[(binOf(z,bounds.min.z,bz)*by+binOf(y,bounds.min.y,by))*bx+binOf(x,bounds.min.x,bx)]);
  const field=new Float32Array(nx*ny*nz);
  const index=(x:number,y:number,z:number)=>(z*ny+y)*nx+x;
  for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++) {
    field[index(x,y,z)]=sample(bounds.min.x+x*step,bounds.min.y+y*step,bounds.min.z+z*step,false).d;
  }
  const positions:number[]=[],normals:number[]=[],colors:number[]=[];
  const corners=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
  const tetrahedra=[[0,5,1,6],[0,1,2,6],[0,2,3,6],[0,3,7,6],[0,7,4,6],[0,4,5,6]];
  // Cache edge vertices: neighbouring cells share identical normals, avoiding faceted seams.
  const edgeCache=new Map<number,{p:THREE.Vector3;n:THREE.Vector3;c:[number,number,number]}>();
  const total=nx*ny*nz;
  // Surface direction from the grid itself (central differences), so a vertex needs one clay read, not seven.
  const gradient=(i:number,out:THREE.Vector3)=>{
    const x=i%nx,y=Math.floor(i/nx)%ny,z=Math.floor(i/(nx*ny));
    const at=(dx:number,dy:number,dz:number)=>field[index(Math.max(0,Math.min(nx-1,x+dx)),Math.max(0,Math.min(ny-1,y+dy)),Math.max(0,Math.min(nz-1,z+dz)))];
    return out.set(at(1,0,0)-at(-1,0,0),at(0,1,0)-at(0,-1,0),at(0,0,1)-at(0,0,-1));
  };
  const ga=new THREE.Vector3(),gb=new THREE.Vector3();
  const edge=(a:number,b:number) => {
    const key=a<b?a*total+b:b*total+a;const found=edgeCache.get(key);if(found)return found;
    const point=(i:number)=>new THREE.Vector3(bounds.min.x+(i%nx)*step,bounds.min.y+(Math.floor(i/nx)%ny)*step,bounds.min.z+Math.floor(i/(nx*ny))*step);
    const t=field[a]/(field[a]-field[b]);const p=point(a).lerp(point(b),t);
    const n=gradient(a,ga).lerp(gradient(b,gb),t).clone().normalize();
    const vertex={p,n,c:sample(p.x,p.y,p.z).color};edgeCache.set(key,vertex);return vertex;
  };
  const triangle=(a:ReturnType<typeof edge>,b:ReturnType<typeof edge>,c:ReturnType<typeof edge>)=> {
    const cross=new THREE.Vector3().subVectors(b.p,a.p).cross(new THREE.Vector3().subVectors(c.p,a.p));
    if(cross.lengthSq()<1e-18)return;
    if(cross.dot(a.n.clone().add(b.n).add(c.n))<0)[b,c]=[c,b];
    for(const v of [a,b,c]){positions.push(v.p.x,v.p.y,v.p.z);normals.push(v.n.x,v.n.y,v.n.z);colors.push(...v.c);}
  };
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++) {
    const ids=corners.map(([dx,dy,dz])=>index(x+dx,y+dy,z+dz));
    if(ids.every(i=>field[i]>=0)||ids.every(i=>field[i]<0))continue;
    for(const tet of tetrahedra) {
      const inside=tet.map(i=>ids[i]).filter(i=>field[i]<0),outside=tet.map(i=>ids[i]).filter(i=>field[i]>=0);
      if(!inside.length||!outside.length)continue;
      if(inside.length===1)triangle(edge(inside[0],outside[0]),edge(inside[0],outside[1]),edge(inside[0],outside[2]));
      else if(outside.length===1)triangle(edge(outside[0],inside[0]),edge(outside[0],inside[1]),edge(outside[0],inside[2]));
      else {
        const a=edge(inside[0],outside[0]),b=edge(inside[0],outside[1]),c=edge(inside[1],outside[1]),d=edge(inside[1],outside[0]);
        triangle(a,b,c);triangle(a,c,d);
      }
    }
  }
  if(!positions.length)throw new Error('There is no clay left to place.');
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.85,metalness:0}));
  mesh.name='Clay';mesh.castShadow=true;mesh.receiveShadow=true;return mesh;
}
