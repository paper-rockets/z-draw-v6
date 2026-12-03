import * as THREE from 'three';

export class AtomicHistory {
  constructor({ capture, restore, limit = 30 }) {
    this.capture = capture; this.restore = restore; this.limit = limit;
    this.entries = []; this.index = -1; this.pending = false;
    this.commit();
  }
  commit() {
    const snapshot = JSON.stringify(this.capture());
    this.pending = false;
    if (this.entries[this.index] === snapshot) return false;
    this.entries.splice(this.index + 1);
    this.entries.push(snapshot);
    if (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length - 1;
    return true;
  }
  begin() { if (this.pending) this.commit(); }
  requestCommit() { this.pending = true; }
  settle(idle) { if (idle && this.pending) this.commit(); }
  undo() {
    this.commit();
    if (this.index <= 0) return false;
    this.restore(JSON.parse(this.entries[--this.index])); return true;
  }
  redo() {
    if (this.index >= this.entries.length - 1) return false;
    this.restore(JSON.parse(this.entries[++this.index])); return true;
  }
  get status() { return { canUndo: this.index > 0, canRedo: this.index < this.entries.length - 1, count: this.entries.length }; }
}

// Fixed substeps keep high/low damping settings stable at different frame rates.
export function springStep(state, settings, seconds) {
  let remaining = Math.max(0, Math.min(0.064, seconds));
  while (remaining > 0) {
    const dt = Math.min(1 / 240, remaining);
    state.v += (-settings.rubberBandStiffness * state.x - settings.rubberBandDamping * state.v) * dt;
    state.x += state.v * dt;
    remaining -= dt;
  }
  if (Math.abs(state.x) < 0.01 && Math.abs(state.v) < 0.05) { state.x = 0; state.v = 0; }
  return state;
}

export function hapticPulse(navigatorLike, strength, kind = 'tick') {
  if (!(strength > 0) || typeof navigatorLike?.vibrate !== 'function') return false;
  const duration = typeof kind === 'number' ? kind : ({ start: 28, tick: 10, snap: 35 }[kind] || 10);
  try { return navigatorLike.vibrate(Math.max(1, Math.round(duration * Math.min(1, strength)))); }
  catch { return false; }
}

export function parseNumeric(value, kind = 'distance') {
  const match = String(value).trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|m|deg|°|x|×|%)?$/i);
  if (!match) throw new TypeError('Enter a number with m, cm, mm, degrees, x or %');
  const amount = Number(match[1]), unit = (match[2] || '').toLowerCase();
  if (!Number.isFinite(amount)) throw new TypeError('Number must be finite');
  if (kind === 'distance') {
    if (unit && !['m', 'cm', 'mm'].includes(unit)) throw new TypeError('Distance needs m, cm or mm');
    return amount * ({ mm: 0.001, cm: 0.01, m: 1, '': 1 }[unit]);
  }
  if (kind === 'angle') {
    if (unit && !['deg', '°'].includes(unit)) throw new TypeError('Angle needs degrees');
    return THREE.MathUtils.degToRad(amount);
  }
  if (kind === 'scale') {
    if (unit && !['x', '×', '%'].includes(unit)) throw new TypeError('Scale needs x or %');
    const factor = unit === '%' ? amount / 100 : amount;
    if (factor <= 0) throw new RangeError('Scale must be positive');
    return factor;
  }
  throw new TypeError('Unknown numeric input type');
}

export function cloneEditable(object) {
  const copy = object.clone(true);
  copy.traverse(child => {
    if (child.geometry) child.geometry = child.geometry.clone();
    if (child.material) child.material = Array.isArray(child.material) ? child.material.map(m => m.clone()) : child.material.clone();
  });
  return copy;
}

const axisVector = axis => {
  if (!['x', 'y', 'z'].includes(axis)) throw new TypeError('Axis must be x, y or z');
  return new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
};

