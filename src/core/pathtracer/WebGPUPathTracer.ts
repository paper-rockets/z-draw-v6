/**
 * WebGPUPathTracer.ts
 * Real-time WebGPU Path Tracer for 3D Vector Strokes & Swept Geometric Tubes in Draw V4.
 *
 * Features:
 * - Analytical Ray-Cylinder & Ray-Capsule intersection in WGSL
 * - Surface Area Heuristic (SAH) BVH acceleration structure packed into GPU storage buffers
 * - Physically based BSDFs:
 *     0: Emissive (Neon Ink / Glow)
 *     1: Diffuse (Lambertian Matte Paper/Ink with Cosine-Weighted Hemisphere Sampling + MIS NEE)
 *     2: Dielectric (Refractive Glass/Resin, IOR 1.45, Snell's Law, Exact Fresnel & TIR)
 * - 3-Pass Pipeline:
 *     Pass 1: Compute Path Tracing (@workgroup_size(8, 8, 1))
 *     Pass 2: Progressive Temporal Accumulation (@workgroup_size(8, 8, 1))
 *     Pass 3: ACES Filmic Tone Mapping & Gamma Correction (pow(color, 1.0 / 2.2))
 */

import * as THREE from 'three';
import { packSheetRects, type SheetRectInput } from './sheetRects';
import { CAUSTIC_MAX_SHEETS, CAUSTIC_RES, CAUSTIC_UNIFORM_FIELDS_WGSL, CAUSTIC_WGSL } from './causticsWgsl';
import {
  DEFAULT_SKY,
  PATH_TRACER_UNIFORM_BYTES,
  SKY_UNIFORM_FIELDS_WGSL,
  SKY_UNIFORM_WORD,
  SKY_WGSL,
  writeSkyUniforms,
  type SkySettings,
} from './proceduralSky';

export enum PathTracerMaterialType {
  EMISSIVE = 0,
  DIFFUSE = 1,
  DIELECTRIC = 2,
}

export const MaterialType = {
  EMISSIVE: 0,
  DIFFUSE: 1,
  DIELECTRIC: 2,
} as const;

export type MaterialTypeValue = (typeof MaterialType)[keyof typeof MaterialType];

