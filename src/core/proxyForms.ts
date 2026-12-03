// Owner 2026-10-31: the mannequin, head, limb and car guides looked like cheap low-poly blobs. These are the smoother,
// better-proportioned versions (still plain drawing guides: smooth round forms, tapered limbs, a real car profile).
import * as THREE from 'three';

const SEG = 32;

const mesh = (geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0, scale?: [number, number, number]): THREE.Mesh => {
  const m = new THREE.Mesh(geometry);
  m.position.set(x, y, z);
  if (scale) m.scale.set(...scale);
  return m;
};

const ball = (r: number) => new THREE.SphereGeometry(r, SEG, Math.round(SEG * 0.75));

/** A rounded, tapered bar (top radius r1, bottom radius r2, straight part `len`), standing on y with its middle at 0. */
const taper = (r1: number, r2: number, len: number): THREE.LatheGeometry => {
  const pts: THREE.Vector2[] = [];
  const cap = 10;
  for (let i = 0; i <= cap; i++) {
    const a = (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * r2, -len / 2 - Math.sin(a) * r2));
  }
  for (let i = cap; i >= 0; i--) {
    const a = (i / cap) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * r1, len / 2 + Math.sin(a) * r1));
  }
  pts.sort((p, q) => p.y - q.y);
  return new THREE.LatheGeometry(pts, SEG);
};

export function buildMannequin(root: THREE.Group): void {
  root.add(mesh(ball(0.3), 0, -0.4, 0, [1.2, 0.8, 0.85]));              // pelvis
  root.add(mesh(taper(0.19, 0.22, 0.22), 0, -0.05, 0, [1.1, 1, 0.8]));  // waist
  root.add(mesh(ball(0.4), 0, 0.42, 0, [0.95, 1.12, 0.68]));            // ribcage, broad at the top
  root.add(mesh(taper(0.075, 0.085, 0.12), 0, 0.98, 0.02));            // neck
  root.add(mesh(ball(0.23), 0, 1.27, 0.03, [0.88, 1.12, 1]));           // skull
  root.add(mesh(ball(0.15), 0, 1.12, 0.09, [0.8, 0.9, 0.9]));           // jaw
  for (const s of [-1, 1]) {
    root.add(mesh(ball(0.1), s * 0.5, 0.8, 0));                         // shoulder
    root.add(mesh(taper(0.085, 0.065, 0.42), s * 0.54, 0.46, 0));       // upper arm
    root.add(mesh(taper(0.15, 0.11, 0.3), s * 0.17, -0.78, 0));         // thigh stub
  }
}

export function buildHead(root: THREE.Group): void {
  root.add(mesh(ball(0.5), 0, 0.2, 0, [0.8, 1, 1]));                    // cranium: the Loomis ball with its sides cut flat
  root.add(mesh(new THREE.CylinderGeometry(0.36, 0.17, 0.5, SEG), 0, -0.14, 0.06, [0.8, 1, 0.9])); // jaw tapering to the chin
  root.add(mesh(ball(0.15), 0, -0.4, 0.16, [1.1, 0.7, 0.9]));           // chin
  for (const s of [-1, 1]) root.add(mesh(ball(0.1), s * 0.4, 0.05, -0.02, [0.35, 1.2, 0.8])); // ears
  const eyeLine = new THREE.TorusGeometry(0.505, 0.012, 8, 64);
  const eye = mesh(eyeLine, 0, 0.2, 0, [0.8, 1, 1]); eye.rotation.x = Math.PI / 2; root.add(eye);
  const centre = mesh(new THREE.TorusGeometry(0.505, 0.012, 8, 64), 0, 0.2, 0); centre.rotation.y = Math.PI / 2; root.add(centre);
  const nose = mesh(new THREE.ConeGeometry(0.07, 0.2, 4), 0, 0.0, 0.5); nose.rotation.x = -Math.PI / 5; root.add(nose);
}

export function buildLimb(root: THREE.Group): void {
  root.add(mesh(ball(0.17), 0, 0.82, 0));                               // shoulder
  root.add(mesh(taper(0.13, 0.1, 0.62), 0, 0.37, 0));                   // upper arm
  root.add(mesh(ball(0.11), 0, -0.02, 0));                              // elbow
  root.add(mesh(taper(0.1, 0.06, 0.58), 0, -0.4, 0));                   // forearm
  root.add(mesh(ball(0.09), 0, -0.82, 0, [1, 1.7, 0.45]));              // hand
}

export function buildCar(root: THREE.Group): void {
  // Side view (x = along the car, y = up), pushed out across the width and rounded at the edges.
  const side = new THREE.Shape();
  side.moveTo(-1.25, -0.12);
  side.lineTo(-1.25, 0.2);
  side.lineTo(-0.75, 0.28);
  side.lineTo(-0.5, 0.64);
  side.lineTo(0.25, 0.64);
  side.lineTo(0.6, 0.3);
  side.lineTo(1.25, 0.22);
  side.lineTo(1.25, -0.12);
  side.closePath();
  const body = new THREE.ExtrudeGeometry(side, { depth: 0.8, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 5, curveSegments: 12 });
  body.translate(0, 0, -0.4);
  body.rotateY(-Math.PI / 2);
  root.add(mesh(body));
  for (const x of [-0.52, 0.52]) for (const z of [-0.8, 0.8]) {
    const wheel = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.16, SEG), x, -0.1, z);
    wheel.rotation.z = Math.PI / 2;
    root.add(wheel);
  }
}
