import * as THREE from 'three';
import { BrushSettings, MaterialType, PatternType, LayerBlendMode } from '../types';
import {
  AnimatedShaderEffect,
  EFFECT_SPEEDS,
  STANDARD_VERTEX_SHADER,
  getEffectFragmentShader,
  globalShaderRegistry,
} from './animatedShaders';
import { getQualityProfile } from '../utils/deviceProfile';
import { getLitFinish, litPhysicalParams } from '../presets/litFinishes';
import { getPaperRocketsMaterial } from './paperrockets/paperrocketsMaterial';
import { getLabBrushMaterial } from './labBrushGeometry';
import {
  createWatercolorMaterial,
  createImpastoMaterial,
  createHolographicMaterial,
} from './materials/livingArt';

/**
 * Normalizes any hex or color string to valid lowercase 6-digit #rrggbb
 */
export function normalizeHexColor(hex: string | undefined | null, fallback: string = '#000000'): string {
  if (!hex || typeof hex !== 'string') return fallback;
  let clean = hex.trim().toLowerCase();
  if (!clean.startsWith('#')) {
    clean = '#' + clean;
  }
  // Expand 3-character shorthand #rgb to #rrggbb
  if (/^#[0-9a-f]{3}$/.test(clean)) {
    clean = '#' + clean[1] + clean[1] + clean[2] + clean[2] + clean[3] + clean[3];
  }
  if (/^#[0-9a-f]{6}$/.test(clean)) {
    return clean;
  }
  return fallback;
}

/**
 * Material Cache & Shader Pipeline Engine
 *
 * Implements strict key isolation and contracts for:
 * - Shadeless / Flat Paint: Unlit MeshBasicMaterial immune to scene lighting with negative polygon offset
 * - Shaded / Lit PBR: MeshStandardMaterial responding dynamically to lights, roughness & metalness
 * - Glow / Bloom: Emissive MeshBasicMaterial with HDR boost (2.5x) for bloom passes
 * - Cutout Mask: Spatial negative-space depth mask punching holes through overlapping 3D curves
 * - Animated FX Shaders: 27 animated GLSL shaders with Oklab perceptual color space blending
 * - Model Canvas Materials: Sculptor clay (0xcdd3dc) and textured mesh with positive depth bias (+2.0)
 */
export class MaterialCache {
  private static fallbackWhiteTexture: THREE.CanvasTexture | null = null;
  private cache: Map<string, THREE.Material> = new Map();
  // One texture per image, shared by every material that uses it. Loading it per material
  // made a restored drawing with many matcap strokes load the same image hundreds of times.
  private static urlTextures: Map<string, THREE.Texture> = new Map();
  // Short id per full image URL for the cache key. Data URLs all begin with the same
  // "data:image/png;base64,..." prefix, so a prefix made different looks share one material.
  private static urlKeys: Map<string, number> = new Map();

  private static textureForUrl(url: string): THREE.Texture | null {
    let tex = MaterialCache.urlTextures.get(url);
    if (!tex) {
      try {
        tex = new THREE.TextureLoader().load(url);
        // MatCap pictures are ordinary sRGB pictures; without this they draw washed out next to the menu picture.
        tex.colorSpace = THREE.SRGBColorSpace;
      } catch (_) {
        return null;
      }
      MaterialCache.urlTextures.set(url, tex);
    }
    return tex;
  }

  private static keyForUrl(url: string): string {
    let id = MaterialCache.urlKeys.get(url);
    if (id === undefined) {
      id = MaterialCache.urlKeys.size;
      MaterialCache.urlKeys.set(url, id);
    }
    return 'u' + id;
  }

