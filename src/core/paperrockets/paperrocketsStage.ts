// PaperRockets Stage: background color or backplate picture, directional sun
// (direction, colour, strength), fill light, toon shading step, sun shadows, ground shadow, and fog.
import * as THREE from 'three';
import type { RocketFile } from './paperrocketsParse';
import type { SavedPaperRocketsStage } from '../../types';
import { paperrocketsUniforms, isPaperRocketsMaterial, makePaperRocketsGroundMaterial } from './paperrocketsMaterial';

export const ROCKET_SHADOW_LAYER = 7;

export interface PaperRocketsStageHost {
  getScene(): THREE.Scene;
  getRenderer(): THREE.WebGLRenderer;
  getStrokeMeshGroups(): THREE.Mesh[][];
  markDirty(): void;
  paperrocketsBeforeRender?: ((camera: THREE.Camera) => void) | null;
  skyEngine?: unknown;
  lightingController?: unknown;
}

export function coverFactors(imageAspect: number, screenAspect: number): [number, number] {
  const t = imageAspect > screenAspect ? Math.max(screenAspect, 1) : 1 / Math.min(screenAspect, 1);
  const r = imageAspect > screenAspect ? 1 / imageAspect : 1;
  const a = imageAspect > screenAspect ? 1 : imageAspect;
  return [t * r, t * a];
}

export function paperrocketsSunDirection(around: number, fromUp: number): THREE.Vector3 {
  const f = (around * Math.PI) / 180, u = (-fromUp * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(u) * Math.sin(f), Math.cos(u), Math.sin(u) * Math.cos(f)).normalize();
}

export function paperrocketsBounds(file: RocketFile): THREE.Sphere {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let count = 0;
  for (const g of Object.values(file.groups)) {
    for (const c of g.curves) {
      const pts = c.points;
      const step = pts.length > 20 ? Math.floor(pts.length / 10) : 1;
      for (let i = 0; i < pts.length; i += step) {
        const p = pts[i];
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
        count++;
      }
    }
  }
  const s = new THREE.Sphere();
  if (count > 0 && Number.isFinite(minX)) {
    const box = new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
    box.getBoundingSphere(s);
  } else {
    s.set(new THREE.Vector3(), 1);
  }
  return s.union(new THREE.Sphere(new THREE.Vector3(), 1));
}