// ============================================================================
// Complete WGSL Shader Source (Pass 1: Path Trace, Pass 2: Accumulate)
// ============================================================================
export const PATH_TRACER_WGSL = /* wgsl */ `
const PI: f32 = 3.141592653589793;
const TWO_PI: f32 = 6.283185307179586;
const INV_PI: f32 = 0.3183098861837907;
const EPSILON: f32 = 1e-4;
const INF: f32 = 1e30;

const MAT_EMISSIVE: u32 = 0u;
const MAT_DIFFUSE: u32 = 1u;
const MAT_DIELECTRIC: u32 = 2u;

struct PathTracerUniforms {
    camPos: vec3f,
    frameIndex: u32,
    camForward: vec3f,
    maxBounces: u32,
    camRight: vec3f,
    capsuleCount: u32,
    camUp: vec3f,
    emissiveCount: u32,
    resolution: vec2f,
    jitter: vec2f,
    tanHalfFov: f32,
    aspect: f32,
    exposure: f32,
    envIntensity: f32,
    aperture: f32,
    focusDist: f32,
    sheetCount: u32,
    _pad1: f32,
${SKY_UNIFORM_FIELDS_WGSL}${CAUSTIC_UNIFORM_FIELDS_WGSL}};

// Drawing sheet = flat two-sided matte rectangle (64 bytes, see sheetRects.ts)
struct SheetRect {
    center: vec3f,
    _p0: f32,
    halfU: vec3f,
    _p1: f32,
    halfV: vec3f,
    _p2: f32,
    color: vec3f,
    _p3: f32,
};

// Sheet hits carry this bit in HitInfo.primitiveIdx (capsule indices never reach it)
const SHEET_FLAG: u32 = 0x80000000u;

// WGSL Layout:
// min: offset 0 (size 12, align 16) + 4B pad
// max: offset 16 (size 12, align 16)
// left: offset 28 (size 4, align 4)
// right: offset 32 (size 4, align 4) + 12B tail pad -> Total = 48 bytes
struct BVHNode {
    min: vec3f,
    max: vec3f,
    left: u32,
    right: u32,
};

// Total = 64 bytes (16 x 4B words)
struct CapsuleSegment {
    a: vec3f,
    radius: f32,
    b: vec3f,
    materialType: u32,
    color: vec3f,
    intensity: f32,
    ior: f32,
    strokeId: u32,
    _pad0: u32,
    _pad1: u32,
};

struct Ray {
    origin: vec3f,
    dir: vec3f,
};

struct HitInfo {
    hit: bool,
    t: f32,
    pos: vec3f,
    normal: vec3f,       // Outward geometric normal
    frontFace: bool,     // True if ray hit from outside the capsule
    primitiveIdx: u32,
};

// Group 0: Shared across compute & tone-mapping passes via per-pass bind groups
@group(0) @binding(0) var<uniform> uniforms: PathTracerUniforms;
@group(0) @binding(1) var<storage, read> bvhNodes: array<BVHNode>;
@group(0) @binding(2) var<storage, read> capsules: array<CapsuleSegment>;
@group(0) @binding(3) var<storage, read> emissiveIndices: array<u32>;
@group(0) @binding(4) var<storage, read_write> currentRadianceBuffer: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> accumulationBuffer: array<vec4f>;
@group(0) @binding(6) var<storage, read> sheets: array<SheetRect>;

// ============================================================================
// PCG Random Number Generator & Sampling Utilities
// ============================================================================
fn pcg_hash(input: u32) -> u32 {
    let state = input * 747796405u + 2891336453u;
    let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

fn rand_f32(state: ptr<function, u32>) -> f32 {
    *state = pcg_hash(*state);
    return f32(*state) * (1.0 / 4294967296.0);
}

fn rand_vec2f(state: ptr<function, u32>) -> vec2f {
    return vec2f(rand_f32(state), rand_f32(state));
}

fn sample_unit_disk(state: ptr<function, u32>) -> vec2f {
    let r = sqrt(rand_f32(state));
    let phi = TWO_PI * rand_f32(state);
    return vec2f(r * cos(phi), r * sin(phi));
}

// Builds an orthonormal basis (T, B, N) using Duff et al. (2017) branchless method
fn build_orthonormal_basis(n: vec3f, t: ptr<function, vec3f>, b: ptr<function, vec3f>) {
    let s = select(-1.0, 1.0, n.z >= 0.0);
    let a = -1.0 / (s + n.z);
    let d = n.x * n.y * a;
    *t = vec3f(1.0 + s * n.x * n.x * a, s * d, -s * n.x);
    *b = vec3f(d, s + n.y * n.y * a, -n.y);
}

// Cosine-weighted hemisphere sampling around shading normal N (Malley's Method)
fn sample_cosine_hemisphere(n: vec3f, state: ptr<function, u32>) -> vec3f {
    let u = rand_vec2f(state);
    let r = sqrt(u.x);
    let theta = TWO_PI * u.y;
    let x = r * cos(theta);
    let y = r * sin(theta);
    let z = sqrt(max(0.0, 1.0 - u.x));

    var tangent: vec3f;
    var bitangent: vec3f;
    build_orthonormal_basis(n, &tangent, &bitangent);
    return normalize(tangent * x + bitangent * y + n * z);
}

// ============================================================================
// Ray-Cylinder & Ray-Capsule Analytical Intersection
// Formula: || (P0 + t * D - A) - ((P0 + t * D - A) . V) * V ||^2 = r^2
// ============================================================================
fn intersect_capsule(
    ray: Ray,
    A: vec3f,
    B: vec3f,
    r: f32,
    tMin: f32,
    tMax: f32,
    outNormal: ptr<function, vec3f>
) -> f32 {
    let AB = B - A;
    let L = length(AB);
    let r2 = r * r;

    // Degenerate zero-length segment falls back to sphere intersection at A
    if (L < 1e-6) {
        let oc = ray.origin - A;
        let half_b = dot(oc, ray.dir);
        let c = dot(oc, oc) - r2;
        let disc = half_b * half_b - c;
        if (disc < 0.0) {
            return -1.0;
        }
        let s = sqrt(disc);
        var t = -half_b - s;
        if (t < tMin || t > tMax) {
            t = -half_b + s;
            if (t < tMin || t > tMax) {
                return -1.0;
            }
        }
        let hitPos = ray.origin + ray.dir * t;
        *outNormal = (hitPos - A) / r;
        return t;
    }

    let V = AB / L;
    let dP = ray.origin - A;

    // Project (P0 - A) and D onto the plane orthogonal to cylinder axis V:
    // dP_perp = (P0 - A) - ((P0 - A) . V) * V
    // D_perp  = D - (D . V) * V
    // Solving || dP_perp + t * D_perp ||^2 = r^2
    let d_dot_v = dot(ray.dir, V);
    let dp_dot_v = dot(dP, V);

    let D_perp = ray.dir - d_dot_v * V;
    let dP_perp = dP - dp_dot_v * V;

    let a = dot(D_perp, D_perp);
    let half_b = dot(dP_perp, D_perp);
    let c = dot(dP_perp, dP_perp) - r2;

    var bestT = tMax;
    var found = false;

    // 1. Cylindrical body intersection (clamped to axial range [0, L])
    if (a > 1e-8) {
        let disc = half_b * half_b - a * c;
        if (disc >= 0.0) {
            let sqrtDisc = sqrt(disc);
            let invA = 1.0 / a;

            let t0 = (-half_b - sqrtDisc) * invA;
            if (t0 >= tMin && t0 < bestT) {
                let y0 = dp_dot_v + t0 * d_dot_v;
                if (y0 >= 0.0 && y0 <= L) {
                    bestT = t0;
                    found = true;
                }
            }

            let t1 = (-half_b + sqrtDisc) * invA;
            if (t1 >= tMin && t1 < bestT) {
                let y1 = dp_dot_v + t1 * d_dot_v;
                if (y1 >= 0.0 && y1 <= L) {
                    bestT = t1;
                    found = true;
                }
            }
        }
    }

    // 2. Hemispherical cap at A (valid on outer hemisphere y <= 0)
    {
        let oc = dP;
        let hb = dot(oc, ray.dir);
        let sc = dot(oc, oc) - r2;
        let disc = hb * hb - sc;
        if (disc >= 0.0) {
            let sqrtDisc = sqrt(disc);
            let t0 = -hb - sqrtDisc;
            if (t0 >= tMin && t0 < bestT) {
                let y0 = dp_dot_v + t0 * d_dot_v;
                if (y0 <= 0.0) {
                    bestT = t0;
                    found = true;
                }
            }
            let t1 = -hb + sqrtDisc;
            if (t1 >= tMin && t1 < bestT) {
                let y1 = dp_dot_v + t1 * d_dot_v;
                if (y1 <= 0.0) {
                    bestT = t1;
                    found = true;
                }
            }
        }
    }

    // 3. Hemispherical cap at B (valid on outer hemisphere y >= L)
    {
        let oc = ray.origin - B;
        let hb = dot(oc, ray.dir);
        let sc = dot(oc, oc) - r2;
        let disc = hb * hb - sc;
        if (disc >= 0.0) {
            let sqrtDisc = sqrt(disc);
            let t0 = -hb - sqrtDisc;
            if (t0 >= tMin && t0 < bestT) {
                let y0 = dp_dot_v + t0 * d_dot_v;
                if (y0 >= L) {
                    bestT = t0;
                    found = true;
                }
            }
            let t1 = -hb + sqrtDisc;
            if (t1 >= tMin && t1 < bestT) {
                let y1 = dp_dot_v + t1 * d_dot_v;
                if (y1 >= L) {
                    bestT = t1;
                    found = true;
                }
            }
        }
    }

    if (!found) {
        return -1.0;
    }

    // Analytical outward normal for the entire capsule (body + both hemispherical caps)
    let hitPos = ray.origin + ray.dir * bestT;
    let axialProj = clamp(dot(hitPos - A, V), 0.0, L);
    let closestOnAxis = A + V * axialProj;
    *outNormal = normalize(hitPos - closestOnAxis);
    return bestT;
}

// ============================================================================
// BVH Ray-AABB Slab Test & Iterative Traversal
// ============================================================================
fn intersect_aabb(origin: vec3f, invDir: vec3f, boxMin: vec3f, boxMax: vec3f, tMax: f32) -> f32 {
    let t0 = (boxMin - origin) * invDir;
    let t1 = (boxMax - origin) * invDir;
    let tsmaller = min(t0, t1);
    let tbigger = max(t0, t1);
    let tNear = max(max(tsmaller.x, tsmaller.y), max(tsmaller.z, 0.0));
    let tFar = min(min(tbigger.x, tbigger.y), min(tbigger.z, tMax));
    return select(-1.0, tNear, tNear <= tFar);
}

// Nearest hit over lines (BVH) and drawing sheets (plain loop: only a few sheets)
fn trace_bvh(ray: Ray) -> HitInfo {
    var result = trace_capsules(ray);

    for (var i = 0u; i < uniforms.sheetCount; i += 1u) {
        let s = sheets[i];
        let n = cross(s.halfU, s.halfV);
        let denom = dot(ray.dir, n);
        if (abs(denom) < 1e-12) {
            continue;
        }
        let t = dot(s.center - ray.origin, n) / denom;
        if (t <= EPSILON || t >= result.t) {
            continue;
        }
        let d = ray.origin + ray.dir * t - s.center;
        let a = dot(d, s.halfU) / dot(s.halfU, s.halfU);
        let b = dot(d, s.halfV) / dot(s.halfV, s.halfV);
        if (abs(a) > 1.0 || abs(b) > 1.0) {
            continue;
        }
        let nn = normalize(n);
        result.hit = true;
        result.t = t;
        result.pos = ray.origin + ray.dir * t;
        result.normal = nn;
        result.frontFace = dot(ray.dir, nn) < 0.0;
        result.primitiveIdx = SHEET_FLAG | i;
    }

    return result;
}

fn trace_capsules(ray: Ray) -> HitInfo {
    var result: HitInfo;
    result.hit = false;
    result.t = INF;

    if (uniforms.capsuleCount == 0u) {
        return result;
    }

    let invDir = 1.0 / select(ray.dir, vec3f(1e-8), abs(ray.dir) < vec3f(1e-8));

    var stack: array<u32, 32>;
    var stackPtr: i32 = 0;
    stack[0] = 0u;

    while (stackPtr >= 0) {
        let nodeIdx = stack[stackPtr];
        stackPtr -= 1;

        let node = bvhNodes[nodeIdx];
        let boxHit = intersect_aabb(ray.origin, invDir, node.min, node.max, result.t);
        if (boxHit < 0.0) {
            continue;
        }

        let isLeaf = (node.left & 0x80000000u) != 0u;
        if (isLeaf) {
            let startIdx = node.left & 0x7fffffffu;
            let count = node.right;
            for (var i = 0u; i < count; i += 1u) {
                let primIdx = startIdx + i;
                let cap = capsules[primIdx];
                var outwardN: vec3f;
                let t = intersect_capsule(ray, cap.a, cap.b, cap.radius, EPSILON, result.t, &outwardN);
                if (t > 0.0) {
                    result.hit = true;
                    result.t = t;
                    result.pos = ray.origin + ray.dir * t;
                    result.normal = outwardN;
                    result.frontFace = dot(ray.dir, outwardN) < 0.0;
                    result.primitiveIdx = primIdx;
                }
            }
        } else {
            // Front-to-back child ordering for faster ray pruning
            let leftIdx = node.left;
            let rightIdx = node.right;
            let leftNode = bvhNodes[leftIdx];
            let rightNode = bvhNodes[rightIdx];

            let tLeft = intersect_aabb(ray.origin, invDir, leftNode.min, leftNode.max, result.t);
            let tRight = intersect_aabb(ray.origin, invDir, rightNode.min, rightNode.max, result.t);

            if (tLeft >= 0.0 && tRight >= 0.0) {
                if (tLeft < tRight) {
                    if (stackPtr < 30) {
                        stackPtr += 1; stack[stackPtr] = rightIdx;
                        stackPtr += 1; stack[stackPtr] = leftIdx;
                    }
                } else {
                    if (stackPtr < 30) {
                        stackPtr += 1; stack[stackPtr] = leftIdx;
                        stackPtr += 1; stack[stackPtr] = rightIdx;
                    }
                }
            } else if (tLeft >= 0.0) {
                if (stackPtr < 31) {
                    stackPtr += 1; stack[stackPtr] = leftIdx;
                }
            } else if (tRight >= 0.0) {
                if (stackPtr < 31) {
                    stackPtr += 1; stack[stackPtr] = rightIdx;
                }
            }
        }
    }

    return result;
}

// ============================================================================
// Dielectric BSDF Helpers: Exact Unpolarized Fresnel & Snell's Law
// ============================================================================
fn fresnel_dielectric(cosThetaI: f32, eta: f32) -> f32 {
    let sin2ThetaI = max(0.0, 1.0 - cosThetaI * cosThetaI);
    let sin2ThetaT = eta * eta * sin2ThetaI;

    // Total Internal Reflection (TIR)
    if (sin2ThetaT >= 1.0) {
        return 1.0;
    }

    let cosThetaT = sqrt(max(0.0, 1.0 - sin2ThetaT));
    let rParl = (cosThetaI - eta * cosThetaT) / (cosThetaI + eta * cosThetaT);
    let rPerp = (eta * cosThetaI - cosThetaT) / (eta * cosThetaI + cosThetaT);
    return 0.5 * (rParl * rParl + rPerp * rPerp);
}

// ============================================================================
// Environment: Wanderlust II sky + sun, or the old studio gradient (proceduralSky.ts)
// ============================================================================
${SKY_WGSL}

${CAUSTIC_WGSL}

// ============================================================================
// Direct Emissive Stroke Sampling (Next Event Estimation + MIS for Radiosity)
// ============================================================================
fn sample_direct_emissive(
    hitPos: vec3f,
    shadingNormal: vec3f,
    state: ptr<function, u32>
) -> vec3f {
    let numEmissive = uniforms.emissiveCount;
    if (numEmissive == 0u) {
        return vec3f(0.0);
    }

    // Uniformly pick one emissive capsule segment
    let pickIdx = min(u32(rand_f32(state) * f32(numEmissive)), numEmissive - 1u);
    let primIdx = emissiveIndices[pickIdx];
    let lightCap = capsules[primIdx];

    // Sample a random point on the capsule axis and offset to its surface
    let uAxial = rand_f32(state);
    let axisPoint = mix(lightCap.a, lightCap.b, uAxial);

    // Random unit vector on sphere for surface point
    let z = 1.0 - 2.0 * rand_f32(state);
    let r = sqrt(max(0.0, 1.0 - z * z));
    let phi = TWO_PI * rand_f32(state);
    var sphereDir = vec3f(r * cos(phi), r * sin(phi), z);

    // Orient towards the shading point hemisphere on the capsule
    let toReceiver = normalize(hitPos - axisPoint);
    if (dot(sphereDir, toReceiver) < 0.0) {
        sphereDir = -sphereDir;
    }

    let lightPoint = axisPoint + sphereDir * lightCap.radius;
    let toLight = lightPoint - hitPos;
    let distSq = dot(toLight, toLight);
    let dist = sqrt(distSq);
    let wi = toLight / dist;

    let cosSurface = dot(shadingNormal, wi);
    let cosLight = max(0.0, dot(sphereDir, -wi));
    if (cosSurface <= 0.0 || cosLight <= 0.0) {
        return vec3f(0.0);
    }

    // Shadow / visibility ray
    var shadowRay: Ray;
    shadowRay.origin = hitPos + shadingNormal * (EPSILON * 2.0);
    shadowRay.dir = wi;

    let shadowHit = trace_bvh(shadowRay);
    if (!shadowHit.hit || shadowHit.primitiveIdx != primIdx) {
        return vec3f(0.0);
    }

    // Approximate visible surface area of the capsule (cylinder wall + 2 hemispheres)
    let segLen = length(lightCap.b - lightCap.a);
    let visibleArea = PI * lightCap.radius * segLen + TWO_PI * lightCap.radius * lightCap.radius;
    let pdfArea = 1.0 / ( max(visibleArea, 1e-4) * f32(numEmissive) );
    let pdfSolidAngle = (pdfArea * distSq) / max(cosLight, 1e-4);

    // Power heuristic MIS weight against cosine-weighted hemisphere BSDF PDF
    let pdfBsdf = cosSurface * INV_PI;
    let misWeight = (pdfSolidAngle) / (pdfSolidAngle * pdfSolidAngle + pdfBsdf * pdfBsdf);

    let emission = lightCap.color * lightCap.intensity;
    // Lambertian BRDF (1 / PI) * cosSurface * (1 / pdfSolidAngle) * misWeight
    let geomWeight = clamp((cosSurface * INV_PI) / max(pdfSolidAngle, 1e-4), 0.0, 2.0);
    return emission * geomWeight * clamp(misWeight * pdfSolidAngle, 0.0, 1.0);
}

// ============================================================================
// Pass 1: Compute Shader - Monte Carlo Path Tracer (@workgroup_size(8, 8, 1))
// ============================================================================
@compute @workgroup_size(8, 8, 1)
fn cs_pathtrace(@builtin(global_invocation_id) gid: vec3u) {
    let width = u32(uniforms.resolution.x);
    let height = u32(uniforms.resolution.y);
    if (gid.x >= width || gid.y >= height) {
        return;
    }

    let pixelIdx = gid.y * width + gid.x;
    var rngState = pcg_hash(pixelIdx ^ pcg_hash(uniforms.frameIndex * 1664525u + 1013904223u));

    // Sub-pixel jitter for anti-aliasing & progressive temporal convergence
    let subPixelJitter = uniforms.jitter;
    let px = (f32(gid.x) + 0.5 + subPixelJitter.x) / uniforms.resolution.x;
    let py = (f32(gid.y) + 0.5 + subPixelJitter.y) / uniforms.resolution.y;

    let ndcX = (2.0 * px - 1.0) * uniforms.aspect * uniforms.tanHalfFov;
    let ndcY = (1.0 - 2.0 * py) * uniforms.tanHalfFov;

    var rayDir = normalize(
        uniforms.camForward +
        uniforms.camRight * ndcX +
        uniforms.camUp * ndcY
    );
    var rayOrigin = uniforms.camPos;

    // Optional thin-lens depth of field when aperture > 0
    if (uniforms.aperture > 0.0) {
        let focalPoint = rayOrigin + rayDir * uniforms.focusDist;
        let lensSample = sample_unit_disk(&rngState) * (uniforms.aperture * 0.5);
        rayOrigin = rayOrigin + uniforms.camRight * lensSample.x + uniforms.camUp * lensSample.y;
        rayDir = normalize(focalPoint - rayOrigin);
    }

    var ray: Ray;
    ray.origin = rayOrigin;
    ray.dir = rayDir;

    var radiance = vec3f(0.0);
    var throughput = vec3f(1.0);
    var diffuseBounces = 0u;
    var specularBounce = true;

    // Allow additional segments for dielectric internal entry+exit so glass tubes
    // can refract both walls and still trace diffuse color bleed behind them.
    let maxRaySegments = uniforms.maxBounces + 4u;

    for (var bounce = 0u; bounce < maxRaySegments; bounce += 1u) {
        let hit = trace_bvh(ray);

        if (!hit.hit) {
            radiance += throughput * sample_environment(ray.dir, diffuseBounces == 0u, !specularBounce);
            break;
        }

        // Sheets shade as matte paper in their own colour
        var cap: CapsuleSegment;
        if ((hit.primitiveIdx & SHEET_FLAG) != 0u) {
            cap.materialType = MAT_DIFFUSE;
            cap.color = sheets[hit.primitiveIdx & 0x7fffffffu].color;
        } else {
            cap = capsules[hit.primitiveIdx];
        }
        let shadingNormal = select(-hit.normal, hit.normal, hit.frontFace);

        // 1. EMISSIVE MATERIAL (Neon Ink / Glow)
        if (cap.materialType == MAT_EMISSIVE) {
            // Full emission on primary / specular bounces, weighted on indirect diffuse bounces
            let emissionScale = select(0.65, 1.0, specularBounce);
            radiance += throughput * cap.color * cap.intensity * emissionScale;
            break;
        }

        // 2. DIFFUSE MATERIAL (Lambertian Matte Paper/Ink)
        if (cap.materialType == MAT_DIFFUSE) {
            if (diffuseBounces >= uniforms.maxBounces) {
                break;
            }
            diffuseBounces += 1u;
            specularBounce = false;

            // Next Event Estimation (direct light sampling of neon strokes for soft contact shadows)
            let directLight = sample_direct_emissive(hit.pos, shadingNormal, &rngState);
            radiance += throughput * cap.color * directLight;

            // Sun light with sharp shadows (shadow ray toward the sun)
            radiance += throughput * cap.color * sample_direct_sun(hit.pos, shadingNormal, &rngState);

            // Glass caustics: focused sun light that went through glass and landed on this sheet
            if ((hit.primitiveIdx & SHEET_FLAG) != 0u) {
                radiance += throughput * cap.color * INV_PI * caustic_irradiance(hit.primitiveIdx & 0x7fffffffu, hit.pos);
            }

            // Cosine-weighted hemisphere indirect bounce:
            // Weight = (albedo / PI) * cos(theta) / (cos(theta) / PI) = albedo
            throughput *= cap.color;
            ray.origin = hit.pos + shadingNormal * (EPSILON * 2.0);
            ray.dir = sample_cosine_hemisphere(shadingNormal, &rngState);
        }

        // 3. DIELECTRIC MATERIAL (Glass / Translucent Resin, IOR 1.45)
        else if (cap.materialType == MAT_DIELECTRIC) {
            specularBounce = true;
            let ior = select(cap.ior, 1.45, cap.ior <= 0.0);
            let eta = select(ior, 1.0 / ior, hit.frontFace);

            // Beer-Lambert transmission absorption when traveling inside the glass stroke
            if (!hit.frontFace) {
                let absorption = (vec3f(1.0) - clamp(cap.color, vec3f(0.01), vec3f(1.0))) * 1.8;
                throughput *= exp(-absorption * hit.t);
            }

            let cosThetaI = min(dot(-ray.dir, shadingNormal), 1.0);
            let sin2ThetaI = max(0.0, 1.0 - cosThetaI * cosThetaI);
            let sin2ThetaT = eta * eta * sin2ThetaI;

            // Exact dielectric Fresnel & Total Internal Reflection (TIR) check
            let cannotRefract = sin2ThetaT > 1.0;
            let F = fresnel_dielectric(cosThetaI, eta);

            if (cannotRefract || rand_f32(&rngState) < F) {
                // Specular Fresnel Reflection or Total Internal Reflection
                ray.dir = reflect(ray.dir, shadingNormal);
                ray.origin = hit.pos + shadingNormal * (EPSILON * 2.0);
            } else {
                // Snell's Law Refraction
                let cosThetaT = sqrt(max(0.0, 1.0 - sin2ThetaT));
                ray.dir = normalize(eta * ray.dir + (eta * cosThetaI - cosThetaT) * shadingNormal);
                ray.origin = hit.pos - shadingNormal * (EPSILON * 2.0);
                // Subtle surface tint
                throughput *= mix(vec3f(1.0), cap.color, 0.15);
            }
        }

        // Russian Roulette termination after 2 bounces
        if (bounce >= 2u) {
            let p = clamp(max(throughput.r, max(throughput.g, throughput.b)), 0.05, 0.95);
            if (rand_f32(&rngState) > p) {
                break;
            }
            throughput /= p;
        }
    }

    // Clamp fireflies while preserving HDR dynamic range for ACES tone mapping
    let safeRadiance = min(radiance, vec3f(50.0));
    currentRadianceBuffer[pixelIdx] = vec4f(safeRadiance, 1.0);
}

// ============================================================================
// Pass 2: Compute Shader - Progressive Temporal Accumulation
// Formula: Color_acc = (Color_acc * (N - 1) + Color_current) / N
// ============================================================================
@compute @workgroup_size(8, 8, 1)
fn cs_accumulate(@builtin(global_invocation_id) gid: vec3u) {
    let width = u32(uniforms.resolution.x);
    let height = u32(uniforms.resolution.y);
    if (gid.x >= width || gid.y >= height) {
        return;
    }

    let pixelIdx = gid.y * width + gid.x;
    let colorCurrent = currentRadianceBuffer[pixelIdx].xyz;
    let N = f32(max(uniforms.frameIndex, 1u));

    var colorAcc = colorCurrent;
    if (uniforms.frameIndex > 1u) {
        let prevAcc = accumulationBuffer[pixelIdx].xyz;
        colorAcc = (prevAcc * (N - 1.0) + colorCurrent) / N;
    }

    accumulationBuffer[pixelIdx] = vec4f(colorAcc, 1.0);
}
`;

