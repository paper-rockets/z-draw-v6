// ToonGardenPack.js — refined procedural cottage flowers v2, Three.js r187.
// No textures or external dependencies. All geometry is indexed and double sided.
import * as THREE from 'three';
import { layOutPlain } from './PlantLayout.js';
export const GARDEN_KINDS = ['sunflower','rose','lily','iris','foxglove','hydrangea','peony','bluebell','cottage'];
const TAU = Math.PI*2, UP=[0,1,0], O=[0,0,0];
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s), mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], norm=a=>mul(a,1/(Math.hypot(...a)||1)), clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const polar=a=>[Math.cos(a),0,Math.sin(a)];
function frame(n){n=norm(n); const x=norm(cross(Math.abs(n[1])>.92?[0,0,1]:UP,n)); return [x,norm(cross(n,x)),n];}
function radial(f,a){return add(mul(f[0],Math.cos(a)),mul(f[1],Math.sin(a)));}
function rngOf(seed){let s=seed>>>0;return ()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
const hex=h=>{const n=parseInt(h.replace('#',''),16);return [16,8,0].map(s=>{let x=((n>>s)&255)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});};
const C=(a,b)=>[hex(a),hex(b)];
const GREEN=C('#315c39','#83ad59'), STEM=C('#355b37','#8aab59');
const PALETTES={
 sunflower:[['#ed9816','#ffdc43','#633a20'],['#f2a51e','#ffe468','#744424']],
 rose:[['#a82e52','#ffc2c5','#792943'],['#ca6656','#ffd9ad','#a83d42'],['#bd477d','#ffcee7','#8d315b'],['#a52b32','#f17c70','#70202a']],
 lily:[['#f2a5ae','#fff4e6','#e0bb55'],['#e56d37','#ffe1a0','#8c3d29'],['#d7dba3','#fffde9','#d9aa4a']],
 iris:[['#4a429d','#c8b2ef','#efc653'],['#68418c','#e9c4f3','#f4d476'],['#496ba9','#d3ddff','#f7d47b']],
 foxglove:[['#9a407c','#f5bedb','#793052'],['#cb798b','#ffdfdc','#913c63'],['#a28cc9','#f4ddf9','#79499b']],
 hydrangea:[['#6079bd','#c1d5fa','#e4ebaf'],['#a75d9d','#f5cce8','#e4e9a9'],['#729988','#e2efd2','#f1e5a2']],
 peony:[['#c14f7c','#ffcedb','#e9b94f'],['#d07672','#ffe2bd','#deb94b'],['#b44467','#f6a4b4','#f0c155']],
 bluebell:[['#4c58a8','#a6bbf4','#e1e8c8'],['#6462b5','#c5bdf8','#f2ebd6']]
};
const ST=[0,.48,0], LF=[.48,.72,0], FL=[.71,1,0];
const phase=(s,e,spot=0)=>[s,e,spot];
class Builder{
 constructor(detail=1){this.detail=detail;this.weld=[];this.p=[];this.c=[];this.uv=[];this.a=[];this.stage=[];this.root=[];this.i=[];}
 grid(U,V,fn,anchor,stage,minU=2,minV=2){U=Math.max(minU,Math.round(U*this.detail));V=Math.max(minV,Math.round(V*this.detail));const start=this.p.length/3;const groups=new Map();for(let j=0;j<=V;j++)for(let i=0;i<=U;i++){const u=i/U,v=j/V,[p,c]=fn(u,v);this.p.push(...p);this.c.push(...c);this.uv.push(u,v);this.a.push(...anchor);this.stage.push(...stage);this.root.push(0,0,0);const key=p.map(v=>Math.round(v*1e7)).join(',');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(this.p.length/3-1);}for(const list of groups.values())if(list.length>1)this.weld.push(list);for(let j=0;j<V;j++)for(let i=0;i<U;i++){let a=start+j*(U+1)+i,b=a+U+1;this.i.push(a,b,a+1,a+1,b,b+1);}}
 append(b,offset,angle,scale){const base=this.p.length/3,cs=Math.cos(angle),sn=Math.sin(angle),tf=p=>add(offset,[scale*(p[0]*cs-p[2]*sn),scale*p[1],scale*(p[0]*sn+p[2]*cs)]);for(let k=0;k<b.p.length;k+=3){this.p.push(...tf(b.p.slice(k,k+3)));this.a.push(...tf(b.a.slice(k,k+3)));this.root.push(...offset);}this.c.push(...b.c);this.uv.push(...b.uv);this.stage.push(...b.stage);this.i.push(...b.i.map(i=>i+base));this.weld.push(...b.weld.map(g=>g.map(i=>i+base)));}
 geometry(){const g=new THREE.BufferGeometry();for(const [name,arr,n] of [['position',this.p,3],['aPigment',this.c,3],['uv',this.uv,2],['aAnchor',this.a,3],['aStage',this.stage,3],['aRoot',this.root,3]])g.setAttribute(name,new THREE.Float32BufferAttribute(arr,n));g.setIndex(this.i);g.computeVertexNormals();const n=g.attributes.normal;for(const group of this.weld){let sum=[0,0,0];for(const i of group)sum=add(sum,[n.getX(i),n.getY(i),n.getZ(i)]);const v=norm(sum);if(Math.hypot(...v)>.1)for(const i of group)n.setXYZ(i,...v);}n.needsUpdate=true;g.computeBoundingSphere();return g;}
 get triangles(){return this.i.length/3;}
 get height(){let h=0;for(let k=1;k<this.p.length;k+=3)h=Math.max(h,this.p[k]);return h;}
 get radius(){let r=0;for(let k=0;k<this.p.length;k+=3)r=Math.max(r,Math.hypot(this.p[k],this.p[k+2]));return r;}
}
function tube(b,curve,r0,r1,col=STEM,anchor=O,stage=ST,seg=7,sides=9){b.grid(sides,seg,(u,t)=>{const p=curve(t),f=frame(sub(curve(Math.min(1,t+.005)),curve(Math.max(0,t-.005)))),d=radial(f,u*TAU);return [add(p,mul(d,r0+(r1-r0)*t)),mix(col[0],col[1],.25+.5*t+.12*Math.cos(u*TAU))];},anchor,stage,3,seg>=6?5:seg>=5?4:2);}
function line(b,a,z,r=.009,tip=.004,col=STEM,anchor=a,stage=ST){const d=sub(z,a),bend=Math.hypot(...d)*.16; tube(b,t=>add(mix(a,z,t),mul(UP,bend*Math.sin(Math.PI*t))),r,tip,col,anchor,stage,3,7);}
function leaf(b,a,dir,len,w,rise,kind='oval',col=GREEN){const d=norm(dir),s=norm(cross(UP,d));b.grid(kind==='cut'?6:5,kind==='cut'?12:10,(u,t)=>{const x=u*2-1, prof=kind==='strap'?Math.sin(Math.PI*(.06+.94*t))**.72:Math.sin(Math.PI*t)**(kind==='heart'?.55:.82)*(kind==='heart'?1.20-.5*t:1.06-.12*t);const serr=kind==='cut'?.76+.24*Math.cos(t*Math.PI*8):kind==='serrated'?.92+.08*Math.cos(t*Math.PI*12):1;const width=w*prof*serr;const center=add(a,add(mul(d,len*t),add(mul(s,len*.07*Math.sin(Math.PI*t)),mul(UP,rise*t+len*.25*Math.sin(Math.PI*t)-len*.14*t**3))));const fold=-width*(.34*x*x+.10*x*Math.sin(t*4.2))+.045*w*Math.cos(t*18)*Math.abs(x)**3;const p=add(center,add(mul(s,x*width),mul(UP,fold)));let c=mix(col[0],col[1],.31+.45*t+.14*(1-Math.abs(x)));return [p,c];},a,phase(LF[0],LF[1],3));}
function stem(b,h,lean,r=.012){const curve=t=>[lean[0]*(t*t+.30*Math.sin(Math.PI*t)),h*t,lean[2]*(t*t-.22*Math.sin(Math.PI*t))];tube(b,curve,r,r*.38);return curve;}
function petal(b,center,axis,angle,spec,col,anchor,stage=FL){const f=frame(axis),d=radial(f,angle),side=radial(f,angle+Math.PI/2);const {r0=0,r1=.1,y0=0,y1=0,w=.05,cup=.02,ruff=0,shape=.75,seg=8,across=6,back=0,twist=.13,roundTip=.0}=spec;b.grid(Math.max(5,across),Math.max(8,seg),(u,t)=>{const x=u*2-1,prof=Math.sin(Math.PI*(.035+.965*t))**shape,rr=r0+(r1-r0)*t;const wav=ruff*(.63*Math.sin(7*x+5*t+angle)+.37*Math.sin(12*x-3*t))*t*t*Math.abs(x)**1.3;const asym=w*.13*Math.sin(t*Math.PI)*Math.sin(angle*2.3);const p=add(center,add(mul(d,rr-back*t*t*t-roundTip*x*x*t*t),add(mul(side,x*w*prof+asym),mul(f[2],y0+(y1-y0)*t+cup*Math.sin(Math.PI*t)+Math.abs(cup)*.57*x*x*prof+twist*w*x*Math.sin(Math.PI*t)+wav))));return [p,mix(col[0],col[1],clamp(.12+.80*Math.sin(t*Math.PI*.52)+.05*Math.abs(x),0,1))];},anchor,stage[2]===0?phase(stage[0],stage[1],4):stage);}
function dome(b,p,axis,r,h,col,anchor,stage=FL,sides=16,rings=6){const f=frame(axis);b.grid(sides,rings,(u,t)=>{const a=u*TAU,th=t*Math.PI/2;return [add(p,add(mul(radial(f,a),r*Math.sin(th)),mul(f[2],h*Math.cos(th)))),mix(col[1],col[0],t)];},anchor,stage,Math.min(sides,5));}
function ball(b,p,r,col,anchor,stage=FL){b.grid(10,6,(u,t)=>{let a=u*TAU,th=t*Math.PI;return [add(p,[r*Math.sin(th)*Math.cos(a),r*1.25*Math.cos(th),r*Math.sin(th)*Math.sin(a)]),mix(col[1],col[0],t)];},anchor,stage,3);}
function bell(b,p,axis,len,width,col,anchor,stage,spotted=false){const f=frame(axis),st=phase(stage[0],stage[1],spotted?1:5);b.grid(18,10,(u,t)=>{const ang=u*TAU,lip=t**5;const lobes=Math.cos(ang*5+.4);const r=width*(.13+.62*Math.sin(t*Math.PI*.72)+.36*t**4)*(1+.13*lobes*lip+.065*Math.cos(ang)*t);const z=len*(t+.10*lobes*lip+.095*Math.sin(ang)*t*t);const bend=mul(f[1],-.16*len*t*t);return [add(p,add(bend,add(mul(f[2],z),mul(radial(f,ang),r)))),mix(col[0],col[1],.18+.70*Math.sin(t*Math.PI*.55))];},anchor,st,5);}
function bloom(b,p,axis,r,colors,rng,peony=false,anchor=p,stage=FL){const n=peony?[6,5,3]:[6,5,3],rs=[1,.72,.40];/* owner 2026-12-01: 400-700 triangles each */const offset=rng()*TAU;for(let l=0;l<n.length;l++)for(let i=0;i<n[l];i++){const a=offset+TAU*(i+.5*l)/n[l]+(rng()-.5)*.22;const rad=r*rs[l]*(.91+.17*rng());petal(b,p,axis,a,{r0:r*.025,r1:rad,y0:r*.035*l,y1:r*(.24+.20*l),w:rad*(peony?.58:.67),cup:-r*(.09+.035*l),ruff:r*(peony?.10:.038),shape:.40,back:rad*(l>=2?.17:.06),twist:.22,roundTip:rad*.10},colors,anchor,stage);}if(peony)dome(b,add(p,mul(axis,r*.70)),axis,r*.12,r*.06,C('#b78a35','#f7d17d'),anchor,stage,10,3);}
function makePlant(kind,seed,palette,detail=1){const rng=rngOf(seed),b=new Builder(detail),sets=PALETTES[kind],paletteIndex=typeof palette==='number'?Math.abs(Math.floor(palette))%sets.length:typeof palette==='string'&&palette!=='summerMeadow'?([...palette].reduce((a,c)=>a+c.charCodeAt(0),0)+Math.floor(rng()*2))%sets.length:Math.floor(rng()*sets.length),pick=sets[paletteIndex],custom=palette&&typeof palette==='object'&&Array.isArray(palette[kind])&&palette[kind].length>=3&&palette[kind].every(x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x))?palette[kind]:pick;let colors=C(custom[0],custom[1]),accent=hex(custom[2]);const a=rng()*TAU, lean=mul(polar(a),.04+rng()*.035), rand=(lo,hi)=>lo+(hi-lo)*rng();const green=C('#36592e','#8eb45a');
 if(kind==='sunflower'){
  const s=stem(b,rand(.86,1.04),mul(lean,1.5),.018),p=s(1),axis=norm(add(mul(polar(a),.86),mul(UP,.48)));
  for(let i=0;i<5;i++){let t=.18+i*.135;leaf(b,s(t),polar(a+i*2.40),rand(.19,.26),.09,rand(-.02,.06),'heart');}
  for(let row=0;row<2;row++){const n=row===0?19:16;for(let i=0;i<n;i++)petal(b,p,axis,(i+row*.49)*TAU/n,{r0:.073,r1:rand(.165,.201)*(row? .87:1),w:rand(.024,.033),y0:row*.009-.008,y1:rand(-.025,.017)+row*.01,cup:-.017,ruff:.003,shape:.56,twist:.24,roundTip:.01},colors,p);}
  for(let i=0;i<9;i++)petal(b,p,mul(axis,-1),i*TAU/9,{r0:.02,r1:.115,w:.019,y1:.035,seg:5,across:4},green,p);
  dome(b,add(p,mul(axis,.008)),axis,.091,.026,[accent,hex('#9d6b35')],p,phase(.71,1,2),32,10);
 }else if(kind==='rose'||kind==='peony'){
  const pe=kind==='peony',s=stem(b,pe?.43:.40,lean,.011),top=s(1);const heads=[{p:add(top,[-.145,.13,.025]),r:pe?.105:.086},{p:add(top,[.13,.095,-.10]),r:pe?.095:.074},{p:add(top,[.045,.23,.10]),r:pe?.10:.079}];
  for(let i=0;i<heads.length;i++){const {p,r}=heads[i],base=s(.52+i*.14);line(b,base,p,.008,.004);const axis=norm(add(UP,mul(polar(i*2.4+a),.38)));bloom(b,p,axis,r,colors,rng,pe);}
  for(let i=0;i<(pe?5:6);i++){const d=polar(a+i*2.4),base=s(.12+i*.095),end=add(base,add(mul(d,.09),mul(UP,.025)));line(b,base,end,.004,.002);for(let j=-1;j<=1;j++)leaf(b,end,polar(a+i*2.4+j*.9),pe?.13:.115,pe?.036:.028,.02,pe?'cut':'serrated',C('#244c31','#7fa94d'));}
  const bud=add(top,[-.07,.025,-.12]);line(b,s(.72),bud,.006,.003);for(let i=0;i<5;i++)petal(b,bud,UP,i*TAU/5,{r1:.032,w:.021,y1:.058,cup:.018,shape:.45,seg:4,across:3},colors,bud);
 }else if(kind==='lily'){
  const s=stem(b,rand(.68,.83),lean,.011);for(let i=0;i<7;i++)leaf(b,s(.15+i*.087),polar(a+i*2.4),.18,.028,.065,'strap');
  for(let k=0;k<3;k++){const d=polar(a+k*TAU/3),p=add(s(.83+k*.085),add(mul(d,.11),mul(UP,.05))),axis=norm(add(mul(d,.68),mul(UP,.73)));line(b,s(.75+k*.10),p,.006,.004);
   for(let i=0;i<6;i++)petal(b,p,axis,i*TAU/6,{r0:.012,r1:.19,w:.045,y1:.067,cup:.075,back:.023,shape:.66,ruff:.003},colors,p,phase(.70+k*.035,1,.45));
   const f=frame(axis);for(let i=0;i<6;i++){const e=add(p,add(mul(axis,.102),mul(radial(f,i*TAU/6),.044)));line(b,p,e,.0025,.0018,C('#cdbb62','#f4e3a0'),p,phase(.70+k*.035,1));ball(b,e,.007,C('#7d4124','#dba94a'),p,phase(.70+k*.035,1));}
  }
 }else if(kind==='iris'){
  const s=stem(b,rand(.50,.66),lean,.011),p=s(1);for(let i=0;i<7;i++)leaf(b,[0,.02,0],polar(a+i*.93),rand(.18,.32),.024,rand(.33,.48),'strap',C('#3d6e50','#91b76d'));
  for(let i=0;i<3;i++){const t=a+i*TAU/3;petal(b,p,UP,t,{r0:.012,r1:.145,w:.056,y1:-.075,cup:.045,ruff:.008,shape:.53},colors,p);petal(b,p,UP,t+.09,{r0:.01,r1:.076,w:.014,y1:.005,cup:.026,shape:.75,seg:4,across:2},[accent,hex('#fff2a2')],p);petal(b,p,UP,t+Math.PI/3,{r0:.005,r1:.069,w:.043,y1:.13,cup:.016,back:.035,ruff:.006,shape:.52},colors,p);}
 }else if(kind==='foxglove'){
  const s=stem(b,rand(.85,1.03),lean,.012);for(let i=0;i<6;i++)leaf(b,s(.06+i*.075),polar(a+i*2.4),.20-.013*i,.045-.004*i,.035,'serrated');
  for(let i=0;i<11;i++){const t=.37+i*.056,d=polar(a+i*2.40),base=s(t),p=add(base,add(mul(d,.028+.016*(1-t)),mul(UP,.012))),size=1-i*.048;line(b,base,p,.0045,.003);const axis=norm(add(mul(d,.74),mul(UP,-.67)));bell(b,p,axis,.105*size,.040*size,colors,p,phase(.70+i*.014,.86+i*.011),true);for(let j=0;j<2;j++)petal(b,p,axis,j*TAU/2,{r1:.013*size,w:.007*size,y1:.020*size,cup:.002,seg:3,across:3},green,p);}
  const tip=s(1);for(let i=0;i<4;i++){let p=add(tip,add(mul(UP,.012*i),mul(polar(a+i*2.4),.011*(1-i/4))));ball(b,p,.013-i*.0018,colors,tip,phase(.87,1));}
 }else if(kind==='hydrangea'){
  const s=stem(b,.37,lean,.014),p=s(1);for(let i=0;i<6;i++)leaf(b,s(.13+i*.075),polar(a+i*2.4),.20,.072,.035,'serrated');
  // One dome made of discrete, four-petal flowers: a top, six middle, twelve outer.
  const R=.135;dome(b,p,UP,R*.94,R*.96,green,p,FL,14,5);for(let i=0;i<25;i++){const ring=i===0?0:i<=8?1:2,idx=ring===1?i-1:i-9,n=ring===1?8:16,ang=idx*TAU/n+ring*.28;const th=ring===0?0:ring===1?.62:1.15,axis=norm(add(mul(UP,Math.cos(th)),mul(polar(ang),Math.sin(th)))),q=add(p,mul(axis,R*(.97+.06*rng())));const r=ring===2?.033:.037;for(let j=0;j<4;j++)petal(b,q,axis,j*TAU/4+ang,{r0:.003,r1:r,w:r*.62,y1:.006,cup:.004,shape:.38,seg:3,across:2},colors,p);dome(b,q,axis,.006,.005,[accent,hex('#fff5cb')],p,FL,5,1);}
 }else if(kind==='bluebell'){
  for(let k=0;k<3;k++){let d=polar(a+k*2.4),h=rand(.25,.38),base=mul(d,.035);const s=t=>add(base,add(mul(d,.12*t*t),mul(UP,h*(Math.sin(t*1.9)/Math.sin(1.9)))));tube(b,s,.006,.003,STEM,O,ST,7,5);for(let i=0;i<4;i++){let t=.50+i*.15,p=s(t),q=add(p,add(mul(d,.025),mul(UP,-.014)));line(b,p,q,.003,.002);bell(b,q,norm(add(mul(d,.25),mul(UP,-1))),.060-.005*i,.024-.002*i,colors,q,phase(.70+i*.04,.87+i*.035));}}
  for(let i=0;i<7;i++)leaf(b,O,polar(a+i*.9),rand(.14,.22),.017,rand(.09,.17),'strap');
 }
 return b;
}

