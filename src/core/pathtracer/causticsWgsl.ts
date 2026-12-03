/**
 * causticsWgsl.ts
 * Glass caustics for the WebGPU path tracer (RAYTRACE_PLAN.md Step 3).
 *
 * Light can only land on the flat sheets in this app, so the light map is one small grid per sheet.
 * Every pass, photons are shot from the sun at a box around the glass lines. A photon that went
 * through glass and then reaches a sheet adds its light to that sheet's grid (whole numbers,
 * 1/256 of a photon units, because a shader can only add whole numbers safely). When a camera ray
 * lands on a sheet, the grid is read (softened a little) and added as extra sun light.
 * Photons that never touch glass are not stored: the normal sun shadow ray already covers them.
 * Idea from ShadyTracer's photon map (MIT), cut down to sheets only.
 */

export const CAUSTIC_RES = 256;
export const CAUSTIC_MAX_SHEETS = 16;

/** Extra uniform fields, appended after the sky block (PathTracerUniforms). */
export const CAUSTIC_UNIFORM_FIELDS_WGSL = /* wgsl */ `
    causticMin: vec3f,
    causticOn: u32,
    causticMax: vec3f,
    photonCount: u32,
`;

export const CAUSTIC_WGSL = /* wgsl */ `
const CAUSTIC_RES: u32 = ${CAUSTIC_RES}u;
const CAUSTIC_MAX_SHEETS: u32 = ${CAUSTIC_MAX_SHEETS}u;
const CAUSTIC_FIX: f32 = 256.0;

@group(0) @binding(7) var<storage, read_write> causticGrid: array<atomic<u32>>;

// Sheet coordinates (-1..1 across each half-axis) of a point on the sheet
fn sheet_ab(s: SheetRect, p: vec3f) -> vec2f {
    let d = p - s.center;
    return vec2f(dot(d, s.halfU) / dot(s.halfU, s.halfU), dot(d, s.halfV) / dot(s.halfV, s.halfV));
}

// Extra sun light (irradiance, already scaled by sun colour and strength) on a sheet from glass caustics
fn caustic_irradiance(sheetIdx: u32, pos: vec3f) -> vec3f {
    if (uniforms.causticOn == 0u || sheetIdx >= CAUSTIC_MAX_SHEETS) {
        return vec3f(0.0);
    }
    let s = sheets[sheetIdx];
    let ab = sheet_ab(s, pos);
    let fx = (ab.x * 0.5 + 0.5) * f32(CAUSTIC_RES) - 0.5;
    let fy = (ab.y * 0.5 + 0.5) * f32(CAUSTIC_RES) - 0.5;
    let ix0 = i32(floor(fx)) - 1;
    let iy0 = i32(floor(fy)) - 1;

    // Soft tent over a 4 x 4 block of cells (2 cells wide each way), only cells inside the sheet
    var sum = vec3f(0.0);
    var wsum = 0.0;
    for (var j = 0; j < 4; j += 1) {
        for (var i = 0; i < 4; i += 1) {
            let cx = ix0 + i;
            let cy = iy0 + j;
            if (cx < 0 || cy < 0 || cx >= i32(CAUSTIC_RES) || cy >= i32(CAUSTIC_RES)) {
                continue;
            }
            let w = max(0.0, 1.0 - abs(f32(cx) - fx) * 0.5) * max(0.0, 1.0 - abs(f32(cy) - fy) * 0.5);
            let base = ((sheetIdx * CAUSTIC_RES + u32(cy)) * CAUSTIC_RES + u32(cx)) * 3u;
            let c = vec3f(
                f32(atomicLoad(&causticGrid[base])),
                f32(atomicLoad(&causticGrid[base + 1u])),
                f32(atomicLoad(&causticGrid[base + 2u]))
            );
            sum += c * w;
            wsum += w;
        }
    }
    if (wsum <= 0.0) {
        return vec3f(0.0);
    }
    let photonsSoFar = f32(max(uniforms.frameIndex, 1u)) * f32(uniforms.photonCount);
    let R = 0.5 * length(uniforms.causticMax - uniforms.causticMin);
    let cellArea = 4.0 * length(cross(s.halfU, s.halfV)) / f32(CAUSTIC_RES * CAUSTIC_RES);
    // photons in a cell -> light: each photon carries (sun strength x emission disc area / photons shot)
    let perCell = sum / wsum / CAUSTIC_FIX;
    return uniforms.sunColor * uniforms.sunStrength * (PI * R * R) * perCell / (photonsSoFar * max(cellArea, 1e-9));
}

// Shoots photons from the sun at the glass box and counts the ones that land on a sheet after glass
@compute @workgroup_size(64, 1, 1)
fn cs_photons(@builtin(global_invocation_id) gid: vec3u) {
    if (gid.x >= uniforms.photonCount || uniforms.causticOn == 0u) {
        return;
    }
    var rngState = pcg_hash(gid.x ^ pcg_hash(uniforms.frameIndex * 2654435761u + 12345u));

    let centre = 0.5 * (uniforms.causticMin + uniforms.causticMax);
    let R = 0.5 * length(uniforms.causticMax - uniforms.causticMin);
    var t1: vec3f;
    var t2: vec3f;
    build_orthonormal_basis(uniforms.sunDir, &t1, &t2);
    let disc = sample_unit_disk(&rngState) * R;
    let soft = sample_unit_disk(&rngState) * uniforms.sunSoftness;
    let toSun = normalize(uniforms.sunDir + t1 * soft.x + t2 * soft.y);

    // Start far out, so a sheet between the sun and the glass shades it
    var ray: Ray;
    ray.origin = centre + toSun * (R * 2.0 + 20.0) + t1 * disc.x + t2 * disc.y;
    ray.dir = -toSun;

    var through = false;
    var power = vec3f(1.0);

    for (var seg = 0u; seg < 8u; seg += 1u) {
        let hit = trace_bvh(ray);
        if (!hit.hit) {
            return;
        }

        if ((hit.primitiveIdx & SHEET_FLAG) != 0u) {
            let si = hit.primitiveIdx & 0x7fffffffu;
            if (!through || si >= CAUSTIC_MAX_SHEETS) {
                return;
            }
            let ab = sheet_ab(sheets[si], hit.pos);
            let cx = min(u32(clamp(ab.x * 0.5 + 0.5, 0.0, 0.9999) * f32(CAUSTIC_RES)), CAUSTIC_RES - 1u);
            let cy = min(u32(clamp(ab.y * 0.5 + 0.5, 0.0, 0.9999) * f32(CAUSTIC_RES)), CAUSTIC_RES - 1u);
            let base = ((si * CAUSTIC_RES + cy) * CAUSTIC_RES + cx) * 3u;
            atomicAdd(&causticGrid[base], u32(power.r * CAUSTIC_FIX + 0.5));
            atomicAdd(&causticGrid[base + 1u], u32(power.g * CAUSTIC_FIX + 0.5));
            atomicAdd(&causticGrid[base + 2u], u32(power.b * CAUSTIC_FIX + 0.5));
            return;
        }

        let cap = capsules[hit.primitiveIdx];
        if (cap.materialType != MAT_DIELECTRIC) {
            return;
        }
        through = true;

        // Same bend / reflect / tint rules as the camera rays
        let shadingNormal = select(-hit.normal, hit.normal, hit.frontFace);
        let ior = select(cap.ior, 1.45, cap.ior <= 0.0);
        let eta = select(ior, 1.0 / ior, hit.frontFace);
        if (!hit.frontFace) {
            let absorption = (vec3f(1.0) - clamp(cap.color, vec3f(0.01), vec3f(1.0))) * 1.8;
            power *= exp(-absorption * hit.t);
        }
        let cosThetaI = min(dot(-ray.dir, shadingNormal), 1.0);
        let sin2ThetaT = eta * eta * max(0.0, 1.0 - cosThetaI * cosThetaI);
        let F = fresnel_dielectric(cosThetaI, eta);
        if (sin2ThetaT > 1.0 || rand_f32(&rngState) < F) {
            ray.dir = reflect(ray.dir, shadingNormal);
            ray.origin = hit.pos + shadingNormal * (EPSILON * 2.0);
        } else {
            let cosThetaT = sqrt(max(0.0, 1.0 - sin2ThetaT));
            ray.dir = normalize(eta * ray.dir + (eta * cosThetaI - cosThetaT) * shadingNormal);
            ray.origin = hit.pos - shadingNormal * (EPSILON * 2.0);
            power *= mix(vec3f(1.0), cap.color, 0.15);
        }
    }
}
`;