// ============================================================================
// Pass 3: Render Pass WGSL - ACES Filmic Tone Mapping & Gamma Correction
// Dedicated shader module allowing 'read' access to storage accumulationBuffer in fragment stage
// ============================================================================
export const TONEMAP_WGSL = /* wgsl */ `
struct TonemapUniforms {
    camPos: vec3f,
    frameIndex: u32,
    camForward: vec3f,
    maxBounces: u32,
    camRight: vec3f,
    capsuleCount: u32,
    camUp: vec3f,
    emissiveCount: u32,
    resolution: vec2f,
    jitter: vec2f,
    tanHalfFov: f32,
    aspect: f32,
    exposure: f32,
    envIntensity: f32,
    aperture: f32,
    focusDist: f32,
    _pad0: f32,
    _pad1: f32,
};

@group(0) @binding(0) var<uniform> uniforms: TonemapUniforms;
@group(0) @binding(5) var<storage, read> accumulationBuffer: array<vec4f>;

struct VSOut {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
};

fn aces_filmic(x: vec3f) -> vec3f {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

@vertex
fn vs_tonemap(@builtin(vertex_index) vid: u32) -> VSOut {
    // Fullscreen triangle covering [-1, 1] clip space
    var positions = array<vec2f, 3>(
        vec2f(-1.0, -1.0),
        vec2f( 3.0, -1.0),
        vec2f(-1.0,  3.0)
    );
    let p = positions[vid];
    var out: VSOut;
    out.pos = vec4f(p, 0.0, 1.0);
    out.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    return out;
}

@fragment
fn fs_tonemap(in: VSOut) -> @location(0) vec4f {
    let width = u32(uniforms.resolution.x);
    let height = u32(uniforms.resolution.y);
    let x = min(u32(in.uv.x * f32(width)), width - 1u);
    let y = min(u32(in.uv.y * f32(height)), height - 1u);
    let pixelIdx = y * width + x;

    let hdrColor = accumulationBuffer[pixelIdx].xyz * uniforms.exposure;
    let toneMapped = aces_filmic(hdrColor);
    let gammaCorrected = pow(toneMapped, vec3f(1.0 / 2.2));

    return vec4f(gammaCorrected, 1.0);
}
`;