const EACH=690;/* owner 2026-12-01: each flower ideally 400-700 triangles */
function budgetPlant(kind,seed,palette,target,detail){let b;target=Math.min(target,EACH);for(let i=0;i<14;i++){b=makePlant(kind,seed,palette,detail);if(b.triangles<=target||detail<=.10)return b;detail=Math.max(.10,detail*Math.sqrt(target/b.triangles)*.97);}return b;}
// Layout is deterministic, and uses a conservative horizontal footprint for each
// complete plant (not merely the stem). Cross-stroke collisions are not managed here.
function curveOf(points){const ps=points.map(p=>{let v=p.position??p;return Array.isArray(v)?v.slice(0,3):[v.x,v.y,v.z];}).filter(p=>p.every(Number.isFinite));if(!ps.length)return null;const lengths=[0];for(let i=1;i<ps.length;i++)lengths.push(lengths[i-1]+Math.hypot(...sub(ps[i],ps[i-1])));const length=lengths.at(-1);return {length,sample(t){if(length<.003)return {p:ps[0],side:[0,0,1]};const d=clamp(t,0,1)*length;let i=1;while(i<lengths.length-1&&lengths[i]<d)i++;let delta=sub(ps[i],ps[i-1]),side=norm([-delta[2],0,delta[0]]);if(Math.hypot(...side)<.01)side=[0,0,1];return {p:mix(ps[i-1],ps[i],(d-lengths[i-1])/(lengths[i]-lengths[i-1]||1)),side};}};}
function scaleFor(options){const n=Number(options.size??1);return Number.isFinite(n)&&n>0?clamp(n<.25?n/.05:n,.1,20):1;}
// Exported CPU-only planner: exact index counts can be audited without WebGL.
export function planGardenPack(points,options={},quality=1){const cv=curveOf(points),kind=GARDEN_KINDS.includes(options.gardenKind)?options.gardenKind:'rose',seed=Number.isFinite(options.seed)?Math.floor(options.seed):4242,rng=rngOf(seed),scale=scaleFor(options),density=clamp((options.density??1)*quality,.35,2),batches=[],placements=[];if(!cv)return {batches,placements,triangles:0,drawCalls:0};const tap=cv.length<.003, length=cv.length/scale,studio=options.detail==='studio',budget=(kind==='cottage'?(studio?48000:12000):(studio?28000:8000))*Math.max(1,Math.ceil(length/1.6)),detail=studio?1.15:.85;let triangles=0;
 const accept=(p,r,h)=>placements.every(o=>Math.hypot(p[0]-o.p[0],p[2]-o.p[2])>=r+o.r||p[1]>=o.p[1]+o.h+.02*scale||o.p[1]>=p[1]+h+.02*scale);
 const addPlant=(batch,p,s,a,b)=>{const r=b.radius*s+.015*scale;placements.push({p,r,h:b.height*s});batch.instances.push({p,s,a});triangles+=b.triangles;};
 if(kind!=='cottage'){
  const variants=[budgetPlant(kind,seed+17,options.palette,budget/(tap?1:3),detail),budgetPlant(kind,seed+971,options.palette,budget/(tap?1:3),detail)];for(const b of variants)batches.push({builder:b,instances:[]});
  const radius=Math.max(...variants.map(b=>b.radius)),spacing=(2*radius+.07)/Math.sqrt(density);const count=tap?1:Math.min(256,Math.max(1,Math.floor(length/spacing)+1));const rows=kind==='bluebell'&&!tap?2:1;
  if(options.layout){ // bunches or single plants (owner 2026-12-01); up to five plants are one part
   const spots=layOutPlain(cv.length,u=>cv.sample(u),options.layout,radius*scale*.92,rng);
   spots.forEach((p,i)=>{const idx=spots.length<=5?0:i%2;addPlant(batches[idx],p,scale*(.85+rng()*.22),rng()*TAU,variants[idx]);});
  }else for(let i=0;i<count*rows;i++){const col=Math.floor(i/rows), row=i%rows, t=count===1?.5:col/(count-1);const sample=cv.sample(t),idx=placements.length%2,b=variants[idx],s=scale*(.85+rng()*.24),a=rng()*TAU,offset=rows===2?(row-.5)*(radius*2+.08)*scale:0,p=add(sample.p,mul(sample.side,offset));const r=b.radius*s+.015*scale;if(!accept(p,r,b.height*s)||triangles+b.triangles>budget)continue;addPlant(batches[idx],p,s,a,b);}
 }else{
  const species=['sunflower','foxglove','lily','iris','rose','peony','bluebell'];const repeat=tap?1:Math.min(32,Math.max(1,Math.ceil(length/1.6)));const compound=[new Builder(),new Builder(),new Builder(),new Builder()];
  if(tap){const b=budgetPlant(species[Math.floor(rng()*species.length)],seed+17,options.palette,budget,detail);const batch={builder:b,instances:[]};batches.push(batch);addPlant(batch,cv.sample(.5).p,scale,rng()*TAU,b);}
  else for(let j=0;j<repeat;j++)for(let i=0;i<species.length;i++){
   const k=species[i],b=budgetPlant(k,seed+17+i*971+j*719,options.palette,budget/(8*repeat),detail),col=i%4,row=Math.floor(i/4),sample=cv.sample((j+(col+.5)/4)/repeat);let s=scale*(.64+.10*rng())*Math.min(1,Math.max(.43,length/(1.6*repeat)));let p=add(sample.p,mul(sample.side,(row===0?.34:-.34)*scale)),r=b.radius*s+.015*scale;
   // On tight turns or short strokes, try smaller plants and wider spacing.
   for(let n=0;n<5&&!accept(p,r,b.height*s);n++){s*=.88;r=b.radius*s+.015*scale;p=add(sample.p,mul(sample.side,(row===0?1:-1)*(.34+.045*(n+1))*scale));}
   if(!accept(p,r,b.height*s)||triangles+b.triangles>budget)continue;compound[i%4].append(b,p,rng()*TAU,s);placements.push({p,r,h:b.height*s});triangles+=b.triangles;
  }
  if(!tap)for(const b of compound)if(b.triangles)batches.push({builder:b,instances:[{p:O,s:1,a:0}]});
 }
 const active=batches.filter(b=>b.instances.length);return {batches:active,placements,triangles,drawCalls:active.length};
}
const defaults=()=>({uTime:{value:0},uWindDir:{value:new THREE.Vector3(.94,0,.34)},uWindStrength:{value:.45},uSunDirection:{value:new THREE.Vector3(4.5,7.5,5).normalize()},uSunColor:{value:new THREE.Color('#ffecd0')},uSkyColor:{value:new THREE.Color('#f0f6f2')},uGroundColor:{value:new THREE.Color('#80947b')},uLitTint:{value:new THREE.Color(1,1,1)}});
function material(shared,growth,real){const d=defaults(),uniforms={};for(const k of Object.keys(d))uniforms[k]=shared?.[k]??d[k];uniforms.uGrowth=growth;uniforms.uReal={value:real?1:0};return new THREE.ShaderMaterial({uniforms,side:THREE.DoubleSide,vertexShader:`
 attribute vec3 aPigment; attribute vec3 aAnchor; attribute vec3 aStage; attribute vec3 aRoot;
 uniform float uGrowth; uniform float uTime; uniform float uWindStrength; uniform vec3 uWindDir;
 varying vec3 vPigment; varying vec3 vNormalW; varying vec3 vView; varying vec2 vUV; varying vec2 vStage;
 void main(){
  float g=smoothstep(aStage.x,aStage.y,uGrowth);
  vec3 local=mix(aAnchor,position,g);
  mat4 im=modelMatrix*instanceMatrix;
  vec3 p=(im*vec4(local,1.)).xyz;
  vec3 root=(im*vec4(aRoot,1.)).xyz;
  vec3 rel=p-root;
  float h=max(0.,rel.y), envelope=h*h/(.38+h);
  vec3 dir=normalize(vec3(uWindDir.x,0.,uWindDir.z)+vec3(.0001,0.,0.));
  vec3 lateral=vec3(-dir.z,0.,dir.x);
  float wave=sin(uTime*1.9+dot(root.xz,vec2(2.1,1.3))+h*1.4);
  float flutter=sin(uTime*4.1+dot(rel.xz,vec2(5.1,3.7))+h*2.);
  float w=clamp(uWindStrength,0.,2.);
  // Continuous displacement field shared by every stem/leaf/bloom at its joint.
  p+=envelope*w*(dir*(.036+.045*wave)+lateral*.018*flutter);
  vNormalW=normalize(mat3(im)*normal);vView=cameraPosition-p;
  vPigment=aPigment*instanceColor;vUV=uv;vStage=vec2(g,aStage.z);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }
 `,fragmentShader:`
 uniform vec3 uSunDirection;uniform vec3 uSunColor;uniform vec3 uSkyColor;uniform vec3 uGroundColor;uniform vec3 uLitTint;uniform float uReal;
 varying vec3 vPigment; varying vec3 vNormalW; varying vec3 vView; varying vec2 vUV; varying vec2 vStage;
 void main(){
  if(vStage.x<.002)discard;
  vec3 N=normalize(vNormalW)*(gl_FrontFacing?1.:-1.);vec3 L=normalize(uSunDirection);vec3 V=normalize(vView);
  float nl=dot(N,L),lam=max(0.,nl),hemi=N.y*.5+.5;
  vec3 pigment=vPigment;
  float tag=vStage.y;
  if(tag>.9 && tag<1.1){ // foxglove: markings on the inside, irregular, concentrated toward throat
    if(gl_FrontFacing){vec2 q=vUV*vec2(12.,7.);q.x+=.42*floor(q.y);vec2 id=floor(q);vec2 cell=fract(q)-.5;cell+=.16*vec2(sin(dot(id,vec2(13.1,7.7))),cos(dot(id,vec2(4.1,9.7))));float spots=1.-smoothstep(.12,.23,length(cell*vec2(1.,.78)));float zone=smoothstep(.20,.42,vUV.y)*(1.-smoothstep(.82,.98,vUV.y));pigment=mix(pigment,pigment*vec3(.47,.16,.37),spots*zone*.78);}
    else pigment*=.96+.06*sin(vUV.x*31.4159);
  }else if(tag>1.9 && tag<2.1){ // sunflower: procedural packed seed florets, no protruding diamonds
    float r=sin(vUV.y*1.5707963);float ring=r*15.;float j=floor(ring);float count=max(5.,floor((j+.5)*6.15));vec2 cell=vec2(fract(vUV.x*count+j*.381966)-.5,fract(ring)-.5);float kernel=1.-smoothstep(.24,.47,length(cell*vec2(1.,.84)));float glint=1.-smoothstep(.10,.31,length(cell+vec2(.13,.16)));pigment=mix(pigment*.52,pigment*1.19,kernel);pigment+=vec3(.14,.065,.013)*glint*kernel;float rim=smoothstep(.82,.97,r);pigment=mix(pigment,pigment*vec3(1.35,1.09,.73),rim);
  }else if(tag>2.9 && tag<3.1){ // leaf ribs and subtle secondary veins
    float x=abs(vUV.x*2.-1.);float rib=exp(-x*22.)*sin(vUV.y*3.14159);float veins=pow(.5+.5*cos((vUV.y-.28*x)*50.),14.)*sin(vUV.y*3.14159)*(1.-x);pigment*=1.+.23*rib+.065*veins;
  }else if(tag>3.9 && tag<4.1){float x=abs(vUV.x*2.-1.);float grain=cos(vUV.x*44.+vUV.y*3.)*.016; pigment*=1.+grain+.07*pow(x,4.)-.06*exp(-vUV.y*6.);}
  else if(tag>.1 && tag<.8){float stripe=exp(-abs(vUV.x-.5)*12.)*(1.-smoothstep(.35,.84,vUV.y));pigment=mix(pigment,pigment*vec3(.85,.59,.68),stripe*.5);}
  float wrap=clamp((nl+.65)/1.65,0.,1.);
  float band=.54+.23*smoothstep(-.28,.08,nl)+.23*smoothstep(.42,.70,nl);
  float diffuse=mix(band,.50+.50*wrap,uReal);
  vec3 ambient=mix(max(uGroundColor,vec3(.27,.31,.25)),mix(uSkyColor,vec3(.96,.94,.89),.35),hemi);
  float rim=pow(1.-abs(dot(N,V)),2.7);
  float transmission=max(0.,-nl);
  float spec=pow(max(0.,dot(N,normalize(L+V))),mix(25.,42.,uReal));
  vec3 outCol=pigment*(ambient*.62+uSunColor*diffuse*.82);
  outCol+=pigment*(rim*.13+transmission*mix(.17,.25,uReal))+uSunColor*spec*mix(.025,.075,uReal);
  outCol=outCol/(vec3(1.)+outCol*.13);
  gl_FragColor=vec4(max(outCol*uLitTint,vec3(0.)),1.);
  #include <colorspace_fragment>
 }
 `});}
