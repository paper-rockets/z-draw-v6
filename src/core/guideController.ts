import * as THREE from 'three';
import { createLoftFinishMaterial, animateIfShader } from './loft/loftFinishes';
import {
  ActiveGuideReference,
  BentGuideConfig,
  CollisionGuideMeshConfig,
  GuideRecipe,
  GuideShape,
  GuideState,
  SavedGuide,
  LoftSurfaceConfig,
  ScaffoldProxyType,
  StrokeDescriptor,
} from '../types';
import { LoftGuideEngine } from './loftEngine';
import { PrimitiveGenerator } from './primitiveGenerator';
import { GUIDES_CHANGED_EVENT, GUIDE_SEGMENTS_MAX, GUIDE_SEGMENTS_MIN, GUIDE_SHAPES, distanceOfNearestPoint, guideTopology } from './guideShapes';
import { ScaffoldingEngine } from './scaffoldingEngine';
import {
  clearMultiMirror,
  getMultiMirrorAxes,
  setMultiMirrorAxes,
  showExtraMirrorGuides,
  type MirrorAxisName,
} from './multiMirror';

interface RecentGuide {
  id: string;
  name: string;
  recipe: GuideRecipe | null;
  opacity: number;
  colorHex: string;
  transform: Pick<SavedGuide, 'position' | 'rotation' | 'scale'>;
}

export interface GuideControllerOptions {
  loftEngine: LoftGuideEngine;
  scaffoldingEngine: ScaffoldingEngine;
  getCamera: () => THREE.Camera;
  getCameraTarget: () => THREE.Vector3;
  getStrokes: () => Map<string, { descriptor: StrokeDescriptor; meshes: THREE.Mesh[] }>;
  getActiveLayerId: () => string;
  addPrimitiveToScene: (mesh: THREE.Mesh, name: string) => void;
  markDirty: () => void;
  /** Puts a step on the Undo list (a removed guide). */
  pushHistory?: (entry: GuideRemoveEntry) => void;
}

/** One Undo step: a guide that was closed. `liveId` is the guide's id while it is on screen. */
export interface GuideRemoveEntry {
  kind: 'guide-remove';
  guide: SavedGuide;
  liveId: string | null;
  timestamp: number;
}

export class GuideController {
  private options: GuideControllerOptions;
  /** The guide that was last closed or saved (Recall recent guide). */
  private recent: RecentGuide | null = null;
  private shieldRaycaster = new THREE.Raycaster();

  public customMirrorOrigin: THREE.Vector3 = new THREE.Vector3(0, 0, 0);
  public customMirrorNormal: THREE.Vector3 = new THREE.Vector3(1, 0, 0);
  public customMirrorEnabled: boolean = false;

  public activeGuide: ActiveGuideReference | null = null;
  private onActiveGuideChangeCallbacks: Set<(guide: ActiveGuideReference | null) => void> = new Set();

  constructor(options: GuideControllerOptions) {
    this.options = options;
  }

  // ==========================================
  // CUSTOM MIRROR PLANE
  // ==========================================

  public setCustomMirrorPlane(
    origin: { x: number; y: number; z: number },
    normal: { x: number; y: number; z: number },
    enabled: boolean
  ): void {
    clearMultiMirror(); // a single plane replaces any X / Y / Z mix
    this.customMirrorOrigin.set(origin.x, origin.y, origin.z);
    this.customMirrorNormal.set(normal.x, normal.y, normal.z).normalize();
    this.customMirrorEnabled = enabled;

    this.options.loftEngine.createOrUpdateMirrorPlaneMesh(
      this.customMirrorOrigin,
      this.customMirrorNormal,
      enabled,
      0.4
    );
  }

  /** Mirror on any mix of X / Y / Z at once (empty list = off). */
  public setMirrorAxes(axes: MirrorAxisName[]): void {
    if (axes.length === 0) {
      this.toggleCustomMirrorPlane(false);
      return;
    }
    const first = axes[0];
    this.setCustomMirrorPlane(
      { x: 0, y: 0, z: 0 },
      { x: first === 'x' ? 1 : 0, y: first === 'y' ? 1 : 0, z: first === 'z' ? 1 : 0 },
      true
    ); // this clears the old mix; the new one is set right after
    setMultiMirrorAxes(axes);
    showExtraMirrorGuides(this.options.loftEngine.getGuideRoot(), getMultiMirrorAxes());
  }

