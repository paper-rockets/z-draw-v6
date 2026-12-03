// Complete independent garden, orchid and vine flower pack. Three.js r187, no textures or passes.
import * as THREE from 'three';
import { layOutPlain } from './PlantLayout.js';

export const FLOWER_KINDS = ['wildflower','daisy','bellflower','cluster','tulip','poppy','field','garden','orchid','orchid_spray','orchid_sprig','orchid_stem','vine','flora_vine','flora_garden','flora_blossoms'];
const GARDEN = ['wildflower','daisy','tulip']; // owner 2026-11-30: poppy, cluster and bellflower deleted from the mixes too
const ORCHIDS = FLOWER_KINDS.slice(8,12);
const VINES = FLOWER_KINDS.slice(12);
const TAU = Math.PI*2;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const len=a=>Math.hypot(...a);
const unit=a=>mul(a,1/(len(a)||1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
const rgbSets={
 wildflower:['#eb9ab8','#e8a8e3','#a8b9fa','#f3e2a5','#f6a6a0'],
 daisy:['#fff8eb','#fffdf7','#f5dce5','#f7e7b3'],
 bellflower:['#797bd2','#a698e7','#b8a8e7','#899bd7'],
 cluster:['#f5c1ce','#e8a0ba','#b1b9e8','#fff1d8'],
 tulip:['#e45c68','#f1aa59','#f3c0d5','#e893b9','#f5d278'],
 poppy:['#e85548','#f77e56','#f2a59e','#e9b7cf'],
 orchid:['#f4e4ef','#dca0db','#b48bdf','#f1b4c9'], orchid_spray:['#f6dc8c','#f8e9e0','#e5b8e8','#e38cad'], orchid_sprig:['#f9f3e5','#edafc9','#d8a8e9'], orchid_stem:['#f5e4d9','#e593c3','#c4a1e6'],
 vine:['#e8d6f4','#f5e3b4','#a3a9de'], flora_vine:['#b5cf83'], flora_garden:['#e7b7c7','#e5d3f3','#f2d995'], flora_blossoms:['#f4c4ce','#f5e7d7','#c4b2e7']
};
const greens=['#507d39','#699340','#437747','#7a9a45'];
const footprints={wildflower:.135,daisy:.155,bellflower:.225,cluster:.205,tulip:.205,poppy:.18,orchid:.30,orchid_spray:.27,orchid_sprig:.22,orchid_stem:.24};
function random(seed){let a=seed|0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};}
function curve(points){const p=(points||[]).map(v=>v.position||v).map(v=>[v.x,v.y,v.z]).filter(v=>v.every(Number.isFinite)); if(!p.length)p.push([0,0,0]);const cum=[0];for(let i=1;i<p.length;i++)cum.push(cum[i-1]+len(sub(p[i],p[i-1])));const length=cum.at(-1);return {length,sample(d){if(length<.002)return {p:p[0],side:[0,0,1]};d=clamp(d,0,length);let i=1;while(i<p.length-1&&cum[i]<d)i++;const delta=sub(p[i],p[i-1]);const side=unit([-delta[2],0,delta[0]]);return {p:lerp(p[i-1],p[i],(d-cum[i-1])/(cum[i]-cum[i-1]||1)),side:len(side)>.1?side:[0,0,1]};}};}
// Indexed topology is shared by every instance. Petal/leaf positions are generated from UV in the shader.
function topology(type,lite=false,vine=false){const pos=[],uv=[],idx=[];let rows,cols;
 if(type==='stem'){rows=1;cols=lite?4:6;}
 else if(type==='center'){rows=lite?3:4;cols=lite?8:10;}
 else if(type==='leaf'){rows=lite?4:5;cols=lite?2:4;}
 else {rows=lite?5:7;cols=lite?4:5;}
 if(vine){if(type==='stem')cols=3;else if(type==='leaf'){rows=3;cols=2;}else if(type==='petal'){rows=3;cols=2;}else{rows=2;cols=6;}}
 for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){const t=i/rows,s=j/cols;uv.push(s,t);if(type==='stem')pos.push(Math.cos(s*TAU),t,Math.sin(s*TAU));else if(type==='center')pos.push(Math.sin(t*Math.PI)*Math.cos(s*TAU),Math.cos(t*Math.PI),Math.sin(t*Math.PI)*Math.sin(s*TAU));else pos.push(s,t,0);}
 for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){const a=i*(cols+1)+j,b=a+cols+1; if(type!=='center'||i!==0)idx.push(a,b,a+1);if(type!=='center'||i!==rows-1)idx.push(a+1,b,b+1);}
 if(type==='center')for(let i=0;i<idx.length;i+=3)[idx[i+1],idx[i+2]]=[idx[i+2],idx[i+1]];
 return {pos,uv,idx};
}
const TYPES=['stem','leaf','petal','center'];
const TOPO=Object.fromEntries(TYPES.map(k=>[k,topology(k)]));
// Owner 2026-12-01 ('Each flower ideally 400-700'): daisy and the vines use lighter parts; the others were already in range.
const TOPO_LITE=Object.fromEntries(TYPES.map(k=>[k,topology(k,true)]));
const TOPO_VINE=Object.fromEntries(TYPES.map(k=>[k,topology(k,true,true)]));
let LITE=0;const isLite=kind=>VINES.includes(kind)?2:kind==='daisy'?1:0;const topo=k=>[TOPO,TOPO_LITE,TOPO_VINE][LITE][k];
const TRI=new Proxy({},{get:(_,k)=>topo(k).idx.length/3});
function stats(b){return {drawCalls:TYPES.filter(k=>b[k].length).length,triangles:TYPES.reduce((n,k)=>n+b[k].length*TRI[k],0),instances:Object.fromEntries(TYPES.map(k=>[k,b[k].length]))};}
const empty=()=>Object.fromEntries(TYPES.map(k=>[k,[]]));
function frame(y,radial){y=unit(y);const x=unit(cross(y,radial));const z=unit(cross(x,y));return [x,y,z];}
function headFrame(normal,angle){const y=unit(normal);const ref=Math.abs(y[1])>.95?[1,0,0]:[0,1,0];const a=unit(cross(y,ref)),b=unit(cross(a,y));const z=add(mul(a,Math.cos(angle)),mul(b,Math.sin(angle)));return frame(y,z);}
function buildPlant(kind,base,S,rng,palette,vinePath=null){const b=empty();const phase=rng()*TAU;const green=greens[Math.floor(rng()*greens.length)];const yaw=rng()*TAU;const horizontal=[Math.cos(yaw),0,Math.sin(yaw)];const R=(a,c)=>a+(c-a)*rng();const world=p=>add(base,mul(p,S));
 const colors=rgbSets[kind];const pi=typeof palette==='number'?Math.abs(Math.floor(palette)):typeof palette==='string'&&palette?Array.from(palette).reduce((n,c)=>n+c.charCodeAt(0),0):0;
 const color=colors[(Math.floor(rng()*colors.length)+pi)%colors.length];
 function item(type,p,axes,scale,col,shape,start,end,extra=0){b[type].push({p:world(p),axes,scale:mul(scale,S),color:col,shape,start,end,base,phase,S,extra});}
 function stem(path,r=.007,start=.02,end=.49){for(let i=0;i<path.length-1;i++){const a=path[i],v=sub(path[i+1],a),l=len(v);if(l<.00001)continue;const y=unit(v),ref=Math.abs(y[1])>.95?[1,0,0]:[0,1,0];item('stem',a,frame(y,ref),[r,l+.001,r],green,0,start+(end-start)*i/(path.length-1),start+(end-start)*(i+1)/(path.length-1));}}
 function leaf(p,angle,L,W,up=.22,shape=0){const dir=[Math.cos(angle),up,Math.sin(angle)];const axes=frame([0,1,0],dir);item('leaf',p,axes,[W,L,L],green,shape,.51,.78,up);}
 function center(p,normal,r,h,col,start=.76){item('center',p,headFrame(normal,0),[r,h,r],col,0,start,.97);}
 function bloom(p,normal,type,r,spin=R(0,TAU)){
  let count=5,shape=0,w=.38,cy=.012,core='#efb737',petalColor=color;
  if(type==='daisy'){count=12;shape=1;w=.16;cy=.014;core='#e9a329';}
  if(type==='poppy'){count=4;shape=3;w=.76;cy=.018;core='#382d3d';}
  if(type==='tulip'){count=6;shape=4;w=.62;cy=.011;core='#cfa340';}
  if(type==='bellflower'){count=5;shape=2;w=.68;cy=.007;core='#f5e4a1';}
  if(type==='cluster'){count=5;shape=5;w=.29;cy=.006;core='#f3d36d';}
  const n=unit(normal);for(let i=0;i<count;i++){let a=spin+i*TAU/count+R(-.055,.055);const axes=headFrame(n,a);const inset=type==='daisy'?r*.19:type==='wildflower'?r*.13:0;const origin=add(p,mul(axes[2],inset));const scale=[r*w*R(.91,1.09),r*R(.93,1.07),r*R(.95,1.05)];item('petal',origin,axes,scale,petalColor,shape,.72+R(0,.04),.99,R(0,TAU));}
  const cr=type==='daisy'?r*.29:type==='poppy'?r*.25:type==='tulip'?r*.17:type==='bellflower'?r*.13:r*.20;
  center(add(p,mul(n,type==='bellflower'?r*.57:cy)),n,cr,Math.min(cy,cr*.68),core);
  if(type==='poppy') {for(let j=0;j<6;j++){let a=j*TAU/6;const axes=headFrame(n,a);center(add(add(p,mul(n,.018)),mul(axes[2],r*.21)),n,r*.047,r*.05,'#d9b86a',.82);}}
 }
 // Phalaenopsis-inspired silhouette: three sepals, two broad lateral petals,
 // a distinct contrasting labellum, and a small raised column.
 function orchidBloom(p,n,r,spin=0){
  const lip=['#a83d87','#bf4d92','#a862bc','#cc7659'][Math.floor(rng()*4)];
  for(const a of [0,TAU/3,2*TAU/3])item('petal',p,headFrame(n,spin+a),[r*.30,r*.58,r*.89],color,7,.73,.98);
  for(const a of [-1.18,1.18])item('petal',add(p,mul(n,r*.025)),headFrame(n,spin+a),[r*.60,r*.67,r*.90],color,6,.74,.99);
  item('petal',add(p,mul(n,r*.08)),headFrame(n,spin+Math.PI),[r*.32,r*.80,r*.58],lip,8,.77,1);
  center(add(p,mul(n,r*.15)),n,r*.115,r*.15,'#f5dc9a',.82);
 }
 function bud(p,n,r){item('center',p,headFrame(n,0),[r*.68,r,r*.68],color,0,.65,.92);}
 if(ORCHIDS.includes(kind)){
  const tall=kind==='orchid_stem',spray=kind==='orchid_spray',sprig=kind==='orchid_sprig';
  const H=tall?R(.59,.70):sprig?R(.34,.40):spray?R(.44,.54):R(.40,.48);
  const A=tall?.07:sprig?.09:spray?.14:.23;
  const side=[-horizontal[2],0,horizontal[0]];
  const axis=t=>add([0,H*(t-(tall?.02:.19)*t*t*t),0],mul(horizontal,A*t*t));
  const path=Array.from({length:13},(_,i)=>axis(i/12));stem(path,.0065,.02,.42);
  const lc=sprig?5:4;for(let j=0;j<lc;j++){leaf(axis(.025+j*.013),yaw+j*TAU/lc+R(-.2,.2),R(.14,.21),R(.038,.053),R(.34,.57),3);}
  const bloomNormal=(j)=>unit(add([0,.32,0],add(mul(horizontal,.48),mul(side,j%2?-.83:.83))));
  if(spray){
   // Two alternating lateral branches, each with a pair of miniature orchids.
   for(let j=0;j<3;j++){const attach=axis(.45+j*.205),sgn=j%2?1:-1;
    const mid=add(attach,add(mul(side,sgn*.063),[0,.022,0])),end=add(mid,add(mul(side,sgn*.062),[0,.045,0]));
    stem([attach,mid,end],.0032,.43,.52);
    orchidBloom(mid,bloomNormal(j),R(.031,.037),R(-.18,.18));orchidBloom(end,bloomNormal(j),R(.029,.035),R(-.25,.25));
   }
  }else{
   const n=tall?4:sprig?2:3;
   for(let j=0;j<n;j++){
    const t=(tall?.31:sprig?.48:.40)+j*(tall?.17:sprig?.30:.24),attach=axis(t),sgn=j%2?1:-1;
    const end=add(attach,add(mul(side,sgn*(sprig?.047:.054)),add(mul(horizontal,.020),[0,.015,0])));
    stem([attach,lerp(attach,end,.55),end],.0036,.43,.52);orchidBloom(end,bloomNormal(j),R(sprig?.044:.052,sprig?.053:.065),R(-.17,.17));
   }
  }
  const tip=path.at(-1);for(let j=0;j<(tall?3:2);j++){const p=add(tip,add(mul(horizontal,.022*(j+1)),[0,.018*(j+1),0]));stem([tip,p],.0028,.47,.54);bud(p,unit(sub(p,tip)),.012-j*.002);}
  return b;
 }
 if(VINES.includes(kind)){
  const leafy=kind==='flora_vine',garden=kind==='flora_garden',blossoms=kind==='flora_blossoms';
  const path=vinePath||Array.from({length:13},(_,i)=>{const t=i/12;return [t*.38,.025+.025*Math.sin(t*Math.PI),.09*Math.sin(t*TAU*.75)];});
  stem(path,leafy?.0048:.0055,.01,.48);
  const nodeCount=Math.min(garden?13:blossoms?9:16,Math.max(4,Math.floor((path.length-1)/1.45)));
  for(let j=0;j<nodeCount;j++){
   const i=Math.round((j+.45)/(nodeCount)* (path.length-1)),a=path[i],d=unit(sub(path[Math.min(i+1,path.length-1)],path[Math.max(0,i-1)]));
   const angle=Math.atan2(d[2],d[0]),sgn=j%2?1:-1,side=[-Math.sin(angle)*sgn,0,Math.cos(angle)*sgn];
   leaf(a,angle+sgn*R(.85,1.55),R(.065,.105),R(.020,.033),R(.20,.50),leafy?4:3);
   if(leafy||garden||j%3===1){
    // Curling tendril, starting precisely at the main stem node.
    const curl=[a]; const steps=leafy?6:4; const rr=leafy?R(.026,.037):R(.018,.027);
    for(let k=1;k<=steps;k++){const t=k/steps,th=t*TAU*(leafy?1.1:.72);const rad=rr*(1-.45*t);curl.push(add(a,add(mul(side,.045*t+rad*Math.sin(th)),add(mul(d,rad*(1-Math.cos(th))),[0,.025*t+.008*Math.sin(th),0]))));}
    stem(curl,.0021,.46,.53);
   }
   if(!leafy&&(blossoms||garden&&j%2===0||!garden&&j%4===1)){
    const h=blossoms?R(.10,.18):garden?R(.055,.09):R(.065,.11);
    const p=add(a,add(mul(side,blossoms?.065:.035),[0,h,0]));
    stem([a,add(a,add(mul(side,.018),[0,h*.62,0])),p],.003,.44,.53);
    bloom(p,unit(add([0,1,0],mul(side,.35))),'cluster',blossoms?R(.031,.039):R(.027,.033));
    if(blossoms&&j%2===0){const p2=add(p,add(mul(side,.047),[0,-.026,0]));stem([lerp(a,p,.65),p2],.0024,.46,.54);bloom(p2,[0,1,0],'cluster',.024);}
   }
   if(garden){const e=add(a,add(mul(side,.115),[0,.014,0]));stem([a,lerp(a,e,.5),e],.0035,.43,.51);leaf(e,angle+sgn*.7,.078,.027,.32,3);}
  }
  return b;
 }
 const height=kind==='tulip'?R(.36,.46):kind==='bellflower'?R(.39,.49):kind==='cluster'?R(.29,.40):R(.30,.44);
 const lean=R(.018,.055);const path=Array.from({length:6},(_,i)=>{let t=i/5;return add([0,height*t,0],mul(horizontal,lean*t*t));});
 if(kind==='bellflower'){
  for(let i=0;i<path.length;i++){const t=i/5;path[i]=add([0,height*(t-.19*t*t*t),0],mul(horizontal,.15*t*t));}stem(path,.0058,.02,.43);
  for(let j=0;j<3;j++){const a=path[j+3];const side=[-horizontal[2],0,horizontal[0]];const p=add(a,add(mul(horizontal,.035+j*.012),add(mul(side,(j%2?1:-1)*.037),[0,-.025,0])));stem([a,add(a,mul(horizontal,.018)),p],.0038,.44,.50);bloom(p,unit(add([0,-1,0],mul(horizontal,.24))),'bellflower',R(.043,.050));}
  leaf(path[1],yaw+2.1,.105,.024,.32);leaf(path[2],yaw-1.9,.093,.022,.30);
 }else if(kind==='cluster'){
  stem(path.slice(0,5),.006,.02,.34);const fork=path[3];const origin=path[4];
  for(let j=0;j<5;j++){const a=yaw+j*TAU/5;const p=add(origin,[Math.cos(a)*.087,R(.025,.105),Math.sin(a)*.087]);stem([fork,lerp(fork,p,.55),p],.0036,.35,.50);bloom(p,unit([Math.cos(a)*.3,1,Math.sin(a)*.3]),'cluster',R(.028,.038));}
  leaf(path[1],yaw+.8,.115,.025,.35);leaf(path[2],yaw+3.4,.105,.023,.26);
 }else{
  stem(path,kind==='tulip'?.009:.0065);const top=path.at(-1);const normal=unit(add([0,1,0],mul(horizontal,R(.12,.38))));
  const radius=kind==='wildflower'?R(.060,.080):kind==='daisy'?R(.067,.082):kind==='tulip'?R(.068,.086):R(.085,.106);
  bloom(top,normal,kind,radius);
  if(kind==='tulip'){leaf(path[1],yaw+.8,.18,.052,.83,1);leaf(path[2],yaw+3.7,.16,.047,.69,1);}
  else{leaf(path[1],yaw+.8,.102,.026,.40,kind==='poppy'?2:0);leaf(path[2],yaw+3.8,.085,.021,.25,kind==='poppy'?2:0);if(kind==='daisy')leaf(path[1],yaw+2.2,.084,.016,.22);}
 }
 return b;
}
// Deterministic packing and hard triangle budget. Conservative plant envelopes keep different plants apart.
export function planFlowerPack(points,options={}){
 const requested=options.flowerKind||'wildflower',kind=FLOWER_KINDS.includes(requested)?requested:'wildflower';
 LITE=isLite(kind);const seed=Number.isFinite(options.seed)?Math.floor(options.seed):Math.floor(Math.random()*2147483647),rng=random(seed);const c=curve(points);const raw=Number.isFinite(options.size)&&options.size>0?options.size:1;const S=clamp(raw<.25?raw/.05:raw,.15,8);const density=clamp((options.density??1)*(options.qualityScale??1),.3,1.8);const mixed=kind==='field'||kind==='garden',budget=mixed?12000:8000;const out=empty(),occupied=[];const tap=c.length<.015;
 if(VINES.includes(kind)){
  const base=c.sample(0).p;const L=tap?.40*S:c.length;const segments=Math.min(48,Math.max(10,Math.ceil(L/(.062*S))));
  const path=Array.from({length:segments+1},(_,i)=>{const t=i/segments,d=t*L;const q=tap?{p:add(base,[d,0,0]),side:[0,0,1]}:c.sample(d);const wave=Math.sin(d/S*17)*.030+Math.sin(d/S*7)*.025;return mul(sub(add(q.p,add(mul(q.side,wave*S),[0,(.024+.014*Math.sin(d/S*13))*S,0])),base),1/S);});
  const vine=buildPlant(kind,base,S,rng,options.palette,path);return {buckets:vine,seed,kind,requested,plantCount:1,species:{[kind]:1},...stats(vine)};
 }
 const pitch=(mixed?.29:footprints[kind]*2.12)*S/Math.sqrt(density);const rows=tap?1:kind==='field'?5:kind==='garden'?3:1;const slots=tap?1:Math.min(160,Math.max(1,Math.floor(c.length/pitch)+1));
 const candidates=[];for(let i=0;i<slots;i++)for(let row=0;row<rows;row++){const d=slots===1?c.length*.5:c.length*i/(slots-1);const offset=tap?0:(row-(rows-1)/2)*.285*S;const v=c.sample(clamp(d+((row%2)*.40+(rng()-.5)*.17)*pitch,0,c.length));const p=add(v.p,mul(v.side,offset+(tap?0:(rng()-.5)*.055*S)));candidates.push({p,k:mixed?GARDEN[(i*rows+row+Math.floor(rng()*6))%GARDEN.length]:kind,priority:rng()});}
 const order=[...GARDEN];for(let j=5;j>0;j--){const i=Math.floor(rng()*(j+1));if(j<order.length)[order[j],order[i]]=[order[i],order[j]];}/* still 5 random numbers, so single flowers keep their layout */
 const laid=options.layout&&!mixed; // bunches or single plants (owner 2026-12-01)
 if(laid){candidates.length=0;for(const p of layOutPlain(tap?0:c.length,u=>c.sample(u*c.length),options.layout,footprints[kind]*S*.95,rng))candidates.push({p,k:kind,priority:0});}
 if(mixed)candidates.sort((a,b)=>a.priority-b.priority);let count=0,triangleCount=0;const species={};for(const candidate of candidates){const k=mixed?order[count%order.length]:candidate.k;const scale=S*(.77+rng()*.23);const radius=footprints[k]*scale; if(!laid&&occupied.some(q=>Math.hypot(q.p[0]-candidate.p[0],q.p[2]-candidate.p[2])<q.r+radius+.015*S&&Math.abs(q.p[1]-candidate.p[1])<.60*S))continue;const plant=buildPlant(k,candidate.p,scale,rng,options.palette);const cost=stats(plant).triangles;if(!laid&&triangleCount+cost>budget)continue;for(const type of TYPES)out[type].push(...plant[type]);triangleCount+=cost;occupied.push({p:candidate.p,r:radius});species[k]=(species[k]||0)+1;count++;}
 return {buckets:out,seed,kind,requested,plantCount:count,species,...stats(out)};
}

