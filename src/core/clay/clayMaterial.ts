import * as THREE from "three";
import { MaterialCache } from "../materialCache";
import { ALL_MATERIAL_PRESETS } from "../../presets/materialPresets";
import type { BrushSettings } from "../../types";

/** Same authored materials as the main Looks library, suitable for a real clay mesh. */
export function createClayLibraryMaterial(id: string, cache = new MaterialCache()): THREE.Material | null {
    const preset = ALL_MATERIAL_PRESETS.find((p: any) => p.id === id) as any;
    if (!preset) return null;
    const material = cache.getStrokeMaterial({
      profile: 'tube', color: '#ffffff', solidColor: '#ffffff', size: 0.05, opacity: 1,
      roughness: 0.35, metalness: 0, patternType: 'none',
      materialType: preset.type === 'shader' || preset.type === 'effect' ? 'animated_fx' : 'matcap',
      matcapUrl: preset.url || undefined,
      shaderEffect: preset.type === 'effect' ? preset.effect : undefined,
      customShader: preset.type === 'shader' ? { id: preset.id, name: preset.name, vertexShader: preset.vertexShader, fragmentShader: preset.fragmentShader } : undefined,
    } as BrushSettings, false);
    material.side = THREE.DoubleSide;
    material.stencilWrite = false;
    material.polygonOffset = false;
    material.depthWrite = true;
    material.needsUpdate = true;
    return material;
}