export class GizmoFunctions {
  constructor({ getTarget, getCamera, cam, pivot, onCamera, addObject, onTarget, onChange = () => {} }) {
    Object.assign(this, { getTarget, getCamera, cam, pivot, onCamera, addObject, onTarget, onChange });
    this.symmetryAxes = []; this.mirrors = []; this.lastAxis = null;
  }
  pivotWorld() { const o = this.getTarget(); o.updateWorldMatrix(true, true); return o.localToWorld(this.pivot.clone()); }
  setPivotWorld(point) { this.getTarget().updateWorldMatrix(true, true); this.pivot.copy(this.getTarget().worldToLocal(point.clone())); this.onChange(); }
  applyWorldMatrix(matrix) {
    const o = this.getTarget(); o.updateWorldMatrix(true, true);
    const local = matrix.clone().multiply(o.matrixWorld);
    if (o.parent) local.premultiply(o.parent.matrixWorld.clone().invert());
    local.decompose(o.position, o.quaternion, o.scale); o.updateMatrixWorld(true); this.onChange();
  }
  rotate(axis, radians, frame = 'world') {
    if (!Number.isFinite(radians)) throw new TypeError('Rotation must be finite');
    let direction = typeof axis === 'string' ? axisVector(axis) : axis.clone().normalize();
    if (frame === 'local') direction.applyQuaternion(this.getTarget().getWorldQuaternion(new THREE.Quaternion()));
    const p = this.pivotWorld();
    this.applyWorldMatrix(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(direction, radians))
      .multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)));
  }
  scale(axis, factor) {
    if (!Number.isFinite(factor) || factor <= 0) throw new RangeError('Scale must be positive');
    const o = this.getTarget(), before = this.pivotWorld();
    if (axis === 'uniform') o.scale.multiplyScalar(factor);
    else { axisVector(axis); o.scale[axis] *= factor; }
    o.updateMatrixWorld(true);
    const after = this.pivotWorld();
    const localBefore = o.parent ? o.parent.worldToLocal(before.clone()) : before;
    const localAfter = o.parent ? o.parent.worldToLocal(after.clone()) : after;
    o.position.add(localBefore.sub(localAfter)); o.updateMatrixWorld(true); this.onChange();
  }
  translate(axis, amount, frame = 'world') {
    if (!Number.isFinite(amount)) throw new TypeError('Translation must be finite');
    const o = this.getTarget(), direction = axisVector(axis);
    if (frame === 'local') direction.applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
    this.applyWorldMatrix(new THREE.Matrix4().makeTranslation(...direction.multiplyScalar(amount).toArray()));
  }
  dropToGround() {
    const o = this.getTarget(); o.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(o);
    if (!bounds.isEmpty()) this.translate('y', -bounds.min.y);
  }
  faceCamera() {
    const o = this.getTarget(), camera = this.getCamera(), world = camera.getWorldQuaternion(new THREE.Quaternion());
    const current = o.getWorldQuaternion(new THREE.Quaternion());
    const delta = world.multiply(current.invert());
    const p = this.pivotWorld();
    this.applyWorldMatrix(new THREE.Matrix4().makeTranslation(p.x,p.y,p.z)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(delta))
      .multiply(new THREE.Matrix4().makeTranslation(-p.x,-p.y,-p.z)));
  }
  cardinalAlign() {
    const o = this.getTarget(), q = o.getWorldQuaternion(new THREE.Quaternion());
    let closest = null, score = -1;
    for (let x=0;x<4;x++) for (let y=0;y<4;y++) for (let z=0;z<4;z++) {
      const candidate = new THREE.Quaternion().setFromEuler(new THREE.Euler(x*Math.PI/2,y*Math.PI/2,z*Math.PI/2));
      const similarity = Math.abs(candidate.dot(q));
      if (similarity > score) { score = similarity; closest = candidate; }
    }
    const delta = closest.multiply(q.invert()), p = this.pivotWorld();
    this.applyWorldMatrix(new THREE.Matrix4().makeTranslation(p.x,p.y,p.z)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(delta))
      .multiply(new THREE.Matrix4().makeTranslation(-p.x,-p.y,-p.z)));
  }
  duplicate() { const copy = cloneEditable(this.getTarget()); copy.userData.gizmoManaged = true; this.addObject(copy); this.onTarget(copy); this.onChange(); return copy; }
  stamp() { const copy = cloneEditable(this.getTarget()); copy.userData.gizmoManaged = true; this.addObject(copy); this.onChange(); return copy; }
  recenter() {
    const bounds = new THREE.Box3().setFromObject(this.getTarget());
    if (bounds.isEmpty()) return;
    bounds.getCenter(this.cam.target);
    const radius = bounds.getSize(new THREE.Vector3()).length()/2;
    const fov = THREE.MathUtils.degToRad(this.getCamera().fov || 40);
    this.cam.r = Math.max(0.1, radius / Math.sin(fov/2) * 1.15); this.onCamera(); this.onChange();
  }
  snapView(axis) {
    const match = String(axis).toLowerCase().match(/^([+-]?)([xyz])$/);
    if (!match) throw new TypeError('View must be x, y, z, -x, -y or -z');
    let sign = match[1] === '-' ? -1 : 1;
    if (!match[1] && this.lastAxis === axis) sign = -1;
    this.lastAxis = sign < 0 ? null : axis;
    this.cam.yaw = match[2] === 'x' ? sign*Math.PI/2 : match[2] === 'z' && sign < 0 ? Math.PI : 0;
    this.cam.pitch = match[2] === 'y' ? sign*(Math.PI/2-0.00001) : 0;
    this.onCamera(); this.onChange();
  }
  perfectView(toleranceDegrees = 0.5) {
    const direction = this.getCamera().getWorldDirection(new THREE.Vector3());
    const threshold = Math.cos(THREE.MathUtils.degToRad(toleranceDegrees));
    for (const axis of ['x','y','z']) if (Math.abs(direction[axis]) >= threshold) return `${direction[axis] > 0 ? '-' : '+'}${axis}`;
    return null;
  }
  orientation() {
    const model = this.getTarget().getWorldQuaternion(new THREE.Quaternion());
    const camera = this.getCamera().getWorldQuaternion(new THREE.Quaternion()).invert();
    return camera.multiply(model).toArray();
  }
  setSymmetry(axes = []) {
    if (!Array.isArray(axes) || axes.some(a=>!['x','y','z'].includes(a))) throw new TypeError('Symmetry axes must be x, y or z');
    this.symmetryAxes = [...new Set(axes)]; this.clearMirrors(); this.syncMirrors(); this.onChange();
  }
  clearMirrors() { this.mirrors.forEach(o=>o.parent?.remove(o)); this.mirrors=[]; this.mirrorSource=null; this.mirrorSignature=null; }
  syncMirrors() {
    const source=this.getTarget(); source.updateWorldMatrix(true,true);
    let signature=''; source.traverse(o=>{if(o.geometry)signature+=o.uuid+o.geometry.uuid+(o.geometry.attributes.position?.version||0);});
    if (source !== this.mirrorSource || signature !== this.mirrorSignature) {
      this.clearMirrors(); this.mirrorSource=source; this.mirrorSignature=signature;
      for(let mask=1;mask<(1<<this.symmetryAxes.length);mask++) {
        const copy=source.clone(true); copy.userData={gizmoMirror:true};
        copy.userData.mirrorAxes=this.symmetryAxes.filter((_,i)=>mask&(1<<i));
        source.parent?.add(copy); this.mirrors.push(copy);
      }
    }
    for(const copy of this.mirrors) {
      const scales={x:1,y:1,z:1};copy.userData.mirrorAxes.forEach(a=>scales[a]=-1);
      const matrix=new THREE.Matrix4().makeScale(scales.x,scales.y,scales.z).multiply(source.matrixWorld);
      if(copy.parent)matrix.premultiply(copy.parent.matrixWorld.clone().invert());
      matrix.decompose(copy.position,copy.quaternion,copy.scale);copy.visible=source.visible;copy.updateMatrixWorld(true);
    }
  }
  sculpt({mode,center,radius,strength=0.1,vector=[0,0,0]}) {
    if(!['push','pinch','inflate','smooth'].includes(mode))throw new TypeError('Unknown sculpt mode');
    if(!Array.isArray(center)||center.length!==3||!center.every(Number.isFinite)||!Number.isFinite(radius)||radius<=0||!Number.isFinite(strength)||!Array.isArray(vector)||vector.length!==3||!vector.every(Number.isFinite))throw new TypeError('Invalid sculpt brush');
    const origin=new THREE.Vector3(...center), force=new THREE.Vector3(...vector), root=this.getTarget();
    root.updateWorldMatrix(true,true);
    root.traverse(mesh=>{
      if(!mesh.isMesh||!mesh.geometry?.attributes.position)return;
      mesh.geometry=mesh.geometry.clone(); const geometry=mesh.geometry,positions=geometry.attributes.position;
      const old=positions.array.slice(), normals=geometry.attributes.normal, inverse=mesh.matrixWorld.clone().invert();
      const neighbors=Array.from({length:positions.count},()=>new Set());
      if(mode==='smooth') {
        const indices=geometry.index?.array || Array.from({length:positions.count},(_,i)=>i);
        for(let i=0;i+2<indices.length;i+=3)for(let a=0;a<3;a++)for(let b=0;b<3;b++)if(a!==b)neighbors[indices[i+a]].add(indices[i+b]);
      }
      for(let i=0;i<positions.count;i++) {
        const local=new THREE.Vector3(old[i*3],old[i*3+1],old[i*3+2]);
        const world=local.clone().applyMatrix4(mesh.matrixWorld), distance=world.distanceTo(origin);
        if(distance>=radius)continue;
        const t=1-distance/radius, weight=t*t*(3-2*t), delta=new THREE.Vector3();
        if(mode==='push')delta.copy(force).multiplyScalar(strength*weight);
        if(mode==='pinch')delta.copy(origin).sub(world).multiplyScalar(strength*weight);
        if(mode==='inflate') {
          if(normals)delta.fromBufferAttribute(normals,i).applyMatrix3(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize();
          else delta.copy(world).sub(origin).normalize();
          delta.multiplyScalar(strength*weight);
        }
        if(mode==='smooth'&&neighbors[i].size) {
          const average=new THREE.Vector3();for(const n of neighbors[i])average.add(new THREE.Vector3(old[n*3],old[n*3+1],old[n*3+2]));
          average.divideScalar(neighbors[i].size).applyMatrix4(mesh.matrixWorld);
          delta.copy(average).sub(world).multiplyScalar(Math.max(0,Math.min(1,strength))*weight);
        }
        world.add(delta).applyMatrix4(inverse); positions.setXYZ(i,world.x,world.y,world.z);
      }
      positions.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
    });
    this.syncMirrors();this.onChange();
  }
}