  public toggleCustomMirrorPlane(enabled: boolean): void {
    clearMultiMirror();
    this.customMirrorEnabled = enabled;
    this.options.loftEngine.createOrUpdateMirrorPlaneMesh(
      this.customMirrorOrigin,
      this.customMirrorNormal,
      enabled,
      0.4
    );
  }

  public getCameraOrientationForMirror(): {
    target: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
  } {
    const camera = this.options.getCamera();
    const cameraTarget = this.options.getCameraTarget();
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward).negate(); // View normal facing camera
    return {
      target: { x: cameraTarget.x, y: cameraTarget.y, z: cameraTarget.z },
      normal: { x: forward.x, y: forward.y, z: forward.z },
      rotation: { x: camera.rotation.x, y: camera.rotation.y, z: camera.rotation.z },
    };
  }

  // ==========================================
  // BENT 3D GUIDES
  // ==========================================

  public createPresetBentGuide(
    preset: 'wave' | 'arch' | 'spiral' | 'saddle',
    width: number = 0.35,
    opacity: number = 0.5
  ): BentGuideConfig {
    const guide = this.options.loftEngine.createPresetGuide(preset, width, opacity);
    if (guide) {
      this.setActiveGuide({ type: 'bent', id: guide.id, name: guide.name });
    }
    return guide;
  }

  public createBentGuideFromSelectedStroke(
    width: number = 0.35,
    opacity: number = 0.5
  ): BentGuideConfig | null {
    const activeLayerId = this.options.getActiveLayerId();
    let latestStroke: StrokeDescriptor | null = null;
    for (const entry of this.options.getStrokes().values()) {
      if (entry.descriptor.layerId === activeLayerId) {
        if (!latestStroke || entry.descriptor.createdAt > latestStroke.createdAt) {
          latestStroke = entry.descriptor;
        }
      }
    }

    if (!latestStroke || latestStroke.points.length < 2) return null;
    const curvePoints = latestStroke.points.map((p) => p.position);
    const guide = this.options.loftEngine.createBentGuideFromPoints(
      curvePoints,
      `Scaffold from ${latestStroke.id}`,
      width,
      opacity
    );
    if (guide) {
      this.setActiveGuide({ type: 'bent', id: guide.id, name: guide.name });
    }
    return guide;
  }

  public removeBentGuide(id: string): void {
    if (this.activeGuide?.id === id) {
      this.setActiveGuide(null);
    }
    this.options.loftEngine.removeBentGuide(id);
    this.options.markDirty();
  }

  public updateBentGuideParameters(id: string, params: Partial<BentGuideConfig>): BentGuideConfig | null {
    const updated = this.options.loftEngine.updateBentGuideParameters(id, params);
    this.options.markDirty();
    return updated;
  }

  /** Removes every bent guide and closes the guide bar. */
  public removeAllBentGuides(): void {
    if (this.activeGuide?.type === 'bent') this.setActiveGuide(null);
    this.options.loftEngine.removeAllBentGuides();
    this.options.markDirty();
  }

  public toggleBentGuideVisibility(id: string, visible: boolean): void {
    this.options.loftEngine.toggleGuideVisibility(id, visible);
  }

  public getBentGuides(): BentGuideConfig[] {
    return this.options.loftEngine.getGuides();
  }

  // ==========================================
  // MULTI-CURVE LOFTING & SURFACE SKINNING
  // ==========================================

  public getActiveLayerCurves(): { id: string; name: string; points: THREE.Vector3[] }[] {
    const list: { id: string; name: string; points: THREE.Vector3[] }[] = [];
    const activeLayerId = this.options.getActiveLayerId();
    let idx = 1;
    for (const entry of this.options.getStrokes().values()) {
      if (entry.descriptor.layerId === activeLayerId && entry.descriptor.points.length >= 2) {
        list.push({
          id: entry.descriptor.id,
          name: `Curve #${idx++} (${entry.descriptor.points.length} pts)`,
          points: entry.descriptor.points.map((p) => p.position.clone()),
        });
      }
    }
    return list;
  }

  public createLoftedSurface(
    id: string,
    name: string,
    curves: THREE.Vector3[][],
    options: {
      tension?: number;
      divisionsU?: number;
      divisionsV?: number;
      opacity?: number;
      color?: string | number;
      finish?: string;
      wireframe?: boolean;
    } = {}
  ): LoftSurfaceConfig | null {
    const loft = this.options.loftEngine.createLoftedSurfaceBetweenCurves(id, name, curves, options);
    this.options.markDirty();
    return loft;
  }

  public getLoftedSurfaces(): LoftSurfaceConfig[] {
    return this.options.loftEngine.getLoftedSurfaces();
  }

  public removeLoftedSurface(id: string): void {
    this.options.loftEngine.removeLoftedSurface(id);
    this.options.markDirty();
  }

  public toggleLoftedSurfaceVisibility(id: string, visible: boolean): void {
    this.options.loftEngine.toggleLoftedSurfaceVisibility(id, visible);
    this.options.markDirty();
  }

  public bakeLoftedSurfaceToModel(id: string, name: string): THREE.Mesh | null {
    const geom = this.options.loftEngine.bakeLoftedSurfaceToGeometry(id);
    if (!geom) return null;

    const existing = this.options.loftEngine.getLoftedSurfaces().find((s) => s.id === id);
    const color = existing?.color ?? 0x38bdf8;

    const mat = new THREE.MeshStandardMaterial({
      color: typeof color === 'string' ? new THREE.Color(color) : color,
      roughness: 0.4,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });

    const finishMat = createLoftFinishMaterial(existing?.finish, color, 1, false);
    const mesh = new THREE.Mesh(geom, finishMat ?? mat);
    if (finishMat) { mat.dispose(); animateIfShader(mesh); }
    // Marks the surface so the drawing file can save and rebuild it (see core/engineProject.ts)
    mesh.userData.primitiveKind = 'loft';
    mesh.userData.loftFinish = existing?.finish ?? 'plain';
    mesh.userData.loftColor = typeof color === 'string' ? color : '#' + new THREE.Color(color).getHexString();
    this.options.addPrimitiveToScene(mesh, name || `Loft ${id}`);

    // Clean up the temporary guide representation
    this.options.loftEngine.removeLoftedSurface(id);
    this.options.markDirty();
    return mesh;
  }

  // ==========================================
  // ACTIVE GUIDE & MANIFOLD HUD ENGINE
  // ==========================================

  public getActiveGuide(): ActiveGuideReference | null {
    return this.activeGuide;
  }

  public setActiveGuide(guide: ActiveGuideReference | null): void {
    this.activeGuide = guide;
    this.onActiveGuideChangeCallbacks.forEach((cb) => {
      try { cb(guide); } catch {}
    });
    this.options.markDirty();
  }

  public subscribeActiveGuideChange(cb: (guide: ActiveGuideReference | null) => void): () => void {
    this.onActiveGuideChangeCallbacks.add(cb);
    return () => this.onActiveGuideChangeCallbacks.delete(cb);
  }

  public getActiveGuideMesh(): THREE.Object3D | null {
    if (!this.activeGuide) return null;
    if (this.activeGuide.type === 'bent') {
      const bent = this.options.loftEngine.getGuides().find((g) => g.id === this.activeGuide!.id);
      return bent?.manifoldMesh || null;
    } else if (this.activeGuide.type === 'scaffold') {
      const scaffold = this.options.scaffoldingEngine.getScaffolds().find((s) => s.id === this.activeGuide!.id);
      return scaffold?.mesh || null;
    }
    return null;
  }

  public removeActiveGuide(): void {
    if (!this.activeGuide) return;
    if (this.activeGuide.type === 'bent') {
      this.removeBentGuide(this.activeGuide.id);
    } else {
      this.removeScaffold(this.activeGuide.id);
    }
  }

  // ==========================================
  // SCAFFOLDING & COLLISION MESH ENGINE
  // ==========================================

  public getScaffoldingEngine(): ScaffoldingEngine {
    return this.options.scaffoldingEngine;
  }

  public createProxyScaffold(type: ScaffoldProxyType, name?: string): CollisionGuideMeshConfig {
    const scaffold = this.options.scaffoldingEngine.createProxyScaffold(type, name);
    if (scaffold) {
      this.setActiveGuide({ type: 'scaffold', id: scaffold.id, name: scaffold.name });
    }
    return scaffold;
  }

  public loadCollisionMeshFromObject(object: THREE.Object3D, name: string = 'Collision Guide'): CollisionGuideMeshConfig {
    const scaffold = this.options.scaffoldingEngine.loadCollisionMeshFromObject(object, name);
    if (scaffold) {
      this.setActiveGuide({ type: 'scaffold', id: scaffold.id, name: scaffold.name });
    }
    return scaffold;
  }

  public removeScaffold(id: string): void {
    if (this.activeGuide?.id === id) {
      this.setActiveGuide(null);
    }
    this.options.scaffoldingEngine.removeScaffold(id);
    this.options.markDirty();
  }

  public updateScaffold(id: string, updates: Partial<CollisionGuideMeshConfig>): CollisionGuideMeshConfig | null {
    return this.options.scaffoldingEngine.updateScaffold(id, updates);
  }

  public getScaffolds(): CollisionGuideMeshConfig[] {
    return this.options.scaffoldingEngine.getScaffolds();
  }

  // ==========================================
  // 3D GUIDE LIKE FEATHER: primitives, close button, saved guides, Recall, shield
  // ==========================================

  private guidesChanged(): void {
    this.options.markDirty();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(GUIDES_CHANGED_EVENT));
  }

  private scaffoldConfig(id: string): CollisionGuideMeshConfig | undefined {
    return this.options.scaffoldingEngine.getScaffolds().find((s) => s.id === id);
  }

  getScaffoldGuide(id: string): CollisionGuideMeshConfig | null {
    return this.scaffoldConfig(id) ?? null;
  }

  // ---------- primitives ----------

  private buildPrimitive(shape: GuideShape, segments: number): THREE.Group {
    return PrimitiveGenerator.createPrimitiveMesh(guideTopology(shape, segments), 0x38bdf8, true);
  }

  /** A Cube / Pyramid / Sphere / Tube guide, always made at the orbit point and picked for editing. */
  createPrimitiveGuide(shape: GuideShape, segments?: number): CollisionGuideMeshConfig {
    const def = GUIDE_SHAPES.find((s) => s.id === shape)!;
    const seg = segments ?? def.segments;
    const config = this.loadCollisionMeshFromObject(this.buildPrimitive(shape, seg), `${def.name} guide`);
    const t = this.options.getCameraTarget();
    this.options.scaffoldingEngine.updateScaffold(config.id, {
      state: 'draw',
      confirmed: false,
      recipe: { kind: 'primitive', shape, segments: seg },
      transform: { position: [t.x, t.y, t.z], rotation: [0, 0, 0], scale: [1, 1, 1] },
    });
    this.guidesChanged();
    return config;
  }

  setGuideSegments(id: string, segments: number): void {
    const config = this.scaffoldConfig(id);
    if (!config || config.recipe?.kind !== 'primitive') return;
    const seg = Math.max(GUIDE_SEGMENTS_MIN, Math.min(GUIDE_SEGMENTS_MAX, Math.round(segments)));
    if (seg === config.recipe.segments) return;
    const group = this.buildPrimitive(config.recipe.shape, seg);
    group.name = `ScaffoldImport_${id}`;
    this.options.scaffoldingEngine.replaceObject(id, group);
    config.recipe = { ...config.recipe, segments: seg };
    this.options.markDirty();
  }

  // ---------- the close button ----------

  /** Done: the guide stays and the pen draws on it. */
  confirmGuide(id: string): void {
    const config = this.scaffoldConfig(id);
    if (!config) return;
    config.confirmed = true;
    config.state = 'draw';
    this.guidesChanged();
  }

  setGuideState(id: string, state: GuideState): void {
    const config = this.scaffoldConfig(id);
    if (!config) return;
    this.options.scaffoldingEngine.updateScaffold(id, { state, visible: state !== 'hide' });
    this.guidesChanged();
  }

  /** Slide sideways on the close button: 0 = fully see-through (a hidden pen target still catches lines). */
  setGuideOpacity(id: string, opacity: number): void {
    const config = this.scaffoldConfig(id);
    if (!config) return;
    this.options.scaffoldingEngine.updateScaffold(id, { opacity: Math.max(0, Math.min(1, opacity)) });
    this.options.markDirty();
  }

  /** The recipe and place of a guide, so it can be rebuilt (saved with the project, Recall). */
  private snapshot(config: CollisionGuideMeshConfig): SavedGuide | null {
    const recipe: GuideRecipe | null = config.recipe
      ?? (config.source === 'primitive_proxy' && config.proxyType ? { kind: 'proxy', proxyType: config.proxyType } : null);
    if (!recipe || !config.mesh) return null;
    const m = config.mesh;
    const deg = (r: number) => (r * 180) / Math.PI;
    return {
      id: config.id,
      name: config.name,
      recipe,
      state: config.state ?? 'draw',
      opacity: config.opacity,
      colorHex: config.colorHex,
      position: [m.position.x, m.position.y, m.position.z],
      rotation: [deg(m.rotation.x), deg(m.rotation.y), deg(m.rotation.z)],
      scale: [m.scale.x, m.scale.y, m.scale.z],
    };
  }

  private remember(config: CollisionGuideMeshConfig): void {
    const snap = this.snapshot(config);
    this.recent = {
      id: config.id,
      name: config.name,
      recipe: snap?.recipe ?? null,
      opacity: config.opacity,
      colorHex: config.colorHex,
      transform: snap ?? { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    };
  }

  /** Tap on the close button: the guide goes (Recall brings it back). */
  closeGuide(id: string): void {
    const config = this.scaffoldConfig(id);
    if (config) this.remember(config);
    const guide = config ? this.snapshot(config) : null;
    this.removeScaffold(id);
    this.guidesChanged();
    if (guide) this.options.pushHistory?.({ kind: 'guide-remove', guide, liveId: null, timestamp: Date.now() });
  }

  /** Undo of a closed guide: builds it again as it was and makes it the active guide. */
  restoreClosedGuide(entry: GuideRemoveEntry): void {
    if (entry.liveId && this.scaffoldConfig(entry.liveId)) return;
    const config = this.rebuild({ ...entry.guide, state: 'draw' });
    if (!config) return;
    config.confirmed = true;
    entry.liveId = config.id;
    if (this.recent?.name === entry.guide.name) this.recent = null;
    this.activateGuide(config.id);
  }

  /** Redo of a closed guide: takes it away again. */
  dropClosedGuide(entry: GuideRemoveEntry): void {
    if (!entry.liveId || !this.scaffoldConfig(entry.liveId)) return;
    const config = this.scaffoldConfig(entry.liveId);
    if (config) this.remember(config);
    this.removeScaffold(entry.liveId);
    entry.liveId = null;
    this.guidesChanged();
  }

  /** Slide up on the close button: the guide goes into the resources list and the bar closes. */
  saveGuide(id: string): void {
    const config = this.scaffoldConfig(id);
    if (!config) return;
    config.saved = true;
    config.confirmed = true;
    this.remember(config);
    this.options.scaffoldingEngine.updateScaffold(id, { state: 'draw', visible: true });
    this.setActiveGuide(null);
    this.guidesChanged();
  }

  /** Pick a saved guide again to move or reshape it, and draw on it. */
  activateGuide(id: string): void {
    const config = this.scaffoldConfig(id);
    if (!config) return;
    this.options.scaffoldingEngine.updateScaffold(id, { state: 'draw', visible: true });
    const ref: ActiveGuideReference = { type: 'scaffold', id, name: config.name };
    this.setActiveGuide(ref);
    this.guidesChanged();
  }

  deleteSavedGuide(id: string): void {
    this.closeGuide(id);
  }

  getSavedGuides(): CollisionGuideMeshConfig[] {
    return this.options.scaffoldingEngine.getScaffolds().filter((s) => s.saved);
  }

  // ---------- Recall recent guide ----------

  canRecallGuide(): boolean {
    return this.recent !== null;
  }

  recallGuide(): CollisionGuideMeshConfig | null {
    const r = this.recent;
    if (!r) return null;
    const existing = this.scaffoldConfig(r.id);
    if (existing) {
      this.activateGuide(existing.id);
      return existing;
    }
    if (!r.recipe) return null;
    const config = this.rebuild({ id: r.id, name: r.name, recipe: r.recipe, state: 'draw', opacity: r.opacity, colorHex: r.colorHex, ...r.transform });
    if (!config) return null;
    config.confirmed = true;
    this.recent = null;
    this.activateGuide(config.id);
    return config;
  }

  // ---------- saved with the project ----------

  private rebuild(s: SavedGuide): CollisionGuideMeshConfig | null {
    let config: CollisionGuideMeshConfig;
    if (s.recipe.kind === 'primitive') {
      config = this.options.scaffoldingEngine.loadCollisionMeshFromObject(this.buildPrimitive(s.recipe.shape, s.recipe.segments), s.name);
    } else {
      config = this.options.scaffoldingEngine.createProxyScaffold(s.recipe.proxyType, s.name);
    }
    this.options.scaffoldingEngine.updateScaffold(config.id, {
      state: s.state,
      visible: s.state !== 'hide',
      opacity: s.opacity,
      colorHex: s.colorHex,
      recipe: s.recipe,
      saved: true,
      confirmed: true,
      transform: { position: s.position, rotation: s.rotation, scale: s.scale },
    });
    return config;
  }

  exportSavedGuides(): SavedGuide[] {
    return this.getSavedGuides().map((c) => this.snapshot(c)).filter((s): s is SavedGuide => !!s);
  }

  /** Replaces the saved guides with the ones from a project (undefined = none). */
  importSavedGuides(list: SavedGuide[] | undefined): void {
    this.clearSavedGuides();
    for (const s of Array.isArray(list) ? list : []) {
      try { this.rebuild(s); } catch { /* one bad entry must not stop the project opening */ }
    }
    this.guidesChanged();
  }

  clearSavedGuides(): void {
    for (const c of this.getSavedGuides()) this.removeScaffold(c.id);
    this.recent = null;
  }

  // ---------- the shield ----------

  private shieldMeshes(): THREE.Mesh[] {
    const meshes = this.options.scaffoldingEngine.getShieldMeshes();
    for (const g of this.options.loftEngine.getGuides()) {
      if (g.visible && g.opacity > 0.02 && g.manifoldMesh) meshes.push(g.manifoldMesh);
    }
    return meshes;
  }

  /** How far along the ray the first guide in front of the lines is, or null when nothing stands there. */
  shieldDistance(ray: THREE.Ray): number | null {
    const meshes = this.shieldMeshes();
    if (meshes.length === 0) return null;
    this.shieldRaycaster.ray.copy(ray);
    this.shieldRaycaster.near = 0;
    this.shieldRaycaster.far = Infinity;
    const hit = this.shieldRaycaster.intersectObjects(meshes, false)[0];
    return hit ? hit.distance : null;
  }

  /**
   * True when a guide stands between the viewer and the line along this ray. `lineDistance` is how far along
   * the ray the line is; a line drawn on the guide itself lies at the same distance and is not covered.
   */
  isRayShielded(ray: THREE.Ray, lineDistance: number): boolean {
    const d = this.shieldDistance(ray);
    return d !== null && lineDistance > d + 0.03;
  }

  /** The same question for a point in the world, seen from the camera. */
  isPointShielded(camera: THREE.Camera, point: THREE.Vector3): boolean {
    const origin = camera.getWorldPosition(new THREE.Vector3());
    const dir = point.clone().sub(origin);
    const dist = dir.length();
    if (dist < 1e-6) return false;
    return this.isRayShielded(new THREE.Ray(origin, dir.divideScalar(dist)), dist);
  }
}