// ============================================================================
// CPU SAH BVH Builder & Vector Math Helpers
// ============================================================================
function vec3Sub(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vec3Add(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vec3Cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vec3Normalize(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len > 1e-8 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 0, 1];
}

function surfaceArea(min: [number, number, number], max: [number, number, number]): number {
  const dx = Math.max(0, max[0] - min[0]);
  const dy = Math.max(0, max[1] - min[1]);
  const dz = Math.max(0, max[2] - min[2]);
  return 2.0 * (dx * dy + dy * dz + dz * dx);
}

// ============================================================================
// Interfaces & Types
// ============================================================================
export interface PathTracerCamera {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
  aperture: number;
  focusDist: number;
}

export interface WebGPUPathTracerOptions {
  maxBounces?: number;
  exposure?: number;
  envIntensity?: number;
  /** Sky + sun settings (proceduralSky.ts); missing fields use the Wanderlust defaults. */
  sky?: Partial<SkySettings>;
  /** Glass caustics on sheets (needs the sun on). */
  caustics?: boolean;
  /** Photons shot from the sun per pass: about 40000 on a tablet, 150000 on PC. */
  causticPhotons?: number;
}

export interface CapsulePrimitive {
  a: [number, number, number];
  b: [number, number, number];
  radius: number;
  materialType: number;
  color: [number, number, number];
  intensity: number;
  ior: number;
  strokeId: number;
  min: [number, number, number];
  max: [number, number, number];
  centroid: [number, number, number];
}

export interface InternalBVHNode {
  min: [number, number, number];
  max: [number, number, number];
  left: number;
  right: number;
}

export interface StrokeInput {
  points?: Array<[number, number, number] | THREE.Vector3 | { x: number; y: number; z: number; position?: any; pressure?: number }>;
  a?: [number, number, number] | THREE.Vector3 | { x: number; y: number; z: number };
  b?: [number, number, number] | THREE.Vector3 | { x: number; y: number; z: number };
  radius?: number;
  material?: string | number;
  materialType?: string | number;
  color?: [number, number, number] | THREE.Color | string;
  intensity?: number;
  ior?: number;
  strokeId?: number;
  settings?: any;
}

export function isWebGPUAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && !!navigator.gpu;
}