async function pictureTexture(bytes: Uint8Array): Promise<THREE.Texture> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  try {
    const tex = await new THREE.TextureLoader().loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.matrixAutoUpdate = false;
    return tex;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class PaperRocketsStage {
  private host: PaperRocketsStageHost;
  private bounds = new THREE.Sphere(new THREE.Vector3(), 1);
  private sunDir = new THREE.Vector3(0, 1, 0);
  private background: THREE.Color | THREE.Texture | null = null;
  private backplate: THREE.Texture | null = null;
  private ground: THREE.Mesh | null = null;
  private shadowTarget: THREE.WebGLRenderTarget | null = null;
  private shadowCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  private depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.BackSide });
  private shadowSignature = '';
  private frame = 0;
  private lastAspect = 0;
  private saved: { background: THREE.Scene['background']; sky: boolean | null; grid: boolean | null; studioGround: boolean | null } | null = null;
  private active = false;
  private savedLook: SavedPaperRocketsStage | null = null;
  private shadowsWanted = false;

  constructor(host: PaperRocketsStageHost) {
    this.host = host;
    this.shadowCam.layers.set(ROCKET_SHADOW_LAYER);
  }

  isActive() { return this.active; }

  /** The look to keep in the saved project, while a drawing is open. */
  getSaved(): SavedPaperRocketsStage | null { return this.active ? this.savedLook : null; }

  setTitle(title: string): void { if (this.savedLook) this.savedLook.title = title; }

  /** Puts a saved look back (project reopened). */
  applySaved(saved: SavedPaperRocketsStage): Promise<void> {
    const pictures: Record<string, Uint8Array> = {};
    for (const [path, b64] of Object.entries(saved.pictures ?? {})) pictures[path] = base64ToBytes(b64);
    const file = { title: saved.title, stage: saved.stage, pictures, groups: {} } as unknown as RocketFile;
    return this.apply(file, saved.bounds);
  }

  async apply(file: RocketFile, savedBounds?: [number, number, number, number]): Promise<void> {
    this.clear();
    const stage = file.stage ?? {};
    const scene = this.host.getScene();
    const u = paperrocketsUniforms;
    const bg: number[] = stage.backgroundColor ?? [255, 255, 255];
    const render = stage.render !== false;
    const light = stage.light ?? {};
    const dir = light.directional ?? {};
    const sunCol: number[] = dir.color ?? [255, 255, 255];
    const strength = dir.intensity ?? 1;
    const angles: number[] = dir.direction ?? [0, 0];

    this.bounds = savedBounds ? new THREE.Sphere(new THREE.Vector3(savedBounds[0], savedBounds[1], savedBounds[2]), savedBounds[3]) : paperrocketsBounds(file);
    const platePath: string | undefined = stage.backplate?.path;
    const keptPictures: Record<string, string> = {};
    if (platePath && file.pictures?.[platePath]) keptPictures[platePath] = bytesToBase64(file.pictures[platePath]);
    this.savedLook = { title: file.title || '', stage, pictures: keptPictures, bounds: [this.bounds.center.x, this.bounds.center.y, this.bounds.center.z, this.bounds.radius] };
    this.sunDir = paperrocketsSunDirection(angles[0], angles[1]);
    u.uRender.value = render ? 1 : 0;
    u.uBackplateRaw.value = 0; // the drawing's own picture is fitted, not the plain app's screen-sized background
    u.uSunDir.value.copy(this.sunDir);
    u.uSunColor.value.set(sunCol[0] / 255, sunCol[1] / 255, sunCol[2] / 255).multiplyScalar(strength);
    u.uAmbient.value.set(bg[0] / 255, bg[1] / 255, bg[2] / 255);
    u.uBackColor.value.copy(u.uAmbient.value);
    u.uFogColor.value.copy(u.uAmbient.value);
    u.uFogOn.value = stage.fog ? 1 : 0;
    u.uToon.value = render && light.toonShading ? 1 : 0;
    u.uShadowOn.value = 0;
    this.shadowsWanted = render;

    // Fast background color initialization
    this.background = new THREE.Color().setRGB(bg[0] / 255, bg[1] / 255, bg[2] / 255, THREE.SRGBColorSpace);

    // Progressive asynchronous backplate image decode (does not block 3D stroke display)
    const plate = stage.backplate;
    const plateBytes = plate?.visibility !== false && plate?.path ? file.pictures[plate.path] : undefined;
    if (plateBytes) {
      pictureTexture(plateBytes).then((tex) => {
        if (!this.active) { tex.dispose(); return; }
        this.backplate = tex;
        u.uBackplate.value = tex;
        u.uBackplateOn.value = 1;
        this.background = tex;
        if (this.active) scene.background = tex;
        this.host.markDirty();
      }).catch((err) => {
        console.warn('[PaperRocketsStage] Could not decode backplate picture:', err);
      });
    }

    const sky = (this.host.skyEngine as any)?.skyMesh as THREE.Object3D | undefined;
    const grid = (this.host.lightingController as any)?.gridHelper as THREE.Object3D | undefined;
    // the app's own shadow floor would give a second ground shadow beside the drawing's own (owner 2026-10-26: double shadow)
    const studioGround = (this.host.lightingController as any)?.studioGroundMesh as THREE.Object3D | null | undefined;
    this.saved = { background: scene.background, sky: sky ? sky.visible : null, grid: grid ? grid.visible : null, studioGround: studioGround ? studioGround.visible : null };
    if (grid) grid.visible = !!stage.grid;
    if (studioGround) studioGround.visible = false;

    if (render && light.groundShadow) {
      this.ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300, 50, 50).lookAt(new THREE.Vector3(0, 1, 0)), makePaperRocketsGroundMaterial());
      this.ground.name = 'RocketGroundShadow';
      this.ground.renderOrder = -1;
      scene.add(this.ground);
    }

    this.active = true;
    this.shadowSignature = '';
    this.lastAspect = 0;
    const hook = (camera: THREE.Camera) => this.beforeRender(camera);
    if ('paperrocketsBeforeRender' in this.host) this.host.paperrocketsBeforeRender = hook;
    this.host.markDirty();
  }

  clear(): void {
    if (!this.active) return;
    const scene = this.host.getScene();
    if (this.host.paperrocketsBeforeRender) this.host.paperrocketsBeforeRender = null;
    if (this.saved) {
      if (scene.background === this.background) scene.background = this.saved.background;
      const sky = (this.host.skyEngine as any)?.skyMesh as THREE.Object3D | undefined;
      const grid = (this.host.lightingController as any)?.gridHelper as THREE.Object3D | undefined;
      if (sky && this.saved.sky !== null) sky.visible = this.saved.sky;
      if (grid && this.saved.grid !== null) grid.visible = this.saved.grid;
      const studioGround = (this.host.lightingController as any)?.studioGroundMesh as THREE.Object3D | null | undefined;
      if (studioGround && this.saved.studioGround !== null) studioGround.visible = this.saved.studioGround;
    }
    if (this.ground) {
      scene.remove(this.ground);
      this.ground.geometry.dispose();
      (this.ground.material as THREE.Material).dispose();
      this.ground = null;
    }
    this.backplate?.dispose();
    this.backplate = null;
    paperrocketsUniforms.uBackplate.value = null;
    paperrocketsUniforms.uBackplateOn.value = 0;
    paperrocketsUniforms.uShadowOn.value = 0;
    paperrocketsUniforms.uShadowMap.value = null;
    this.shadowTarget?.dispose();
    this.shadowTarget = null;
    this.saved = null;
    this.shadowsWanted = false;
    this.active = false;
    this.host.markDirty();
  }

  private beforeRender(camera: THREE.Camera): void {
    const renderer = this.host.getRenderer();
    const scene = this.host.getScene();
    const u = paperrocketsUniforms;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    u.uResolution.value.copy(size);

    // Owner 2026-10-26: picking a sky with a drawing open did nothing, because this hid the sky and put the
    // drawing's own background back every frame. A chosen sky now wins; Off brings the drawing's background back.
    const skyEngine = this.host.skyEngine as { skyMesh?: THREE.Object3D; getCurrentPreset?: () => { id: string } } | undefined;
    const skyChosen = (skyEngine?.getCurrentPreset?.().id ?? 'off') !== 'off';
    if (!skyChosen) {
      if (skyEngine?.skyMesh) skyEngine.skyMesh.visible = false;
      if (scene.background !== this.background) scene.background = this.background;
    }
    const aspect = size.x / Math.max(1, size.y);
    if (this.backplate && aspect !== this.lastAspect) {
      const img = this.backplate.image as { width: number; height: number };
      const [w, h] = coverFactors(img.width / img.height, aspect);
      this.backplate.matrix.setUvTransform((1 - w) / 2, (1 - h) / 2, w, h, 0, 0, 0);
      u.uBackplateAspect.value.set(w, h);
      this.lastAspect = aspect;
    }

    const camDir = camera.getWorldDirection(new THREE.Vector3());
    const camPos = camera.getWorldPosition(new THREE.Vector3());
    const f = this.bounds.center.clone().sub(camPos).dot(camDir);
    u.uFogNear.value = f - this.bounds.radius * 0.9;
    u.uFogFar.value = f + this.bounds.radius * 2.2;

    if (this.shadowsWanted && this.frame++ % 30 === 0) this.updateShadowsIfChanged(renderer, scene);
  }

  private updateShadowsIfChanged(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    let count = 0, verts = 0;
    const processMesh = (m: THREE.Mesh) => {
      const shaded = isPaperRocketsMaterial(m.material) && m.material.userData.rocketKind === 'SHADED';
      if (shaded) { m.layers.enable(ROCKET_SHADOW_LAYER); count++; verts += m.geometry.attributes.position?.count ?? 0; }
      else m.layers.disable(ROCKET_SHADOW_LAYER);
    };

    for (const meshes of this.host.getStrokeMeshGroups()) {
      for (const m of meshes) processMesh(m);
    }

    const batchMeshes: THREE.Mesh[] = (this.host as any)?.strokePipeline?.batchManager?.getBatchMeshes?.() ?? [];
    for (const m of batchMeshes) processMesh(m);

    const sig = `${count}|${verts}`;
    if (sig === this.shadowSignature) return;
    this.shadowSignature = sig;
    this.renderShadowMap(renderer, scene);
  }

  private renderShadowMap(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const size = Math.max(512, Math.min(4096, renderer.getDrawingBufferSize(new THREE.Vector2()).x));
    if (!this.shadowTarget || this.shadowTarget.width !== size) {
      this.shadowTarget?.dispose();
      this.shadowTarget = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size) });
    }
    const r = this.bounds.radius;
    const pos = this.sunDir.clone().multiplyScalar(r).add(this.bounds.center);
    const toGround = this.ground ? (pos.y + r) / Math.abs(this.sunDir.y || 1e-6) : 0;
    const cam = this.shadowCam;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 0.01;
    cam.far = Math.max(r * 2, toGround);
    cam.position.copy(pos);
    cam.lookAt(pos.clone().sub(this.sunDir));
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);

    const prev = {
      target: renderer.getRenderTarget(), override: scene.overrideMaterial, background: scene.background,
      autoClear: renderer.autoClear, shadows: renderer.shadowMap.enabled,
    };
    scene.overrideMaterial = this.depthOnly;
    scene.background = null;
    renderer.shadowMap.enabled = false;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.shadowTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev.target);
    renderer.autoClear = prev.autoClear;
    renderer.shadowMap.enabled = prev.shadows;
    scene.background = prev.background;
    scene.overrideMaterial = prev.override;

    const u = paperrocketsUniforms;
    u.uShadowMap.value = this.shadowTarget.depthTexture;
    u.uShadowMapSize.value.set(size, size);
    u.uShadowOn.value = 1;
    u.uShadowMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    this.host.markDirty();
  }
}