export function paintGardenPack(system,points,options={}){
 const kind=GARDEN_KINDS.includes(options.gardenKind)?options.gardenKind:'rose',id=options.id??THREE.MathUtils.generateUUID(),seed=Number.isFinite(options.seed)?Math.floor(options.seed):Math.floor(Math.random()*4294967296),plan=planGardenPack(points,{...options,seed},system?.qualityScale??1),group=new THREE.Group(),growth={value:clamp(options.initialGrowth??0,0,1)},mat=material(system?.sharedUniforms,growth,options.look==='real'),meshes=[],rng=rngOf(seed+817),m=new THREE.Matrix4(),q=new THREE.Quaternion(),pos=new THREE.Vector3(),sz=new THREE.Vector3(),up=new THREE.Vector3(0,1,0);
 for(const batch of plan.batches){const geo=batch.builder.geometry(),mesh=new THREE.InstancedMesh(geo,mat,batch.instances.length);for(let i=0;i<batch.instances.length;i++){const {p,s,a}=batch.instances[i];pos.set(...p);sz.setScalar(s);q.setFromAxisAngle(up,-a);m.compose(pos,q,sz);mesh.setMatrixAt(i,m);const v=.92+rng()*.13;mesh.setColorAt(i,new THREE.Color(v,v*(.97+rng()*.06),v*(.97+rng()*.06)));}mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.frustumCulled=false;group.add(mesh);meshes.push(mesh);}
 const record={id,type:'garden_'+kind,seed,group,materials:[mat],meshes,uGrowth:growth,growth:growth.value,growthSpeed:clamp(options.growthSpeed??1,.2,2.5),isGrowing:growth.value<1,update(dt){if(this.isGrowing)this.setGrowth(growth.value+Math.max(0,dt)*.58*this.growthSpeed);if(!system?.sharedUniforms?.uTime)mat.uniforms.uTime.value+=Math.max(0,dt);},setGrowth(v){growth.value=clamp(v,0,1);this.growth=growth.value;this.isGrowing=this.growth<1;},resetGrowth(){this.setGrowth(0);},dispose(){for(const mesh of meshes){mesh.geometry.dispose();mesh.dispose();}mat.dispose();}};
 group.name=`botanical_stroke_${id}`;Object.assign(group.userData,{strokeId:id,strokeRecord:record,update:dt=>record.update(dt),setGrowth:v=>record.setGrowth(v),gardenStats:{drawCalls:plan.drawCalls,triangles:plan.triangles,plants:plan.placements.length}});system?.rootGroup?.add(group);system?.strokes?.set(id,record);return {group,strokeRecord:record};
}