export async function isWebGPUSupported(): Promise<boolean> {
  if (!isWebGPUAvailable()) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

// ============================================================================
// WebGPUPathTracer Class
// ============================================================================
export class WebGPUPathTracer {
  public canvas: HTMLCanvasElement | null = null;
  public adapter: GPUAdapter | null = null;
  public device: GPUDevice | null = null;
  public context: GPUCanvasContext | null = null;
  public presentationFormat: GPUTextureFormat = 'bgra8unorm';

  // Configurable path tracing parameters
  public maxBounces: number;
  public exposure: number;
  public envIntensity: number;
  public sky: SkySettings;
  public caustics: boolean;
  public causticPhotons: number;

  // Progressive accumulation counter (N >= 1)
  public frameIndex: number = 0;

  // Camera state
  public camera: PathTracerCamera = {
    position: [0, 1.2, 4.5],
    target: [0, 0.2, 0],
    up: [0, 1, 0],
    fov: 45,
    aperture: 0.0,
    focusDist: 4.5,
  };

  // Scene geometry counts
  public capsuleCount: number = 0;
  public emissiveCount: number = 0;
  public sheetCount: number = 0;

  // GPU Resources
  public uniformBuffer: GPUBuffer | null = null;
  public bvhBuffer: GPUBuffer | null = null;
  public capsuleBuffer: GPUBuffer | null = null;
  public emissiveBuffer: GPUBuffer | null = null;
  public sheetBuffer: GPUBuffer | null = null;
  public causticBuffer: GPUBuffer | null = null;
  /** Box round all glass lines, null when the drawing has no glass. */
  private _glassBounds: { min: [number, number, number]; max: [number, number, number] } | null = null;
  public currentRadianceBuffer: GPUBuffer | null = null;
  public accumulationBuffer: GPUBuffer | null = null;

  // Pipelines & Bind Groups
  public pathtracePipeline: GPUComputePipeline | null = null;
  public accumulatePipeline: GPUComputePipeline | null = null;
  public photonPipeline: GPUComputePipeline | null = null;
  public photonBindGroup: GPUBindGroup | null = null;
  public tonemapPipeline: GPURenderPipeline | null = null;

  public pathtraceBindGroup: GPUBindGroup | null = null;
  public accumulateBindGroup: GPUBindGroup | null = null;
  public tonemapBindGroup: GPUBindGroup | null = null;

  private _width: number = 0;
  private _height: number = 0;

  constructor(options: WebGPUPathTracerOptions = {}) {
    this.maxBounces = options.maxBounces ?? 2;
    this.exposure = options.exposure ?? 1.15;
    this.envIntensity = options.envIntensity ?? 0.6;
    this.sky = { ...DEFAULT_SKY, ...options.sky };
    this.caustics = options.caustics ?? true;
    this.causticPhotons = Math.max(1024, Math.round(options.causticPhotons ?? 150000));
  }

  /**
   * Initializes WebGPU device, canvas swapchain context, shader module, and 3-pass pipelines.
   */
  async init(canvas?: HTMLCanvasElement): Promise<this> {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error('WebGPU is not supported in this browser.');
    }

    this.canvas = canvas || document.createElement('canvas');
    if (!this.canvas.width) this.canvas.width = 1024;
    if (!this.canvas.height) this.canvas.height = 1024;

    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: 'high-performance',
    });
    if (!adapter) {
      throw new Error('Failed to request WebGPU adapter.');
    }
    this.adapter = adapter;

    this.device = await this.adapter.requestDevice();
    const ctx = this.canvas.getContext('webgpu');
    if (!ctx) {
      throw new Error('Failed to get webgpu context on canvas.');
    }
    this.context = ctx;
    this.presentationFormat = navigator.gpu.getPreferredCanvasFormat();

    this.context.configure({
      device: this.device,
      format: this.presentationFormat,
      alphaMode: 'opaque',
    });

    // Uniform buffer (camera block 112 bytes + sky block, see proceduralSky.ts)
    this.uniformBuffer = this.device.createBuffer({
      label: 'PathTracerUniforms',
      size: PATH_TRACER_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Create default placeholder geometry buffers so render() works before setStrokes()
    this._createPlaceholderGeometryBuffers();
    this.sheetBuffer = this._createStorageBuffer('EmptySheets', packSheetRects([]));
    this._createCausticBuffer(0);

    // Compile WGSL modules
    const computeShaderModule = this.device.createShaderModule({
      label: 'WebGPUPathTracerComputeShader',
      code: PATH_TRACER_WGSL,
    });

    const tonemapShaderModule = this.device.createShaderModule({
      label: 'WebGPUPathTracerTonemapShader',
      code: TONEMAP_WGSL,
    });

    // Pass 1: Path Trace Compute Pipeline
    this.pathtracePipeline = await this.device.createComputePipelineAsync({
      label: 'Pass1_PathTracePipeline',
      layout: 'auto',
      compute: {
        module: computeShaderModule,
        entryPoint: 'cs_pathtrace',
      },
    });

    // Pass 0: sun photons through glass onto the sheets (caustics)
    this.photonPipeline = await this.device.createComputePipelineAsync({
      label: 'Pass0_PhotonPipeline',
      layout: 'auto',
      compute: {
        module: computeShaderModule,
        entryPoint: 'cs_photons',
      },
    });

    // Pass 2: Progressive Accumulation Compute Pipeline
    this.accumulatePipeline = await this.device.createComputePipelineAsync({
      label: 'Pass2_AccumulatePipeline',
      layout: 'auto',
      compute: {
        module: computeShaderModule,
        entryPoint: 'cs_accumulate',
      },
    });

    // Pass 3: Tone Mapping & Gamma Correction Render Pipeline
    this.tonemapPipeline = await this.device.createRenderPipelineAsync({
      label: 'Pass3_ToneMapPipeline',
      layout: 'auto',
      vertex: {
        module: tonemapShaderModule,
        entryPoint: 'vs_tonemap',
      },
      fragment: {
        module: tonemapShaderModule,
        entryPoint: 'fs_tonemap',
        targets: [{ format: this.presentationFormat }],
      },
      primitive: {
        topology: 'triangle-list',
      },
    });

    this._ensureFramebufferSize();
    return this;
  }

  /**
   * Builds the SAH BVH from 3D vector strokes and uploads packed BVH & capsule buffers to the GPU.
   */
  setStrokes(strokes: StrokeInput[] = []): void {
    const rawCapsules: CapsulePrimitive[] = [];

    strokes.forEach((stroke: any, strokeIdx: number) => {
      const settings = stroke.settings || {};
      const baseRadius = typeof stroke.radius === 'number'
        ? stroke.radius
        : (typeof settings.size === 'number' ? settings.size * 0.5 : 0.06);

      // Lines painted with a see-through look (Glass, Crystal, Prism, Ice, Water...) are stored as picture looks
      // ("matcap"), so read the look's name too: they render as clear material with their own light bending.
      const clearIor = this._clearLookIor(stroke.lookName ?? settings.activeLookName);
      const matType = clearIor !== null
        ? MaterialType.DIELECTRIC
        : this._parseMaterialType(stroke.material ?? stroke.materialType ?? settings.materialType);

      let color: [number, number, number] = [1.0, 1.0, 1.0];
      if (Array.isArray(stroke.color) && stroke.color.length >= 3) {
        color = [stroke.color[0], stroke.color[1], stroke.color[2]];
      } else if (stroke.color instanceof THREE.Color) {
        color = [stroke.color.r, stroke.color.g, stroke.color.b];
      } else if (typeof stroke.color === 'string') {
        const c = new THREE.Color(stroke.color);
        color = [c.r, c.g, c.b];
      } else if (typeof settings.color === 'string') {
        const c = new THREE.Color(settings.color);
        color = [c.r, c.g, c.b];
      }

      const intensity = typeof stroke.intensity === 'number'
        ? stroke.intensity
        : (typeof settings.glowIntensity === 'number' && settings.glowIntensity > 0
          ? settings.glowIntensity * 5.0
          : (matType === MaterialType.EMISSIVE ? 5.0 : 0.0));

      const ior = typeof stroke.ior === 'number' ? stroke.ior : (clearIor ?? 1.45);
      // A see-through look's colour is only a hint (the UI swatch is strong): keep the glass mostly clear
      if (clearIor !== null) {
        color = [0.75 + color[0] * 0.25, 0.75 + color[1] * 0.25, 0.75 + color[2] * 0.25];
      }

      if (Array.isArray(stroke.points) && stroke.points.length >= 2) {
        for (let i = 0; i < stroke.points.length - 1; i++) {
          const ptA = stroke.points[i];
          const ptB = stroke.points[i + 1];
          const a = this._extractVector3Array(ptA.position || ptA);
          const b = this._extractVector3Array(ptB.position || ptB);

          let segRadius = baseRadius;
          if (typeof ptA.pressure === 'number' && Number.isFinite(ptA.pressure)) {
            segRadius = baseRadius * Math.max(0.2, ptA.pressure);
          }

          rawCapsules.push(this._makeCapsulePrimitive(a, b, segRadius, matType, color, intensity, ior, strokeIdx));
        }
      } else if (stroke.a && stroke.b) {
        const a = this._extractVector3Array(stroke.a);
        const b = this._extractVector3Array(stroke.b);
        rawCapsules.push(this._makeCapsulePrimitive(a, b, baseRadius, matType, color, intensity, ior, strokeIdx));
      }
    });

    this._glassBounds = null;
    for (const c of rawCapsules) {
      if (c.materialType !== MaterialType.DIELECTRIC) continue;
      const lo: [number, number, number] = [
        Math.min(c.a[0], c.b[0]) - c.radius, Math.min(c.a[1], c.b[1]) - c.radius, Math.min(c.a[2], c.b[2]) - c.radius,
      ];
      const hi: [number, number, number] = [
        Math.max(c.a[0], c.b[0]) + c.radius, Math.max(c.a[1], c.b[1]) + c.radius, Math.max(c.a[2], c.b[2]) + c.radius,
      ];
      if (!this._glassBounds) {
        this._glassBounds = { min: lo, max: hi };
      } else {
        for (let k = 0; k < 3; k++) {
          this._glassBounds.min[k] = Math.min(this._glassBounds.min[k], lo[k]);
          this._glassBounds.max[k] = Math.max(this._glassBounds.max[k], hi[k]);
        }
      }
    }

    if (rawCapsules.length === 0) {
      this._createPlaceholderGeometryBuffers();
      this._rebuildBindGroups();
      this.resetAccumulation();
      return;
    }

    // Build SAH BVH over capsule segments (reorders capsules so leaf primitives are contiguous)
    const { nodes, orderedCapsules } = this._buildSAHBVH(rawCapsules);
    this.capsuleCount = orderedCapsules.length;

    // Collect emissive capsule indices for direct Next Event Estimation
    const emissiveList: number[] = [];
    for (let i = 0; i < orderedCapsules.length; i++) {
      if (orderedCapsules[i].materialType === MaterialType.EMISSIVE && orderedCapsules[i].intensity > 0) {
        emissiveList.push(i);
      }
    }
    this.emissiveCount = emissiveList.length;

    // 1. Pack BVHNodes into 48-byte stride buffer (12 x 4B words per node)
    const bvhBufferData = new ArrayBuffer(nodes.length * 48);
    const bvhF32 = new Float32Array(bvhBufferData);
    const bvhU32 = new Uint32Array(bvhBufferData);

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const base = i * 12;
      // min: vec3f (offset 0..11), word 3 is padding
      bvhF32[base + 0] = n.min[0];
      bvhF32[base + 1] = n.min[1];
      bvhF32[base + 2] = n.min[2];
      bvhU32[base + 3] = 0;
      // max: vec3f (offset 16..27)
      bvhF32[base + 4] = n.max[0];
      bvhF32[base + 5] = n.max[1];
      bvhF32[base + 6] = n.max[2];
      // left: u32 (offset 28..31) & right: u32 (offset 32..35)
      bvhU32[base + 7] = n.left >>> 0;
      bvhU32[base + 8] = n.right >>> 0;
      // struct tail padding (offset 36..47)
      bvhU32[base + 9] = 0;
      bvhU32[base + 10] = 0;
      bvhU32[base + 11] = 0;
    }

    // 2. Pack CapsuleSegments into 64-byte stride buffer (16 x 4B words per capsule)
    const capBufferData = new ArrayBuffer(orderedCapsules.length * 64);
    const capF32 = new Float32Array(capBufferData);
    const capU32 = new Uint32Array(capBufferData);

    for (let i = 0; i < orderedCapsules.length; i++) {
      const c = orderedCapsules[i];
      const base = i * 16;
      capF32[base + 0] = c.a[0];
      capF32[base + 1] = c.a[1];
      capF32[base + 2] = c.a[2];
      capF32[base + 3] = c.radius;

      capF32[base + 4] = c.b[0];
      capF32[base + 5] = c.b[1];
      capF32[base + 6] = c.b[2];
      capU32[base + 7] = c.materialType >>> 0;

      capF32[base + 8] = c.color[0];
      capF32[base + 9] = c.color[1];
      capF32[base + 10] = c.color[2];
      capF32[base + 11] = c.intensity;

      capF32[base + 12] = c.ior;
      capU32[base + 13] = c.strokeId >>> 0;
      capU32[base + 14] = 0;
      capU32[base + 15] = 0;
    }

    // 3. Pack Emissive index array (at least 1 u32 so binding is non-empty)
    const emissiveArray = new Uint32Array(Math.max(1, emissiveList.length));
    for (let i = 0; i < emissiveList.length; i++) {
      emissiveArray[i] = emissiveList[i];
    }

    if (this.bvhBuffer) this.bvhBuffer.destroy();
    if (this.capsuleBuffer) this.capsuleBuffer.destroy();
    if (this.emissiveBuffer) this.emissiveBuffer.destroy();

    this.bvhBuffer = this._createStorageBuffer('BVHNodesBuffer', bvhBufferData);
    this.capsuleBuffer = this._createStorageBuffer('CapsulesBuffer', capBufferData);
    this.emissiveBuffer = this._createStorageBuffer('EmissiveIndicesBuffer', emissiveArray.buffer);

    this._rebuildBindGroups();
    this.resetAccumulation();
  }

  /**
   * Uploads the drawing sheets (flat matte rectangles, see sheetRects.ts).
   */
  setSheets(sheets: SheetRectInput[] = []): void {
    if (!this.device) return;
    if (this.sheetBuffer) this.sheetBuffer.destroy();
    this.sheetBuffer = this._createStorageBuffer('SheetsBuffer', packSheetRects(sheets));
    this.sheetCount = sheets.length;
    this._createCausticBuffer(sheets.length);
    this._rebuildBindGroups();
    this.resetAccumulation();
  }

  /**
   * Changes sky + sun settings (proceduralSky.ts); fields left out keep their value.
   */
  setSky(sky: Partial<SkySettings>): void {
    this.sky = { ...this.sky, ...sky };
    this.resetAccumulation();
  }

  /**
   * Updates camera state directly or from Three.js PerspectiveCamera.
   */
  setCamera(camera: Partial<PathTracerCamera> & { eye?: [number, number, number]; lookAt?: [number, number, number] } = {}): void {
    if (camera.position || camera.eye) {
      this.camera.position = [...(camera.position || camera.eye!)];
    }
    if (camera.target || camera.lookAt) {
      this.camera.target = [...(camera.target || camera.lookAt!)];
    }
    if (camera.up) {
      this.camera.up = [...camera.up];
    }
    if (typeof camera.fov === 'number') {
      this.camera.fov = camera.fov;
    }
    if (typeof camera.aperture === 'number') {
      this.camera.aperture = camera.aperture;
    }
    if (typeof camera.focusDist === 'number') {
      this.camera.focusDist = camera.focusDist;
    }
    this.resetAccumulation();
  }

  /**
   * Convenience bridge to set camera parameters from a Three.js camera.
   */
  setCameraFromThree(camera: THREE.PerspectiveCamera, target?: THREE.Vector3 | [number, number, number]): void {
    const pos: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z];
    let tgt: [number, number, number];

    if (target) {
      tgt = this._extractVector3Array(target);
    } else {
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const computedTgt = camera.position.clone().add(dir.multiplyScalar(5));
      tgt = [computedTgt.x, computedTgt.y, computedTgt.z];
    }

    const up: [number, number, number] = [camera.up.x, camera.up.y, camera.up.z];
    this.setCamera({
      position: pos,
      target: tgt,
      up,
      fov: camera.fov,
    });
  }

  /**
   * Resets progressive temporal accumulation counter to restart at N = 1.
   */
  resetAccumulation(): void {
    this.frameIndex = 0;
  }

  /**
   * Dispatches:
   * - Pass 1: Compute Path Tracer (@workgroup_size(8, 8, 1))
   * - Pass 2: Compute Temporal Accumulation (@workgroup_size(8, 8, 1))
   * - Pass 3: Render ACES Filmic Tone Mapping & Gamma Correction to Canvas
   */
  render(): void {
    if (!this.device || !this.pathtracePipeline || !this.context) return;

    this._ensureFramebufferSize();

    this.frameIndex += 1;
    this._updateUniformBuffer();

    const workgroupsX = Math.ceil(this._width / 8);
    const workgroupsY = Math.ceil(this._height / 8);

    const commandEncoder = this.device.createCommandEncoder({
      label: 'WebGPUPathTracerCommandEncoder',
    });

    // Pass 0: sun photons through glass (caustics); the light grid starts empty on pass 1
    if (this._causticsActive() && this.causticBuffer && this.photonBindGroup && this.photonPipeline) {
      if (this.frameIndex === 1) {
        commandEncoder.clearBuffer(this.causticBuffer);
      }
      const pass0 = commandEncoder.beginComputePass({ label: 'Pass0_Photons' });
      pass0.setPipeline(this.photonPipeline);
      pass0.setBindGroup(0, this.photonBindGroup);
      pass0.dispatchWorkgroups(Math.ceil(this.causticPhotons / 64), 1, 1);
      pass0.end();
    }

    // Pass 1: Path Tracing Compute Pass
    {
      const pass1 = commandEncoder.beginComputePass({ label: 'Pass1_PathTrace' });
      pass1.setPipeline(this.pathtracePipeline);
      if (this.pathtraceBindGroup) {
        pass1.setBindGroup(0, this.pathtraceBindGroup);
      }
      pass1.dispatchWorkgroups(workgroupsX, workgroupsY, 1);
      pass1.end();
    }

    // Pass 2: Temporal Accumulation Compute Pass
    {
      const pass2 = commandEncoder.beginComputePass({ label: 'Pass2_Accumulate' });
      if (this.accumulatePipeline) {
        pass2.setPipeline(this.accumulatePipeline);
      }
      if (this.accumulateBindGroup) {
        pass2.setBindGroup(0, this.accumulateBindGroup);
      }
      pass2.dispatchWorkgroups(workgroupsX, workgroupsY, 1);
      pass2.end();
    }

    // Pass 3: ACES Filmic Tone Mapping & Gamma Correction Render Pass
    {
      const textureView = this.context.getCurrentTexture().createView();
      const pass3 = commandEncoder.beginRenderPass({
        label: 'Pass3_ToneMapping',
        colorAttachments: [
          {
            view: textureView,
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      if (this.tonemapPipeline) {
        pass3.setPipeline(this.tonemapPipeline);
      }
      if (this.tonemapBindGroup) {
        pass3.setBindGroup(0, this.tonemapBindGroup);
      }
      pass3.draw(3, 1, 0, 0);
      pass3.end();
    }

    this.device.queue.submit([commandEncoder.finish()]);
  }

  /**
   * Progressively renders N temporal samples and yields to browser animation frames for UI updates.
   * Returns a PNG data URL of the final converged render.
   */
  async renderProgressive(
    samples: number = 64,
    onProgress?: (progress: number, currentSample: number) => void,
    signal?: AbortSignal
  ): Promise<string> {
    if (!this.canvas) throw new Error('WebGPUPathTracer canvas is not initialized.');
    this.resetAccumulation();

    for (let s = 1; s <= samples; s++) {
      if (signal?.aborted) {
        throw new Error('Raytrace render aborted');
      }
      this.render();
      if (onProgress) {
        onProgress(s / samples, s);
      }
      // Yield to allow WebGPU queue to submit and prevent browser UI freeze
      if (s % 4 === 0 || s === samples) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    }

    return this.canvas.toDataURL('image/png');
  }

  /**
   * Destroys GPU buffers and releases resources.
   */
  dispose(): void {
    if (this.uniformBuffer) {
      this.uniformBuffer.destroy();
      this.uniformBuffer = null;
    }
    if (this.bvhBuffer) {
      this.bvhBuffer.destroy();
      this.bvhBuffer = null;
    }
    if (this.capsuleBuffer) {
      this.capsuleBuffer.destroy();
      this.capsuleBuffer = null;
    }
    if (this.emissiveBuffer) {
      this.emissiveBuffer.destroy();
      this.emissiveBuffer = null;
    }
    if (this.sheetBuffer) {
      this.sheetBuffer.destroy();
      this.sheetBuffer = null;
    }
    if (this.causticBuffer) {
      this.causticBuffer.destroy();
      this.causticBuffer = null;
    }
    if (this.currentRadianceBuffer) {
      this.currentRadianceBuffer.destroy();
      this.currentRadianceBuffer = null;
    }
    if (this.accumulationBuffer) {
      this.accumulationBuffer.destroy();
      this.accumulationBuffer = null;
    }
    this.pathtracePipeline = null;
    this.accumulatePipeline = null;
    this.tonemapPipeline = null;
    this.pathtraceBindGroup = null;
    this.accumulateBindGroup = null;
    this.tonemapBindGroup = null;
  }

  // ==========================================================================
  // Internal Helper Methods
  // ==========================================================================

  private _extractVector3Array(v: any): [number, number, number] {
    if (Array.isArray(v)) {
      return [v[0] || 0, v[1] || 0, v[2] || 0];
    }
    if (v && typeof v.x === 'number' && typeof v.y === 'number' && typeof v.z === 'number') {
      return [v.x, v.y, v.z];
    }
    return [0, 0, 0];
  }

  /** How strongly a see-through look bends light, from its name; null when the look is not see-through. */
  private _clearLookIor(lookName: unknown): number | null {
    const n = String(lookName || '').toLowerCase();
    if (!n) return null;
    // Whole words only, so "ice" does not match "slice" or "sea" match "season"
    const word = (list: string) => new RegExp('(^|[^a-z])(' + list + ')').test(n);
    if (word('water|ocean|sea|wave|aqua|droplet')) return 1.33;
    if (word('ice|frost|frozen')) return 1.31;
    if (word('diamond')) return 2.42;
    if (word('glass|crystal|prism|resin|quartz')) return 1.5;
    return null;
  }

  private _parseMaterialType(mat: any): number {
    if (typeof mat === 'number') return mat;
    const s = String(mat || 'diffuse').toLowerCase();
    if (s === 'emissive' || s === 'neon' || s === 'light' || s === 'glow' || s === 'animated_fx') {
      return MaterialType.EMISSIVE;
    }
    if (s === 'dielectric' || s === 'glass' || s === 'resin' || s === 'water' || s === 'crystal') {
      return MaterialType.DIELECTRIC;
    }
    return MaterialType.DIFFUSE;
  }

  private _makeCapsulePrimitive(
    a: [number, number, number],
    b: [number, number, number],
    radius: number,
    materialType: number,
    color: [number, number, number],
    intensity: number,
    ior: number,
    strokeId: number
  ): CapsulePrimitive {
    const min: [number, number, number] = [
      Math.min(a[0], b[0]) - radius,
      Math.min(a[1], b[1]) - radius,
      Math.min(a[2], b[2]) - radius,
    ];
    const max: [number, number, number] = [
      Math.max(a[0], b[0]) + radius,
      Math.max(a[1], b[1]) + radius,
      Math.max(a[2], b[2]) + radius,
    ];
    const centroid: [number, number, number] = [
      0.5 * (min[0] + max[0]),
      0.5 * (min[1] + max[1]),
      0.5 * (min[2] + max[2]),
    ];
    return {
      a: [...a],
      b: [...b],
      radius,
      materialType,
      color: [...color],
      intensity,
      ior,
      strokeId,
      min,
      max,
      centroid,
    };
  }

  /**
   * Builds a compact Surface Area Heuristic (SAH) Bounding Volume Hierarchy over capsule segments.
   */
  private _buildSAHBVH(primitives: CapsulePrimitive[]): { nodes: InternalBVHNode[]; orderedCapsules: CapsulePrimitive[] } {
    const nodes: InternalBVHNode[] = [];
    const orderedCapsules: CapsulePrimitive[] = [];
    const indices = primitives.map((_, i) => i);

    const computeBounds = (start: number, end: number) => {
      const bMin: [number, number, number] = [Infinity, Infinity, Infinity];
      const bMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      const cMin: [number, number, number] = [Infinity, Infinity, Infinity];
      const cMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];

      for (let i = start; i < end; i++) {
        const p = primitives[indices[i]];
        for (let k = 0; k < 3; k++) {
          if (p.min[k] < bMin[k]) bMin[k] = p.min[k];
          if (p.max[k] > bMax[k]) bMax[k] = p.max[k];
          if (p.centroid[k] < cMin[k]) cMin[k] = p.centroid[k];
          if (p.centroid[k] > cMax[k]) cMax[k] = p.centroid[k];
        }
      }
      return { bMin, bMax, cMin, cMax };
    };

    const buildRecursive = (start: number, end: number): number => {
      const nodeIdx = nodes.length;
      nodes.push({ min: [0, 0, 0], max: [0, 0, 0], left: 0, right: 0 });

      const count = end - start;
      const { bMin, bMax, cMin, cMax } = computeBounds(start, end);
      nodes[nodeIdx].min = bMin;
      nodes[nodeIdx].max = bMax;

      const makeLeaf = (): number => {
        const firstPrimOffset = orderedCapsules.length;
        for (let i = start; i < end; i++) {
          orderedCapsules.push(primitives[indices[i]]);
        }
        // High bit (0x80000000) flags a leaf node in WGSL
        nodes[nodeIdx].left = (0x80000000 | firstPrimOffset) >>> 0;
        nodes[nodeIdx].right = count >>> 0;
        return nodeIdx;
      };

      if (count <= 2) {
        return makeLeaf();
      }

      // Choose split axis with largest centroid extent
      const extent = [cMax[0] - cMin[0], cMax[1] - cMin[1], cMax[2] - cMin[2]];
      let axis = 0;
      if (extent[1] > extent[0]) axis = 1;
      if (extent[2] > extent[axis]) axis = 2;

      if (extent[axis] < 1e-6) {
        return makeLeaf();
      }

      // 8-bin SAH partitioning
      const NUM_BINS = 8;
      const bins = Array.from({ length: NUM_BINS }, () => ({
        count: 0,
        min: [Infinity, Infinity, Infinity] as [number, number, number],
        max: [-Infinity, -Infinity, -Infinity] as [number, number, number],
      }));

      const invExtent = NUM_BINS / extent[axis];
      for (let i = start; i < end; i++) {
        const p = primitives[indices[i]];
        let binIdx = Math.floor((p.centroid[axis] - cMin[axis]) * invExtent);
        binIdx = Math.max(0, Math.min(NUM_BINS - 1, binIdx));
        const bin = bins[binIdx];
        bin.count++;
        for (let k = 0; k < 3; k++) {
          if (p.min[k] < bin.min[k]) bin.min[k] = p.min[k];
          if (p.max[k] > bin.max[k]) bin.max[k] = p.max[k];
        }
      }

      let bestSplit = -1;
      let bestCost = count * surfaceArea(bMin, bMax);

      for (let s = 1; s < NUM_BINS; s++) {
        let leftCount = 0;
        let rightCount = 0;
        const lMin: [number, number, number] = [Infinity, Infinity, Infinity];
        const lMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
        const rMin: [number, number, number] = [Infinity, Infinity, Infinity];
        const rMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];

        for (let j = 0; j < s; j++) {
          if (bins[j].count === 0) continue;
          leftCount += bins[j].count;
          for (let k = 0; k < 3; k++) {
            if (bins[j].min[k] < lMin[k]) lMin[k] = bins[j].min[k];
            if (bins[j].max[k] > lMax[k]) lMax[k] = bins[j].max[k];
          }
        }
        for (let j = s; j < NUM_BINS; j++) {
          if (bins[j].count === 0) continue;
          rightCount += bins[j].count;
          for (let k = 0; k < 3; k++) {
            if (bins[j].min[k] < rMin[k]) rMin[k] = bins[j].min[k];
            if (bins[j].max[k] > rMax[k]) rMax[k] = bins[j].max[k];
          }
        }

        if (leftCount === 0 || rightCount === 0) continue;
        const cost = leftCount * surfaceArea(lMin, lMax) + rightCount * surfaceArea(rMin, rMax);
        if (cost < bestCost) {
          bestCost = cost;
          bestSplit = s;
        }
      }

      // Sort slice along chosen axis
      const subSlice = indices.slice(start, end);
      subSlice.sort((ia, ib) => primitives[ia].centroid[axis] - primitives[ib].centroid[axis]);
      for (let i = 0; i < subSlice.length; i++) {
        indices[start + i] = subSlice[i];
      }

      let mid = start + Math.floor(count / 2);
      if (bestSplit !== -1) {
        const splitPos = cMin[axis] + (bestSplit / NUM_BINS) * extent[axis];
        let pIdx = start;
        while (pIdx < end && primitives[indices[pIdx]].centroid[axis] < splitPos) {
          pIdx++;
        }
        if (pIdx > start && pIdx < end) {
          mid = pIdx;
        }
      }

      const leftChild = buildRecursive(start, mid);
      const rightChild = buildRecursive(mid, end);

      nodes[nodeIdx].left = leftChild >>> 0;
      nodes[nodeIdx].right = rightChild >>> 0;
      return nodeIdx;
    };

    buildRecursive(0, primitives.length);
    return { nodes, orderedCapsules };
  }

  private _createStorageBuffer(label: string, arrayBuffer: ArrayBuffer): GPUBuffer {
    if (!this.device) throw new Error('Device not initialized');
    const byteLength = Math.max(16, Math.ceil(arrayBuffer.byteLength / 4) * 4);
    const buffer = this.device.createBuffer({
      label,
      size: byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(arrayBuffer));
    buffer.unmap();
    return buffer;
  }

  private _createPlaceholderGeometryBuffers(): void {
    if (!this.device) return;
    this.capsuleCount = 0;
    this.emissiveCount = 0;
    if (this.bvhBuffer) this.bvhBuffer.destroy();
    if (this.capsuleBuffer) this.capsuleBuffer.destroy();
    if (this.emissiveBuffer) this.emissiveBuffer.destroy();

    this.bvhBuffer = this._createStorageBuffer('EmptyBVH', new ArrayBuffer(48));
    this.capsuleBuffer = this._createStorageBuffer('EmptyCapsules', new ArrayBuffer(64));
    this.emissiveBuffer = this._createStorageBuffer('EmptyEmissive', new ArrayBuffer(16));
  }

  private _ensureFramebufferSize(): void {
    if (!this.canvas || !this.device) return;
    const width = Math.max(1, this.canvas.width || this.canvas.clientWidth || 800);
    const height = Math.max(1, this.canvas.height || this.canvas.clientHeight || 600);

    if (width === this._width && height === this._height && this.accumulationBuffer) {
      return;
    }

    this._width = width;
    this._height = height;

    if (this.currentRadianceBuffer) this.currentRadianceBuffer.destroy();
    if (this.accumulationBuffer) this.accumulationBuffer.destroy();

    const bufferSize = width * height * 16; // vec4f per pixel

    this.currentRadianceBuffer = this.device.createBuffer({
      label: 'CurrentRadianceBuffer',
      size: bufferSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this.accumulationBuffer = this.device.createBuffer({
      label: 'AccumulationBuffer',
      size: bufferSize,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this._rebuildBindGroups();
    this.resetAccumulation();
  }

  /** Glass caustics run only when there is glass, a sheet to land on, and the sun is on. */
  private _causticsActive(): boolean {
    return (
      this.caustics &&
      !!this._glassBounds &&
      this.sheetCount > 0 &&
      this.sky.enabled &&
      this.sky.sunLight
    );
  }

  /** One light grid per sheet (3 whole-number counters per cell); a tiny buffer when unused. */
  private _createCausticBuffer(sheetCount: number): void {
    if (!this.device) return;
    if (this.causticBuffer) this.causticBuffer.destroy();
    const sheets = Math.min(sheetCount, CAUSTIC_MAX_SHEETS);
    const words = Math.max(4, sheets * CAUSTIC_RES * CAUSTIC_RES * 3);
    this.causticBuffer = this.device.createBuffer({
      label: 'CausticGrid',
      size: words * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  private _rebuildBindGroups(): void {
    if (
      !this.device ||
      !this.pathtracePipeline ||
      !this.accumulatePipeline ||
      !this.tonemapPipeline ||
      !this.currentRadianceBuffer ||
      !this.accumulationBuffer ||
      !this.uniformBuffer ||
      !this.bvhBuffer ||
      !this.capsuleBuffer ||
      !this.emissiveBuffer ||
      !this.sheetBuffer ||
      !this.causticBuffer ||
      !this.photonPipeline
    ) {
      return;
    }

    this.pathtraceBindGroup = this.device.createBindGroup({
      label: 'Pass1_PathTraceBindGroup',
      layout: this.pathtracePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.bvhBuffer } },
        { binding: 2, resource: { buffer: this.capsuleBuffer } },
        { binding: 3, resource: { buffer: this.emissiveBuffer } },
        { binding: 4, resource: { buffer: this.currentRadianceBuffer } },
        { binding: 6, resource: { buffer: this.sheetBuffer } },
        { binding: 7, resource: { buffer: this.causticBuffer } },
      ],
    });

    this.photonBindGroup = this.device.createBindGroup({
      label: 'Pass0_PhotonBindGroup',
      layout: this.photonPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.bvhBuffer } },
        { binding: 2, resource: { buffer: this.capsuleBuffer } },
        { binding: 6, resource: { buffer: this.sheetBuffer } },
        { binding: 7, resource: { buffer: this.causticBuffer } },
      ],
    });

    this.accumulateBindGroup = this.device.createBindGroup({
      label: 'Pass2_AccumulateBindGroup',
      layout: this.accumulatePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 4, resource: { buffer: this.currentRadianceBuffer } },
        { binding: 5, resource: { buffer: this.accumulationBuffer } },
      ],
    });

    this.tonemapBindGroup = this.device.createBindGroup({
      label: 'Pass3_ToneMapBindGroup',
      layout: this.tonemapPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 5, resource: { buffer: this.accumulationBuffer } },
      ],
    });
  }

  private _halton(index: number, base: number): number {
    let result = 0;
    let f = 1 / base;
    let i = index;
    while (i > 0) {
      result += f * (i % base);
      i = Math.floor(i / base);
      f /= base;
    }
    return result;
  }

  private _updateUniformBuffer(): void {
    if (!this.device || !this.uniformBuffer) return;

    const pos = this.camera.position;
    const target = this.camera.target;
    const worldUp = this.camera.up;

    const forward = vec3Normalize(vec3Sub(target, pos));
    let right = vec3Cross(forward, worldUp);
    if (Math.hypot(right[0], right[1], right[2]) < 1e-5) {
      right = [1, 0, 0];
    } else {
      right = vec3Normalize(right);
    }
    const up = vec3Normalize(vec3Cross(right, forward));

    const tanHalfFov = Math.tan((this.camera.fov * Math.PI) / 360.0);
    const aspect = this._width / this._height;

    // Low-discrepancy Halton(2, 3) sub-pixel camera jitter in [-0.5, 0.5]
    const jitterX = this._halton(this.frameIndex, 2) - 0.5;
    const jitterY = this._halton(this.frameIndex, 3) - 0.5;

    const data = new ArrayBuffer(PATH_TRACER_UNIFORM_BYTES);
    const f32 = new Float32Array(data);
    const u32 = new Uint32Array(data);

    // camPos + frameIndex
    f32[0] = pos[0];
    f32[1] = pos[1];
    f32[2] = pos[2];
    u32[3] = this.frameIndex >>> 0;

    // camForward + maxBounces
    f32[4] = forward[0];
    f32[5] = forward[1];
    f32[6] = forward[2];
    u32[7] = this.maxBounces >>> 0;

    // camRight + capsuleCount
    f32[8] = right[0];
    f32[9] = right[1];
    f32[10] = right[2];
    u32[11] = this.capsuleCount >>> 0;

    // camUp + emissiveCount
    f32[12] = up[0];
    f32[13] = up[1];
    f32[14] = up[2];
    u32[15] = this.emissiveCount >>> 0;

    // resolution (vec2f) + jitter (vec2f)
    f32[16] = this._width;
    f32[17] = this._height;
    f32[18] = jitterX;
    f32[19] = jitterY;

    // tanHalfFov, aspect, exposure, envIntensity
    f32[20] = tanHalfFov;
    f32[21] = aspect;
    f32[22] = this.exposure;
    f32[23] = this.envIntensity;

    // aperture, focusDist, sheetCount, _pad1
    f32[24] = this.camera.aperture ?? 0.0;
    f32[25] = this.camera.focusDist ?? 4.5;
    u32[26] = this.sheetCount >>> 0;
    f32[27] = 0.0;

    writeSkyUniforms(data, this.sky);

    // Caustic block (after the sky block): glass box, on/off, photons per pass
    const cw = SKY_UNIFORM_WORD + 40;
    const gb = this._glassBounds;
    if (gb && this._causticsActive()) {
      f32[cw] = gb.min[0]; f32[cw + 1] = gb.min[1]; f32[cw + 2] = gb.min[2];
      u32[cw + 3] = 1;
      f32[cw + 4] = gb.max[0]; f32[cw + 5] = gb.max[1]; f32[cw + 6] = gb.max[2];
      u32[cw + 7] = this.causticPhotons >>> 0;
    } else {
      u32[cw + 3] = 0;
      u32[cw + 7] = 1;
    }

    this.device.queue.writeBuffer(this.uniformBuffer, 0, data);
  }
}
