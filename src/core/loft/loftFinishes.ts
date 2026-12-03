import * as THREE from 'three';
import { createDichroicMaterial } from './LoftSurfaceEngine';

/** Surface finishes the Loft window offers. 'plain' is the old flat-colour look. */
export type LoftFinish =
  | 'plain'
  | 'silk'
  | 'velvet_crimson'
  | 'velvet_navy'
  | 'velvet_emerald'
  | 'dichroic_blaze'
  | 'dichroic_chill'
  | 'dichroic_rainbow';

export const LOFT_FINISHES: Array<{ id: LoftFinish; label: string }> = [
  { id: 'plain', label: 'Plain colour' },
  { id: 'silk', label: 'Sheer silk' },
  { id: 'velvet_crimson', label: 'Crimson velvet' },
  { id: 'velvet_navy', label: 'Navy velvet' },
  { id: 'velvet_emerald', label: 'Emerald velvet' },
  { id: 'dichroic_blaze', label: 'Dichroic warm' },
  { id: 'dichroic_chill', label: 'Dichroic cool' },
  { id: 'dichroic_rainbow', label: 'Dichroic rainbow' },
];

const VELVET_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vViewDir;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const VELVET_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uBaseColor;
uniform vec3 uSheenColor;
uniform vec3 uDeepColor;
uniform vec3 uLightDir;
uniform vec3 uSunColor;
uniform float uSheenPower;
uniform float uSheenScale;
varying vec3 vNormal;
varying vec3 vViewDir;
varying vec2 vUv;
void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(vViewDir);
  vec3 L = normalize(uLightDir);
  vec3 H = normalize(L + V);
  vec2 weaveUV = vUv * 180.0;
  float weave = (sin(weaveUV.x) * cos(weaveUV.y)) * 0.07;
  vec3 perturbedN = normalize(N + vec3(weave, weave * 0.5, weave));
  float NdotV = clamp(abs(dot(perturbedN, V)), 0.001, 1.0);
  float grazingFuzz = pow(1.0 - NdotV, uSheenPower) * uSheenScale;
  float NdotL = dot(perturbedN, L);
  float wrapLight = clamp((NdotL + 0.42) / 1.42, 0.0, 1.0);
  vec3 bodyColor = mix(uDeepColor, uBaseColor, pow(NdotV, 0.75));
  vec3 diffuse = bodyColor * (0.28 + 0.72 * wrapLight);
  vec3 velvetSheen = uSheenColor * grazingFuzz * (wrapLight * 0.55 + 0.45);
  float NdotH = max(dot(perturbedN, H), 0.0);
  vec3 specular = uSunColor * pow(NdotH, 14.0) * 0.25 * uSheenColor;
  gl_FragColor = vec4(diffuse + velvetSheen + specular, 1.0);
}
`;

const VELVET_COLOURS: Record<string, [number, number, number]> = {
  velvet_crimson: [0x780218, 0xff4a6e, 0x280008],
  velvet_navy: [0x0c1e3d, 0x38bdf8, 0x030814],
  velvet_emerald: [0x064e3b, 0x34d399, 0x022018],
};

function createVelvetMaterial(type: string, wireframe: boolean): THREE.ShaderMaterial {
  const [base, sheen, deep] = VELVET_COLOURS[type] ?? VELVET_COLOURS.velvet_crimson;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    wireframe,
    uniforms: {
      uBaseColor: { value: new THREE.Color(base) },
      uSheenColor: { value: new THREE.Color(sheen) },
      uDeepColor: { value: new THREE.Color(deep) },
      uLightDir: { value: new THREE.Vector3(0.5, 0.85, 0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff6ec) },
      uSheenPower: { value: 2.8 },
      uSheenScale: { value: 1.7 },
    },
    vertexShader: VELVET_VERTEX,
    fragmentShader: VELVET_FRAGMENT,
  });
}

/**
 * Material for a finish, or null for 'plain' (the caller keeps its flat colour).
 * Dichroic moves with time, so those get a small update on each draw.
 */
export function createLoftFinishMaterial(
  finish: LoftFinish | string | undefined,
  color: string | number,
  opacity: number,
  wireframe: boolean
): THREE.Material | null {
  if (!finish || finish === 'plain') return null;
  if (finish.startsWith('velvet')) return createVelvetMaterial(finish, wireframe);
  if (finish.startsWith('dichroic')) {
    return createDichroicMaterial(finish, { baseColor: color as any, wireframe, opacity: Math.max(opacity, 0.85) });
  }
  if (finish === 'silk') {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color as any),
      roughness: 0.25,
      metalness: 0.04,
      transmission: 0.65,
      thickness: 0.05,
      ior: 1.33,
      sheen: 1.0,
      sheenColor: new THREE.Color(0xffffff),
      sheenRoughness: 0.35,
      transparent: true,
      opacity: 0.88,
      wireframe,
      side: THREE.DoubleSide,
    });
  }
  return null;
}

/** Keeps the dichroic shimmer moving: call once on the mesh that carries a finish material. */
export function animateIfShader(mesh: THREE.Mesh): void {
  const mat = mesh.material as THREE.ShaderMaterial;
  if (mat && mat.uniforms && mat.uniforms.uTime) {
    mesh.onBeforeRender = () => {
      mat.uniforms.uTime.value = performance.now() / 1000;
    };
  }
}