  /**
   * Get or create a compliant stroke material with aggressive depth bias and stencil testing
   */
  public getStrokeMaterial(
    settings: BrushSettings,
    isOnModel: boolean = true,
    layerOpacity: number = 1.0,
    layerBlendMode: LayerBlendMode = 'normal'
  ): THREE.Material {
    // PaperRockets strokes use PaperRockets cel-shaded & cut-face shader.
    // A shader or matcap look picked in the colour panel wins over the plain
    // Paper Rockets material, otherwise the panel says "chrome" but the line draws flat.
    // Cutout (the Colour panel's Material > Cutout) keeps the old depth-punching cutout material, which really shows the background.
    const hasChosenLook = settings.materialType === 'animated_fx' || settings.materialType === 'matcap' || settings.materialType === 'glow' || settings.materialType === 'cutout' || (settings.materialType === 'shaded' && !!settings.litFinish);
    // Brush Studio brushes (owner 2026-11-22): colour per corner, their own grain and dots.
    if (settings.labBrush && !hasChosenLook) return getLabBrushMaterial(settings, layerOpacity);
    if (settings.rocketShape && !hasChosenLook) return getPaperRocketsMaterial(settings, layerOpacity);
    if (settings.brushPresetId === 'paperrockets_anime_toon') {
      return getPaperRocketsMaterial({
        ...settings,
        rocketShape: 'RECT',
        rocketMaterial: { type: 'SHADED', pattern: 0 },
      }, layerOpacity, true); // a flat ribbon must show from both sides
    }
    if (settings.patternType && settings.patternType !== 'none') {
      const patMap: Record<string, number> = {
        dot: 1,
        line: 2,
        cross: 3,
        terrazzo: 4,
        stipple: 5,
      };
      const patIdx = patMap[settings.patternType];
      if (patIdx) {
        return getPaperRocketsMaterial({
          ...settings,
          rocketShape: settings.rocketShape || 'RECT',
          rocketMaterial: {
            type: 'SHADED',
            pattern: patIdx,
            density: settings.patternIntensity ?? 1.0,
            rotation: settings.patternAngle ?? 45,
            contrast: settings.patternContrast ?? 1.0,
          },
        }, layerOpacity);
      }
    }
    const effectiveOpacity = Math.max(0.01, Math.min(1.0, (settings.opacity ?? 1.0) * layerOpacity));
    const modeKey = isOnModel ? 'm1' : 'm0';
    const stencilKey = settings.stencilMasking && isOnModel ? 's1' : 's0';
    const matType: MaterialType = settings.materialType || 'shaded';
    const patType: PatternType = settings.patternType || 'none';
    const patScale = settings.patternScale ?? 4.0;
    const patInt = settings.patternIntensity ?? 0.8;
    const patAng = settings.patternAngle ?? 45;
    const patContr = settings.patternContrast ?? 1.0;
    const effect: AnimatedShaderEffect = settings.shaderEffect || 'fire';

    const validColor = normalizeHexColor(settings.color, '#000000');
    const shaderKey = settings.customShader?.id || settings.customShader?.name || effect;
    // Flat lines (ribbon, marker, surface paint) get a round tube look for MatCap, so they show the
    // whole menu ball across their width. Real tubes already have round normals. Rocket shapes use
    // their own geometry whose uv does not run across the width.
    const matcapFlatTube = settings.materialType === 'matcap' && (settings.profile ?? 'ribbon') !== 'tube' && !settings.rocketShape;
    const matcapKey = (settings.matcapUrl ? MaterialCache.keyForUrl(settings.matcapUrl) : (settings.matcapTexture ? 'tex_' + settings.matcapTexture.uuid : 'no_matcap'))
      + (settings.materialType === 'matcap' ? '|t' + normalizeHexColor(settings.lookTint, '#ffffff') + (matcapFlatTube ? '|ft' : '') : '');

    // Flat Living Ink is paint on a sheet/surface. Its overlapping triangles
    // must follow draw order, not compete against their own rounded depth values.
    // Tubes and open-air strokes still need physical depth and self-occlusion.
    const isLivingInk = matType === 'animated_fx' && settings.customShader?.id?.startsWith('livingink_');
    const isFlatInkPaint = Boolean(isLivingInk && (settings.profile ?? 'ribbon') !== 'tube'
      && settings.drawingMode !== 'spatial_3d' && !settings.stickAndAirDraw);
    const isSurfacePaint = settings.profile === 'conformal' && settings.drawingMode !== 'spatial_3d' && !settings.stickAndAirDraw && matType !== 'cutout';
    const inkDepthKey = isSurfacePaint ? 'surface-paint' : isLivingInk ? (isFlatInkPaint ? 'paint' : 'volume') : 'default';

    const seq = settings.strokeSequenceIndex ?? 0;
    const seqTier = seq % 500;
    // Increased normal polygon offset eliminates z-fighting and bisection on planar grids or colliders when orbiting.
    // Slope-dependent bias varies across intersecting flat triangles and can
    // amplify precision seams. A constant model-clearance bias is enough for paint.
    const polyOffsetFactor = (isFlatInkPaint || isSurfacePaint || matType === 'watercolor_living') ? 0.0 : -1.0;
    const polyOffsetUnits = -4.0 - seqTier * 0.04;

    // Strict isolation key
    const key = `${matType}|${shaderKey}|${matcapKey}|${validColor}|o${effectiveOpacity.toFixed(3)}|r${(settings.roughness ?? 0.35).toFixed(2)}|m${(settings.metalness ?? 0.15).toFixed(2)}|e${(settings.emissiveIntensity ?? 0).toFixed(2)}|${modeKey}|${stencilKey}|sq${seqTier}|inkDepth_${inkDepthKey}|p_${patType}_${patScale}_${patInt}_${patAng}_${patContr}|b_${layerBlendMode}|l_${settings.litFinish || ""}`;

    if (this.cache.has(key)) {
      return this.cache.get(key)!;
    }

    const color = new THREE.Color(validColor);
    const isOpaque = effectiveOpacity >= 0.99 && layerBlendMode === 'normal';

    let material: THREE.Material;

    const strokeSide = THREE.DoubleSide;

    if (matType === 'cutout') {
      // 1. Cutout: Spatial negative-space material punching through overlapping 3D curves & depth
      const isSpatial = settings.drawingMode === 'spatial_3d';
      material = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        transparent: false,
        side: isSpatial ? THREE.DoubleSide : THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: -4.0,
        polygonOffsetUnits: -4.0,
      });
      // A cut has to hide every stroke lying on the surface inside it, but later
      // strokes get a growing depth pull (seqTier above) and tube strokes stand
      // taller than the cut band, so a cut only hid the first stroke drawn over
      // it. Slide the cut's vertices toward the eye along the view ray: its
      // outline on screen stays exactly the same, only its depth moves closer.
      const CUT_DEPTH_PULL = 0.15;
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          if (isOrthographic) {
            mvPosition.z += ${CUT_DEPTH_PULL.toFixed(3)};
          } else {
            float cutDist = length(mvPosition.xyz);
            mvPosition.xyz *= max(cutDist - ${CUT_DEPTH_PULL.toFixed(3)}, cutDist * 0.5) / cutDist;
          }
          gl_Position = projectionMatrix * mvPosition;`
        );
      };
      material.customProgramCacheKey = () => 'cutout-depth-pull';
    } else if (matType === 'glow') {
      // 2. Emissive (Glow): Self-illuminated HDR emission for bloom post-processing passes
      const glowIntensity = Math.max(1.5, (settings.emissiveIntensity || 1.0) * 2.5);
      const glowColor = color.clone().multiplyScalar(glowIntensity);
      material = new THREE.MeshBasicMaterial({
        color: glowColor,
        transparent: !isOpaque,
        opacity: effectiveOpacity,
        side: strokeSide,
        depthTest: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: polyOffsetFactor,
        polygonOffsetUnits: polyOffsetUnits,
        toneMapped: false,
      });
    } else if (matType === 'matcap') {
      // 3. MatCap Material: Dynamic sphere-mapped texture lighting
      let matcapTex = settings.matcapTexture;
      if (!matcapTex && settings.matcapUrl) {
        matcapTex = MaterialCache.textureForUrl(settings.matcapUrl) || undefined;
      }
      if (matcapTex && matcapTex !== MaterialCache.fallbackWhiteTexture && matcapTex.colorSpace !== THREE.SRGBColorSpace) {
        matcapTex.colorSpace = THREE.SRGBColorSpace;
        matcapTex.needsUpdate = true;
      }
      if (!matcapTex) {
        if (!MaterialCache.fallbackWhiteTexture) {
          const fbCanvas = document.createElement('canvas');
          fbCanvas.width = 128;
          fbCanvas.height = 128;
          const fbCtx = fbCanvas.getContext('2d');
          if (fbCtx) {
            const grad = fbCtx.createRadialGradient(48, 38, 4, 64, 64, 64);
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.5, '#c0c8d8');
            grad.addColorStop(1, '#606878');
            fbCtx.fillStyle = grad;
            fbCtx.beginPath();
            fbCtx.arc(64, 64, 64, 0, Math.PI * 2);
            fbCtx.fill();
            MaterialCache.fallbackWhiteTexture = new THREE.CanvasTexture(fbCanvas);
          }
        }
        matcapTex = MaterialCache.fallbackWhiteTexture;
      }
      material = new THREE.MeshMatcapMaterial({
        color: new THREE.Color(normalizeHexColor(settings.lookTint, '#ffffff')),
        matcap: matcapTex || null,
        transparent: !isOpaque,
        opacity: effectiveOpacity,
        side: strokeSide,
        depthTest: true,
        depthWrite: isOpaque,
        polygonOffset: true,
        polygonOffsetFactor: polyOffsetFactor,
        polygonOffsetUnits: polyOffsetUnits,
        // The picture already holds its final light and colour; tone mapping would dull it compared with the menu.
        toneMapped: false,
      });
      if (matcapFlatTube) MaterialCache.addFlatTubeShading(material as THREE.MeshMatcapMaterial);
    } else if (matType === 'animated_fx') {
      // 4. Animated FX Shader Material (Custom GLSL or standard 27 presets)
      if (settings.customShader && settings.customShader.fragmentShader) {
        let boundTex = settings.matcapTexture || null;
        if (!boundTex && settings.matcapUrl) {
          boundTex = MaterialCache.textureForUrl(settings.matcapUrl);
        }
        
        // Use a static 2x2 white canvas texture fallback if no texture is provided to safely satisfy sampler2D uniforms
        if (!boundTex) {
          if (!MaterialCache.fallbackWhiteTexture) {
            const canvas = document.createElement('canvas');
            canvas.width = 2;
            canvas.height = 2;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, 2, 2);
            }
            MaterialCache.fallbackWhiteTexture = new THREE.CanvasTexture(canvas);
          }
          boundTex = MaterialCache.fallbackWhiteTexture;
        }

        const customUniforms: Record<string, any> = {
          uColor: { value: new THREE.Vector3(color.r, color.g, color.b) },
          u_color: { value: new THREE.Vector3(color.r, color.g, color.b) },
          u_tint: { value: new THREE.Vector3(color.r, color.g, color.b) },
          uOpacity: { value: effectiveOpacity },
          u_opacity: { value: effectiveOpacity },
          uTime: { value: performance.now() * 0.001 },
          u_time: { value: performance.now() * 0.001 },
          time: { value: performance.now() * 0.001 },
          iTime: { value: performance.now() * 0.001 },
          uSpeed: { value: 1.0 },
          uScale: { value: 3.5 },
          u_steps: { value: 4.0 },
          u_rim_power: { value: 3.0 },
          u_roughness: { value: settings.roughness ?? 0.5 },
          u_light_dir: { value: new THREE.Vector3(1, 2, 1).normalize() },
          uLightDirection: { value: new THREE.Vector3(1, 2, 1).normalize() },
          uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
          uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
          u_resolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
          resolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
          iResolution: { value: new THREE.Vector3(window.innerWidth, window.innerHeight, 1.0) },
          u_mouse: { value: new THREE.Vector2(0, 0) },
          iMouse: { value: new THREE.Vector4(0, 0, 0, 0) },
          u_matcap: { value: boundTex },
          tBackground: { value: boundTex },
          u_texture: { value: boundTex },
          iChannel0: { value: boundTex },
          tDiffuse: { value: boundTex },
        };
        const shaderMat = new THREE.ShaderMaterial({
          uniforms: customUniforms,
          vertexShader: settings.customShader.vertexShader || STANDARD_VERTEX_SHADER,
          fragmentShader: settings.customShader.fragmentShader,
          transparent: !isOpaque || effectiveOpacity < 1.0,
          depthWrite: isOpaque && !isFlatInkPaint,
          depthTest: true,
          side: strokeSide,
          polygonOffset: true,
          polygonOffsetFactor: polyOffsetFactor,
          polygonOffsetUnits: polyOffsetUnits,
          toneMapped: false,
        });
        globalShaderRegistry.register(shaderMat);
        material = shaderMat;
      } else {
        const speed = EFFECT_SPEEDS[effect] || 1.0;
        const uniforms = {
          uColor: { value: new THREE.Vector3(color.r, color.g, color.b) },
          uOpacity: { value: effectiveOpacity },
          uTime: { value: performance.now() * 0.001 },
          uSpeed: { value: speed },
          uScale: { value: 3.5 },
          uLightDirection: { value: new THREE.Vector3(1, 2, 1).normalize() },
          uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        };

        const shaderMat = new THREE.ShaderMaterial({
          uniforms,
          vertexShader: STANDARD_VERTEX_SHADER,
          fragmentShader: getEffectFragmentShader(effect),
          defines: {
            [`EFFECT_${effect}`]: '',
          },
          transparent: !isOpaque || effectiveOpacity < 1.0,
          depthWrite: isOpaque,
          depthTest: true,
          side: strokeSide,
          polygonOffset: true,
          polygonOffsetFactor: polyOffsetFactor,
          polygonOffsetUnits: polyOffsetUnits,
          toneMapped: false,
        });

        globalShaderRegistry.register(shaderMat);
        material = shaderMat;
      }
    } else if (matType === 'watercolor_living') {
      const darkColor = color.clone().multiplyScalar(0.45);
      const mat = createWatercolorMaterial({
        baseColor: color,
        darkPigmentColor: darkColor,
        opacity: effectiveOpacity,
        side: strokeSide,
        paperScale: 0.35,
        granulationStrength: 0.7,
        uBleedRoughness: 0.65,
        uPigmentDensity: 1.15,
      });
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = polyOffsetFactor;
      mat.polygonOffsetUnits = polyOffsetUnits;
      mat.depthTest = true;
      mat.depthWrite = false;
      mat.transparent = true;
      globalShaderRegistry.register(mat);
      material = mat;
    } else if (matType === 'impasto_oil') {
      const cavity = color.clone().multiplyScalar(0.32);
      const wetnessVal = settings.roughness !== undefined ? Math.max(0.0, Math.min(1.0, 1.0 - settings.roughness)) : 0.85;
      const mat = createImpastoMaterial({
        baseColor: color,
        cavityColor: cavity,
        side: strokeSide,
        uBristleDensity: 85.0,
        uRidgeHeight: 1.0,
        uWetness: wetnessVal,
      });
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = polyOffsetFactor;
      mat.polygonOffsetUnits = polyOffsetUnits;
      mat.depthTest = true;
      mat.depthWrite = isOpaque;
      mat.transparent = !isOpaque;
      globalShaderRegistry.register(mat);
      material = mat;
    } else if (matType === 'holographic_foil') {
      const mat = createHolographicMaterial({
        baseMetalColor: color,
        side: strokeSide,
        uRainbowSpread: 1.0,
        uFoilBrightness: 1.25,
      });
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = polyOffsetFactor;
      mat.polygonOffsetUnits = polyOffsetUnits;
      mat.depthTest = true;
      mat.depthWrite = isOpaque;
      mat.transparent = !isOpaque;
      globalShaderRegistry.register(mat);
      material = mat;
    } else if (matType === 'shaded') {
      // 4. Lit / Shaded material responding to scene lighting.
      //
      // MeshStandardMaterial runs a full Cook-Torrance BRDF per fragment. On an
      // entry-tier mobile GPU that is a meaningful share of the frame for strokes
      // that cover large parts of the screen, so the low-power profile substitutes
      // MeshLambertMaterial: same lit look from the same lights, Gouraud-cheap.
      const profile = getQualityProfile();
      if (profile.materialTier === 'simple' && !(settings.litFinish && getLitFinish(settings.litFinish))) {
        material = new THREE.MeshLambertMaterial({
          color: color,
          transparent: !isOpaque,
          opacity: effectiveOpacity,
          side: strokeSide,
          depthTest: true,
          depthWrite: isOpaque,
          polygonOffset: true,
          polygonOffsetFactor: polyOffsetFactor,
          polygonOffsetUnits: polyOffsetUnits,
        });
      } else if (settings.litFinish && getLitFinish(settings.litFinish)) {
        // A Lit finish from the Material tab: a physical material (clearcoat, sheen, iridescence) that reacts to the scene lights.
        const params = litPhysicalParams(getLitFinish(settings.litFinish), color, THREE);
        material = new THREE.MeshPhysicalMaterial({
          ...params,
          transparent: !isOpaque,
          opacity: effectiveOpacity,
          side: strokeSide,
          depthTest: true,
          depthWrite: isOpaque,
          polygonOffset: true,
          polygonOffsetFactor: polyOffsetFactor,
          polygonOffsetUnits: polyOffsetUnits,
        });
      } else {
        const metal = Math.max(0.0, Math.min(1.0, settings.metalness ?? 0.15));
        material = new THREE.MeshStandardMaterial({
          color: color,
          roughness: Math.max(0.05, Math.min(1.0, settings.roughness ?? 0.35)),
          metalness: metal,
          transparent: !isOpaque,
          opacity: effectiveOpacity,
          side: strokeSide,
          depthTest: true,
          depthWrite: isOpaque,
          polygonOffset: true,
          polygonOffsetFactor: polyOffsetFactor,
          polygonOffsetUnits: polyOffsetUnits,
          envMapIntensity: metal > 0.5 ? (metal - 0.5) * 0.4 : 0.0,
        });
      }
    } else {
      // 5. Flat (Shadeless / Unlit): Pure solid color unaffected by scene lighting for clean graphic illustration
      // toneMapped: false guarantees 1:1 verbatim sRGB match with UI color pill swatches
      material = new THREE.MeshBasicMaterial({
        color: color,
        transparent: !isOpaque,
        opacity: effectiveOpacity,
        side: strokeSide,
        depthTest: true,
        depthWrite: isOpaque,
        polygonOffset: true,
        polygonOffsetFactor: polyOffsetFactor,
        polygonOffsetUnits: polyOffsetUnits,
        toneMapped: false,
      });
    }

    if (isSurfacePaint) {
      material.depthWrite = false;
      material.transparent = true;
    }

    // Apply WebGL Blending Modes based on layer setting
    if (matType !== 'cutout') {
      if (layerBlendMode === 'multiply') {
        material.blending = THREE.CustomBlending;
        material.blendSrc = THREE.DstColorFactor;
        material.blendDst = THREE.ZeroFactor;
        material.blendEquation = THREE.AddEquation;
        material.transparent = true;
      } else if (layerBlendMode === 'screen') {
        material.blending = THREE.CustomBlending;
        material.blendSrc = THREE.OneFactor;
        material.blendDst = THREE.OneMinusSrcColorFactor;
        material.blendEquation = THREE.AddEquation;
        material.transparent = true;
      } else if (layerBlendMode === 'overlay') {
        material.blending = THREE.CustomBlending;
        material.blendSrc = THREE.DstColorFactor;
        material.blendDst = THREE.SrcColorFactor;
        material.blendEquation = THREE.AddEquation;
        material.transparent = true;
      } else if (layerBlendMode === 'add') {
        material.blending = THREE.AdditiveBlending;
        material.transparent = true;
      } else if (layerBlendMode === 'subtract') {
        material.blending = THREE.SubtractiveBlending;
        material.transparent = true;
      } else {
        material.blending = THREE.NormalBlending;
      }
    }

    if (isOnModel && settings.stencilMasking) {
      material.stencilWrite = false;
      material.stencilRef = 1;
      material.stencilFunc = THREE.EqualStencilFunc; // Only render fragments where model exists
    } else {
      material.stencilFunc = THREE.AlwaysStencilFunc;
    }

    // Apply procedural decal texture map if patternType is set
    if (patType !== 'none') {
      const patternTex = MaterialCache.getPatternTexture(patType, color, patScale, patInt, patAng, patContr);
      if (patternTex && 'map' in material) {
        (material as any).map = patternTex;
        if ('color' in material) {
          (material as any).color.setHex(0xffffff);
        }
        material.needsUpdate = true;
      }
    }

    this.cache.set(key, material);
    return material;
  }

  /**
   * Makes a flat MatCap line shade like a round tube seen from the side, from any view angle.
   * uv.x runs 0..1 across the line's width. The direction of increasing uv.x on screen is found
   * from screen derivatives (as three's perturbNormal2Arb does), then the normal bends from
   * "facing the eye" in the middle to "sideways" at the edges, like a cylinder's normal.
   * A clone of this material is a plain MatCap again (onBeforeCompile is not copied).
   */
  private static addFlatTubeShading(material: THREE.MeshMatcapMaterial): void {
    material.defines = { ...(material.defines || {}), USE_UV: '' };
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 zdQ0 = dFdx( -vViewPosition );
          vec3 zdQ1 = dFdy( -vViewPosition );
          vec3 zdFace = cross( zdQ0, zdQ1 );
          vec3 zdAcross = cross( zdQ1, zdFace ) * dFdx( vUv.x ) + cross( zdFace, zdQ0 ) * dFdy( vUv.x );
          vec3 zdEye = normalize( vViewPosition );
          zdAcross -= dot( zdAcross, zdEye ) * zdEye;
          float zdLen = length( zdAcross );
          if ( zdLen > 1e-12 ) {
            float zdS = clamp( vUv.x * 2.0 - 1.0, -0.995, 0.995 );
            normal = normalize( zdEye * sqrt( 1.0 - zdS * zdS ) + ( zdAcross / zdLen ) * zdS );
          }
        }`
      );
    };
    material.customProgramCacheKey = () => 'matcap-flat-tube';
  }

  private static patternTextureCache: Map<string, THREE.CanvasTexture> = new Map();

  /**
   * Procedurally generates dynamic pattern textures for stipple, terrazzo, dot matrix, line, & cross decals
   */
  public static getPatternTexture(
    patType: PatternType,
    baseColor: THREE.Color,
    scale: number = 4.0,
    intensity: number = 0.8,
    angle: number = 45,
    contrast: number = 1.0
  ): THREE.Texture | null {
    if (patType === 'none') return null;

    const cacheKey = `${patType}_${baseColor.getHexString()}_${scale}_${intensity}_${angle}_${contrast}`;
    if (MaterialCache.patternTextureCache.has(cacheKey)) {
      return MaterialCache.patternTextureCache.get(cacheKey)!;
    }

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const hex = '#' + baseColor.getHexString();
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, size, size);

    if (patType === 'stipple') {
      // High-density procedural stipple / spray noise dots
      const numDots = Math.round(2200 * intensity);
      for (let i = 0; i < numDots; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const r = 0.8 + Math.random() * 2.4;
        const alpha = Math.min(1.0, (0.35 + Math.random() * 0.65) * intensity * contrast);
        const isDark = Math.random() > 0.45;
        ctx.fillStyle = isDark ? `rgba(0, 0, 0, ${alpha})` : `rgba(255, 255, 255, ${alpha * 0.9})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (patType === 'terrazzo') {
      // Multi-tone mosaic stone flecks
      const chips = [
        '#ffffff',
        '#f87171', // coral/terracotta
        '#38bdf8', // sky cyan
        '#fbbf24', // warm amber
        '#1e293b', // deep charcoal
        '#34d399', // soft jade
      ];
      const count = Math.round(160 * intensity);
      for (let i = 0; i < count; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const s = 3 + Math.random() * 8.5;
        const chipColor = chips[Math.floor(Math.random() * chips.length)];
        ctx.fillStyle = chipColor;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.random() * Math.PI);
        ctx.beginPath();
        ctx.moveTo(-s * 0.5, -s * 0.4);
        ctx.lineTo(s * 0.6, -s * 0.3);
        ctx.lineTo(s * 0.4, s * 0.5);
        ctx.lineTo(-s * 0.5, s * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (patType === 'dot') {
      // Architectural dot matrix grid
      const spacing = Math.max(12, Math.round(32 / (scale / 4.0)));
      const dotRadius = Math.max(2, Math.round(spacing * 0.22 * intensity));
      // Screentone: pale tint of the picked colour as paper, dots in the picked colour itself
      const paper = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.82);
      ctx.fillStyle = '#' + paper.getHexString();
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = hex;
      for (let x = spacing / 2; x < size; x += spacing) {
        for (let y = spacing / 2; y < size; y += spacing) {
          ctx.beginPath();
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (patType === 'line') {
      // Directional hatching lines
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.rotate((angle * Math.PI) / 180);
      ctx.translate(-size, -size);
      const spacing = Math.max(8, Math.round(24 / (scale / 4.0)));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.lineWidth = Math.max(1.5, Math.round(3 * intensity));
      for (let y = 0; y < size * 2; y += spacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size * 2, y);
        ctx.stroke();
      }
      ctx.restore();
    } else if (patType === 'cross') {
      // Cross-hatch grid
      const spacing = Math.max(10, Math.round(24 / (scale / 4.0)));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.lineWidth = Math.max(1, Math.round(2 * intensity));
      for (let x = 0; x < size; x += spacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
      for (let y = 0; y < size; y += spacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    const repeatFactor = Math.max(1, Math.round(scale * 1.5));
    tex.repeat.set(repeatFactor, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    MaterialCache.patternTextureCache.set(cacheKey, tex);
    return tex;
  }

  /**
   * Generates Sculptor Clay / Flat White canvas material with positive depth bias
   */
  public static createSculptorClayMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xcdd3dc,
      roughness: 0.55,
      metalness: 0.08,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2.0,
      polygonOffsetUnits: 2.0,
    });
    MaterialCache.configureModelMaterial(mat);
    return mat;
  }

  /**
   * Configures textured model material with positive depth bias
   */
  public static createModelDisplayMaterial(
    originalTexture?: THREE.Texture | null,
    hasVertexColors: boolean = false
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      map: originalTexture || null,
      vertexColors: hasVertexColors,
      roughness: 0.7,
      metalness: 0.1,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2.0,
      polygonOffsetUnits: 2.0,
    });
    MaterialCache.configureModelMaterial(mat);
    return mat;
  }

  /**
   * Configure model material for stencil writing and depth bias
   */
  public static configureModelMaterial(material: THREE.Material): void {
    material.stencilWrite = true;
    material.stencilRef = 1;
    material.stencilZPass = THREE.ReplaceStencilOp;
    material.stencilWriteMask = 0xff;
    material.polygonOffset = true;
    material.polygonOffsetFactor = 2.0;
    material.polygonOffsetUnits = 2.0;
    material.needsUpdate = true;
  }

  /**
   * Clear cached materials
   */
  public clear(): void {
    this.cache.forEach((mat) => {
      if (mat instanceof THREE.ShaderMaterial) {
        globalShaderRegistry.unregister(mat);
      }
      mat.dispose();
    });
    this.cache.clear();
  }
}