const VERT = /* glsl */`
 attribute vec3 aColor;
 attribute vec4 aLife; // start,end,shape,extra
 attribute vec4 aRoot; // plant base.xyz, scale
 attribute float aPhase;
 uniform float uGrowth,uTime,uWindStrength,uPart;
 uniform vec3 uWindDir;
 varying vec3 vColor,vNormal,vWorld;
 varying vec2 vUv;
 varying float vPart,vShape;
 vec3 surface(vec2 q){
   float t=clamp(q.y,0.,1.),s=q.x*2.-1.;
   float arch=sin(3.141593*t),w,y,z;
   if(uPart<1.5){
     w=pow(max(0.,arch),aLife.z==1.?0.68:0.95); if(aLife.z==2.) w*=0.81+0.19*cos(t*19.); if(aLife.z==3.) w=pow(max(0.,arch),0.53); if(aLife.z==4.) w=pow(max(0.,arch),0.65)*(1.+0.09*cos(t*19.));
     z=t; y=aLife.w*t+0.13*arch-0.23*t*t+0.10*abs(s)*arch;
   }else{
     float k=aLife.z;
     w=pow(max(0.,sin(3.141593*t)),0.45); z=t; y=0.12*arch+0.12*t*t-0.10*s*s*arch;
     if(k<0.5){w=pow(max(0.,sin(3.141593*t)),0.42);y=0.10*arch+0.16*t*t+0.08*s*s*arch;}
     else if(k<1.5){w=pow(max(0.,arch),0.32);y=0.09*arch-0.07*t*t+0.07*s*s*arch;z=t*0.84;}
     else if(k<2.5){w=sin(t*1.570796)*(0.92+0.08*cos(s*3.14159));z=0.30*t+0.40*t*t;y=0.91*t-0.10*t*t*t+0.12*abs(s)*t;}
     else if(k<3.5){w=pow(max(0.,arch),0.30);y=0.17*arch+0.22*t*t+0.095*sin(t*14.+s*7.+aLife.w)*arch+0.07*cos(s*9.)*t;z=t*(1.-0.06*cos(s*7.)*t);}
     else if(k<4.5){w=pow(max(0.,arch),0.42);z=0.78*sin(t*1.75);y=1.10*t+0.13*s*s*arch;}
     else if(k<5.5){w=pow(max(0.,arch),0.85);y=0.08*t+0.13*s*s*arch;}
     else if(k<6.5){w=pow(max(0.,arch),0.27);z=t*(1.-.08*s*s);y=.22*arch+.18*s*s*arch+.12*t*t;}
     else if(k<7.5){w=pow(max(0.,arch),0.65);y=.10*arch+.14*t*t+.09*s*s*arch;}
     else {w=pow(max(0.,arch),.35)*(.75+.25*t);z=t*.84;y=.38*t+.22*arch+.24*s*s*arch+.09*sin(s*9.)*t*t;}
   }
   return vec3(s*w,y,z);
 }
 vec3 cofactor(mat3 m,vec3 n){vec3 v=mat3(cross(m[1],m[2]),cross(m[2],m[0]),cross(m[0],m[1]))*n;return length(v)>0.0000001?normalize(v):vec3(0.,1.,0.);}
 void main(){
   float g=smoothstep(aLife.x,aLife.y,uGrowth);
   vColor=aColor;vUv=uv;vPart=uPart;vShape=aLife.z;
   vec3 p=position,n=position;
   if(uPart<0.5){n=vec3(position.x,0.,position.z);p.y*=g;p.xz*=smoothstep(0.,0.20,g);}
   else if(uPart>2.5){p*=g;}
   else{
     p=surface(uv);
     vec3 ds=surface(vec2(min(1.,uv.x+0.012),uv.y))-surface(vec2(max(0.,uv.x-0.012),uv.y));
     vec3 dt=surface(vec2(uv.x,min(1.,uv.y+0.012)))-surface(vec2(uv.x,max(0.,uv.y-0.012)));
     n=cross(dt,ds);if(length(n)<0.00001)n=vec3(0.,1.,0.);
     p*=g;
   }
   mat4 m=modelMatrix*instanceMatrix;
   vec3 local=(instanceMatrix*vec4(p,1.)).xyz;
   vec3 world=(modelMatrix*vec4(local,1.)).xyz;
   vec3 root=(modelMatrix*vec4(aRoot.xyz,1.)).xyz;
   // The same continuous function is evaluated for every part of this plant, including its joints.
   float h=clamp((local.y-aRoot.y)/max(aRoot.w,0.01),0.,1.0);
   vec3 dir=length(uWindDir)>0.001?normalize(uWindDir):vec3(1.,0.,0.);
   float wave=sin(dot(root.xz,dir.xz)*2.4-uTime*2.2+aPhase)*0.65+sin(uTime*3.1+aPhase)*0.19;
   float bend=h*h*aRoot.w*0.25*clamp(uWindStrength,0.,2.)*wave;
   world+=dir*bend;
   vWorld=world;vNormal=cofactor(mat3(m),n);
   gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
   if(g<0.0005)gl_Position=vec4(0.,0.,2.,1.);
 }
`;
const FRAG = /* glsl */`
 uniform vec3 uSunDirection,uSunColor;
 uniform float uReal;
 varying vec3 vColor,vNormal,vWorld;
 varying vec2 vUv;
 varying float vPart,vShape;
 void main(){
   vec3 n=normalize(vNormal);if(!gl_FrontFacing)n=-n;
   vec3 l=normalize(uSunDirection),v=normalize(cameraPosition-vWorld);
   float nd=dot(n,l),rim=pow(1.-abs(dot(n,v)),2.);
   float band=0.69+0.19*smoothstep(0.04,0.12,nd)+0.20*smoothstep(0.48,0.57,nd);
   float diffuse=0.60+0.48*max(nd,0.);
   vec3 tint=mix(vec3(0.77,0.85,0.98),uSunColor,smoothstep(-0.2,0.65,nd));
   vec3 base=vColor;
   if(vPart>1.5&&vPart<2.5){
     float throat=1.-smoothstep(0.03,0.43,vUv.y);
     base=mix(base,base*vec3(0.73,0.58,0.68),throat*0.55);
     float vein=pow(1.-abs(vUv.x*2.-1.),15.)*(1.-smoothstep(.45,.95,vUv.y));
     base+=base*vein*0.10;
   }
   if(vPart>0.5&&vPart<1.5){float vein=1.-smoothstep(.025,.085,abs(vUv.x-.5));base*=0.89+0.19*vUv.y+0.13*vein;}
   if(vPart>2.5){float seed=sin(vUv.x*62.8318)*sin(vUv.y*37.7);base*=0.95+0.065*seed;}
   vec3 col=base*tint*mix(band,diffuse,uReal);
   float back=max(-nd,0.)*(vPart>0.5&&vPart<2.5?1.:0.);
   col+=base*(0.075*rim+uReal*(0.16*back+0.045*pow(max(dot(n,normalize(l+v)),0.),18.)));
   gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
 }
`;
function uniforms(system,growth,part,real){const shared=system?.sharedUniforms||{};return {uGrowth:growth,uPart:{value:part},uReal:{value:real?1:0},uTime:shared.uTime||{value:0},uWindDir:shared.uWindDir||{value:new THREE.Vector3(.94,0,.34)},uWindStrength:shared.uWindStrength||{value:.45},uSunDirection:shared.uSunDirection||{value:new THREE.Vector3(4.5,7.5,5).normalize()},uSunColor:shared.uSunColor||{value:new THREE.Color('#ffecd0')}};}
function meshFor(type,items,uniform){const t=topo(type);const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(t.pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(t.uv,2));g.setIndex(t.idx);const colors=[],life=[],roots=[],phases=[];const mat=new THREE.ShaderMaterial({uniforms:uniform,vertexShader:VERT,fragmentShader:FRAG,side:THREE.DoubleSide});const mesh=new THREE.InstancedMesh(g,mat,items.length);const m=new THREE.Matrix4(),c=new THREE.Color();for(let i=0;i<items.length;i++){const a=items[i],x=mul(a.axes[0],a.scale[0]),y=mul(a.axes[1],a.scale[1]),z=mul(a.axes[2],a.scale[2]);m.set(x[0],y[0],z[0],a.p[0],x[1],y[1],z[1],a.p[1],x[2],y[2],z[2],a.p[2],0,0,0,1);mesh.setMatrixAt(i,m);c.set(a.color);colors.push(c.r,c.g,c.b);life.push(a.start,a.end,a.shape,a.extra);roots.push(...a.base,a.S);phases.push(a.phase);}g.setAttribute('aColor',new THREE.InstancedBufferAttribute(new Float32Array(colors),3));g.setAttribute('aLife',new THREE.InstancedBufferAttribute(new Float32Array(life),4));g.setAttribute('aRoot',new THREE.InstancedBufferAttribute(new Float32Array(roots),4));g.setAttribute('aPhase',new THREE.InstancedBufferAttribute(new Float32Array(phases),1));mesh.instanceMatrix.needsUpdate=true;mesh.frustumCulled=false;mesh.name='flowers_'+type;return mesh;}
export function paintFlowerPack(system,points,options={}){
 const plan=planFlowerPack(points,{...options,qualityScale:system?.qualityScale??1});const group=new THREE.Group();const uGrowth={value:clamp(options.initialGrowth??0,0,1)};const meshes=[],materials=[];let fallbackTime=0;
 TYPES.forEach((type,i)=>{if(!plan.buckets[type].length)return;const mesh=meshFor(type,plan.buckets[type],uniforms(system,uGrowth,i,options.look==='real'));meshes.push(mesh);materials.push(mesh.material);group.add(mesh);});
 const id=options.id??THREE.MathUtils.generateUUID();const growthSpeed=clamp(options.growthSpeed??1,.2,2.5);
 const strokeRecord={id,type:'pack_'+plan.requested,seed:plan.seed,group,meshes,materials,uGrowth,growth:uGrowth.value,growthSpeed,isGrowing:uGrowth.value<1,stats:{drawCalls:plan.drawCalls,triangles:plan.triangles,plantCount:plan.plantCount,species:plan.species,instances:plan.instances},update(dt){dt=Math.max(0,Number.isFinite(dt)?dt:0);if(!system?.sharedUniforms?.uTime){fallbackTime+=dt;for(const m of materials)m.uniforms.uTime.value=fallbackTime;}if(this.isGrowing)this.setGrowth(this.growth+dt*.64*this.growthSpeed);},setGrowth(v){this.growth=uGrowth.value=clamp(v,0,1);this.isGrowing=this.growth<1;},resetGrowth(){this.setGrowth(0);},dispose(){for(const m of meshes){m.geometry.dispose();m.dispose?.();}for(const m of materials)m.dispose();}};
 group.name='botanical_stroke_'+id;group.userData.strokeId=id;group.userData.strokeRecord=strokeRecord;group.userData.update=dt=>strokeRecord.update(dt);group.userData.setGrowth=v=>strokeRecord.setGrowth(v);system?.rootGroup?.add(group);system?.strokes?.set(id,strokeRecord);return {group,strokeRecord};
}
