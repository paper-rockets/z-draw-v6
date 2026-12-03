import * as THREE from 'three';
import { MaterialCache } from '../materialCache';
import { globalShaderRegistry } from '../animatedShaders';
import { createClayLibraryMaterial } from './clayMaterial';
import type { SDFRaymarchEngine } from './SDFRaymarchEngine';

export class ClayMaterialPreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private cache = new MaterialCache();
  private mesh: THREE.Mesh | null = null;
  private material: THREE.Material | null = null;
  private frameKey = '';
  private dirty = true;
  private lastFrame = 0;
  public presetId = '';

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2));
    const key = new THREE.DirectionalLight(0xffffff, 3); key.position.set(3, 4, 5); this.scene.add(key);
  }

  setPreset(id: string): void {
    this.presetId = id;
    this.material = createClayLibraryMaterial(id, this.cache);
    if (!this.material) { this.canvas.style.visibility = 'hidden'; return; }
    if (this.mesh) this.mesh.material = this.material;
    this.dirty = true;
  }

  rebuild(engine: SDFRaymarchEngine): void {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    if (!this.material || !engine.capsuleCount) { this.canvas.style.visibility = 'hidden'; return; }
    const generated = engine.createMesh(32);
    (generated.material as THREE.Material).dispose();
    generated.material = this.material;
    this.mesh = generated;
    this.scene.add(generated);
    this.canvas.style.visibility = 'visible';
    this.dirty = true;
  }

  cloneMaterial(): THREE.Material | null {
    if (!this.material) return null;
    const clone = this.material.clone();
    if (clone instanceof THREE.ShaderMaterial) globalShaderRegistry.register(clone);
    return clone;
  }

  render(engine: SDFRaymarchEngine, time: number): void {
    if (!this.mesh || !this.material) return;
    const state = engine.cameraState;
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    if (!width || !height) return;
    const texture = (this.material as THREE.MeshMatcapMaterial).matcap;
    const key = [...state.position, ...state.target, ...state.up, width, height, texture?.version ?? 0].join(',');
    const animated = this.material instanceof THREE.ShaderMaterial;
    if (!this.dirty && key === this.frameKey && (!animated || time - this.lastFrame < 33)) return;
    this.frameKey = key; this.lastFrame = time; this.dirty = false;
    if (this.renderer.domElement.width !== Math.round(width * this.renderer.getPixelRatio()) || this.renderer.domElement.height !== Math.round(height * this.renderer.getPixelRatio())) this.renderer.setSize(width, height, false);
    this.camera.fov = state.fov; this.camera.aspect = width / height;
    this.camera.near = 0.01; this.camera.far = 100;
    this.camera.position.fromArray(state.position); this.camera.up.fromArray(state.up);
    this.camera.lookAt(new THREE.Vector3(...state.target)); this.camera.updateProjectionMatrix();
    if (animated) {
      const uniforms = (this.material as THREE.ShaderMaterial).uniforms;
      for (const name of ['uTime', 'u_time', 'time', 'iTime']) if (uniforms[name]) uniforms[name].value = time * 0.001;
      for (const name of ['uResolution','u_resolution','resolution']) uniforms[name]?.value?.set(width,height);
      uniforms.iResolution?.value?.set(width,height,1);
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    this.cache.clear();
    this.renderer.dispose();
  }
}
