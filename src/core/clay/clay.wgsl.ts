// ============================================================================
// clay.wgsl.ts — High-Performance Tile-Culled 3D Clay Engine (WebGPU)
// ============================================================================

export const CLAY_WGSL_SHADER = `// ============================================================================
// clay.wgsl — High-Performance Tile-Culled 3D Clay Engine (WebGPU + Rust wgpu)
// ============================================================================

const TILE_SIZE: u32 = 16u;
const MAX_TILE_CAPSULES: u32 = 127u; // Stride = 128 u32s per tile (slot 0 = count, 1..127 = indices)
const TILE_STRIDE: u32 = 128u;
const MAX_STEPS: i32 = 80;
const SURF_DIST: f32 = 0.002;

// 256-byte aligned Uniform Buffer (16 x vec4<f32>)
struct Uniforms {
    inv_view_proj: mat4x4<f32>,   // Offset 0   (64B): Clip-to-World matrix
    view_proj: mat4x4<f32>,       // Offset 64  (64B): World-to-Clip matrix
    cam_pos_time: vec4<f32>,      // Offset 128 (16B): xyz = camera world pos, w = time (s)
    bounding_sphere: vec4<f32>,   // Offset 144 (16B): xyz = center, w = radius
    screen_params: vec4<f32>,     // Offset 160 (16B): x = width, y = height, z = 1/w, w = 1/h
    clay_params: vec4<f32>,       // Offset 176 (16B): x = k, y = 1/k, z = ground_y, w = debug_tiles
    tile_info: vec4<u32>,         // Offset 192 (16B): x = capsule_count, y = tiles_x, z = tiles_y, w = pad
    light_dir_pad: vec4<f32>,     // Offset 208 (16B): xyz = normalized light dir, w = pad
};

// 48-byte aligned Precomputed Capsule (3 x vec4<f32>)
struct Capsule {
    p0_radius: vec4<f32>,         // xyz = start point A, w = radius r
    p1_ba_inv: vec4<f32>,         // xyz = B - A (ba), w = 1.0 / max(dot(ba, ba), 1e-6)
    color_op: vec4<f32>,          // xyz = RGB pigment, w = op (0.0 = smin fusion, 1.0 = ssub carve)
};

struct ClaySample {
    dist: f32,
    color: vec3<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> capsules: array<Capsule>;
@group(0) @binding(2) var<storage, read_write> tile_lists: array<u32>;

// Shared memory cache for cooperative 64-capsule batch loading in Pass 1
var<workgroup> wg_p0_r: array<vec4<f32>, 64>;
var<workgroup> wg_ba_inv: array<vec4<f32>, 64>;

// ============================================================================
// HELPER: Unproject UV [0, 1] (top-left origin) to World Ray Direction
// ============================================================================
fn get_ray_dir(uv: vec2<f32>) -> vec3<f32> {
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let clip = vec4<f32>(ndc, 1.0, 1.0);
    let world_h = u.inv_view_proj * clip;
    let world_pt = world_h.xyz / world_h.w;
    return normalize(world_pt - u.cam_pos_time.xyz);
}

// ============================================================================
// PASS 1: 16x16 TILE CULLING COMPUTE SHADER
// ============================================================================
@compute @workgroup_size(8, 8, 1)
fn cs_cull_tiles(
    @builtin(global_invocation_id) gid: vec3<u32>,
    @builtin(local_invocation_index) lid: u32
) {
    let tile_x = gid.x;
    let tile_y = gid.y;
    let tiles_x = u.tile_info.y;
    let tiles_y = u.tile_info.z;
    let in_bounds = (tile_x < tiles_x) && (tile_y < tiles_y);

    let tile_idx = tile_y * tiles_x + tile_x;
    let tile_base = tile_idx * TILE_STRIDE;

    // Construct the tile's center ray and bounding cone tangent in World Space
    let tile_center_px = (vec2<f32>(f32(tile_x), f32(tile_y)) + vec2<f32>(0.5)) * f32(TILE_SIZE);
    let uv_center = clamp(tile_center_px * u.screen_params.zw, vec2<f32>(0.0), vec2<f32>(1.0));
    let uv_corner = (vec2<f32>(f32(tile_x), f32(tile_y)) * f32(TILE_SIZE)) * u.screen_params.zw;

    let ro = u.cam_pos_time.xyz;
    let rd = get_ray_dir(uv_center);
    let rd_corner = get_ray_dir(uv_corner);
    // Cosine between tile center ray and tile corner ray gives exact cone aperture
    let cos_cone = clamp(dot(rd, rd_corner), 0.5, 1.0);
    let sin_cone = sqrt(max(0.0, 1.0 - cos_cone * cos_cone));
    let tan_cone = sin_cone / cos_cone;

    // Expand culling radius by smooth-blending factor k + shadow/AO tap margin
    let cull_pad = u.clay_params.x + 0.22;
    let num_capsules = u.tile_info.x;
    var count: u32 = 0u;

    // Process capsules in cooperative workgroup batches of 64 to save bandwidth
    let num_batches = (num_capsules + 63u) / 64u;
    for (var b: u32 = 0u; b < num_batches; b = b + 1u) {
        let cap_idx = b * 64u + lid;
        if (cap_idx < num_capsules) {
            wg_p0_r[lid] = capsules[cap_idx].p0_radius;
            wg_ba_inv[lid] = capsules[cap_idx].p1_ba_inv;
        }
        workgroupBarrier();

        if (in_bounds) {
            let batch_limit = min(64u, num_capsules - b * 64u);
            for (var i: u32 = 0u; i < batch_limit; i = i + 1u) {
                let p0_r = wg_p0_r[i];
                let ba_inv = wg_ba_inv[i];

                // Fast 3D Ray-to-Segment closest approach in World Space
                let oa = p0_r.xyz - ro;
                let ba = ba_inv.xyz;

                // Project oa and ba onto the plane perpendicular to tile ray rd
                let oa_dot_d = dot(oa, rd);
                let ba_dot_d = dot(ba, rd);
                let oa_perp = oa - rd * oa_dot_d;
                let ba_perp = ba - rd * ba_dot_d;

                let denom = max(dot(ba_perp, ba_perp), 1e-6);
                let h = clamp(-dot(oa_perp, ba_perp) / denom, 0.0, 1.0);

                // Closest point on capsule axis & corresponding depth t along tile ray
                let closest_vec = oa + ba * h;
                let t = max(0.0, dot(closest_vec, rd));
                let dist_sq = dot(closest_vec - rd * t, closest_vec - rd * t);

                // Effective radius at depth t includes capsule radius + blend pad + tile cone radius (with safety margin)
                let r_eff = p0_r.w + cull_pad + (t + p0_r.w) * (tan_cone * 1.35 + 0.04);
                if (dist_sq <= r_eff * r_eff && count < MAX_TILE_CAPSULES) {
                    count = count + 1u;
                    tile_lists[tile_base + count] = b * 64u + i;
                }
            }
        }
        workgroupBarrier();
    }

    if (in_bounds) {
        tile_lists[tile_base] = count;
    }
}

// ============================================================================
// MATHEMATICAL OPERATORS & ZERO-DIVISION DISTANCE QUERIES
// ============================================================================

// Zero-division capsule SDF using precalculated ba = b - a and w = 1.0 / dot(ba, ba)
fn sd_capsule_fast(p: vec3<f32>, p0_r: vec4<f32>, ba_inv: vec4<f32>) -> f32 {
    let pa = p - p0_r.xyz;
    let h = clamp(dot(pa, ba_inv.xyz) * ba_inv.w, 0.0, 1.0);
    return length(pa - ba_inv.xyz * h) - p0_r.w;
}

// Division-free polynomial smooth minimum (fusion)
fn smin_fast(a: f32, b: f32, k: f32, inv_k: f32) -> f32 {
    let h = max(k - abs(a - b), 0.0) * inv_k;
    return min(a, b) - h * h * k * 0.25;
}

// Division-free polynomial smooth subtraction (carve)
fn ssub_fast(d_clay: f32, d_carve: f32, k: f32, inv_k: f32) -> f32 {
    let h = clamp(0.5 - 0.5 * (d_clay + d_carve) * inv_k, 0.0, 1.0);
    return mix(d_clay, -d_carve, h) + k * h * (1.0 - h);
}

// Color-blended polynomial smooth minimum
fn smin_color(a: ClaySample, b: ClaySample, k: f32, inv_k: f32) -> ClaySample {
    let h = clamp(0.5 + 0.5 * (b.dist - a.dist) * inv_k, 0.0, 1.0);
    let d = mix(b.dist, a.dist, h) - k * h * (1.0 - h);
    let col = mix(b.color, a.color, h);
    return ClaySample(d, col);
}

// Color-blended smooth subtraction
fn ssub_color(clay: ClaySample, carve: ClaySample, k: f32, inv_k: f32) -> ClaySample {
    let h = clamp(0.5 - 0.5 * (clay.dist + carve.dist) * inv_k, 0.0, 1.0);
    let d = mix(clay.dist, -carve.dist, h) + k * h * (1.0 - h);
    let col = mix(clay.color, carve.color, h * 0.35);
    return ClaySample(d, col);
}

// Evaluate distance ONLY for capsules assigned to the current 16x16 tile
fn map_tile_dist(p: vec3<f32>, tile_base: u32, tile_count: u32) -> f32 {
    let k = u.clay_params.x;
    let inv_k = u.clay_params.y;
    var res: f32 = 1e5;

    for (var i: u32 = 0u; i < tile_count; i = i + 1u) {
        let cap_idx = tile_lists[tile_base + 1u + i];
        let cap = capsules[cap_idx];
        let d = sd_capsule_fast(p, cap.p0_radius, cap.p1_ba_inv);
        if (cap.color_op.w < 0.5) {
            res = smin_fast(res, d, k, inv_k);
        } else {
            res = ssub_fast(res, d, k, inv_k);
        }
    }
    return res;
}

// Evaluate blended pigment color ONLY once at surface intersection
fn map_tile_color(p: vec3<f32>, tile_base: u32, tile_count: u32) -> vec3<f32> {
    let k = u.clay_params.x;
    let inv_k = u.clay_params.y;
    var acc = ClaySample(1e5, vec3<f32>(0.85, 0.45, 0.35));

    for (var i: u32 = 0u; i < tile_count; i = i + 1u) {
        let cap_idx = tile_lists[tile_base + 1u + i];
        let cap = capsules[cap_idx];
        let d = sd_capsule_fast(p, cap.p0_radius, cap.p1_ba_inv);
        let sample = ClaySample(d, cap.color_op.xyz);
        if (cap.color_op.w < 0.5) {
            acc = smin_color(acc, sample, k, inv_k);
        } else {
            acc = ssub_color(acc, sample, k, inv_k);
        }
    }
    return acc.color;
}

// Analytic 4-tap tetrahedral surface normals
fn calc_normal(p: vec3<f32>, tile_base: u32, tile_count: u32) -> vec3<f32> {
    let e = vec2<f32>(0.0018, -0.0018);
    return normalize(
        e.xyy * map_tile_dist(p + e.xyy, tile_base, tile_count) +
        e.yyx * map_tile_dist(p + e.yyx, tile_base, tile_count) +
        e.yxy * map_tile_dist(p + e.yxy, tile_base, tile_count) +
        e.xxx * map_tile_dist(p + e.xxx, tile_base, tile_count)
    );
}

// Two-tap contact ambient occlusion suitable for mobile GPU budgets
fn calc_contact_ao(p: vec3<f32>, n: vec3<f32>, tile_base: u32, tile_count: u32) -> f32 {
    let h1 = 0.055;
    let h2 = 0.15;
    let d1 = map_tile_dist(p + n * h1, tile_base, tile_count);
    let d2 = map_tile_dist(p + n * h2, tile_base, tile_count);
    let occ = max(0.0, h1 - d1) * 3.8 + max(0.0, h2 - d2) * 1.6;
    return clamp(1.0 - occ, 0.15, 1.0);
}

// Single-tap soft shadow approximation
fn calc_single_tap_shadow(p: vec3<f32>, n: vec3<f32>, l: vec3<f32>, tile_base: u32, tile_count: u32) -> f32 {
    let tap_h = 0.16;
    let d = map_tile_dist(p + n * 0.012 + l * tap_h, tile_base, tile_count);
    return clamp(0.28 + 0.72 * smoothstep(-0.03, tap_h * 0.85, d), 0.25, 1.0);
}

// Analytical Ray-Sphere intersection for global bounding volume acceleration
fn intersect_sphere(ro: vec3<f32>, rd: vec3<f32>, sph: vec4<f32>) -> vec2<f32> {
    let oc = ro - sph.xyz;
    let b = dot(oc, rd);
    let c = dot(oc, oc) - sph.w * sph.w;
    let h = b * b - c;
    if (h < 0.0) {
        return vec2<f32>(1.0, -1.0); // Ray missed sphere
    }
    let s = sqrt(h);
    return vec2<f32>(-b - s, -b + s);
}

// ============================================================================
// PASS 2: FULLSCREEN VERTEX & TILE-CULLED RAYMARCHING FRAGMENT SHADER
// ============================================================================
struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    // Fullscreen triangle covering [-1, 1] clip space without vertex buffers
    let x = f32((vid << 1u) & 2u);
    let y = f32(vid & 2u);
    var out: VsOut;
    out.pos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    out.uv = vec2<f32>(x, y);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let ro = u.cam_pos_time.xyz;
    let rd = get_ray_dir(in.uv);
    let L = u.light_dir_pad.xyz;
    let ground_y = u.clay_params.z;

    // Locate the 16x16 tile assigned to this pixel
    let px = u32(in.pos.x);
    let py = u32(in.pos.y);
    let tile_x = min(px / TILE_SIZE, u.tile_info.y - 1u);
    let tile_y = min(py / TILE_SIZE, u.tile_info.z - 1u);
    let tile_base = (tile_y * u.tile_info.y + tile_x) * TILE_STRIDE;
    let tile_count = tile_lists[tile_base];

    // Analytical ground plane intersection
    var t_ground: f32 = 60.0;
    var hit_ground: bool = false;
    if (rd.y < -1e-4) {
        let tg = (ground_y - ro.y) / rd.y;
        if (tg > 0.0 && tg < 60.0) {
            t_ground = tg;
            hit_ground = true;
        }
    }

    // Studio backdrop gradient
    var col = mix(vec3<f32>(0.13, 0.14, 0.18), vec3<f32>(0.06, 0.07, 0.09), clamp(in.uv.y, 0.0, 1.0));

    // Analytical bounding sphere intersection test
    let t_sph = intersect_sphere(ro, rd, u.bounding_sphere);
    var hit_clay = false;
    var t = max(0.0, t_sph.x);

    // Only raymarch if: (1) local tile has capsules AND (2) ray hits global bounding sphere
    if (tile_count > 0u && t_sph.x <= t_sph.y && t_sph.y > 0.0) {
        let t_max = min(t_sph.y, t_ground);
        if (t < t_max) {
            for (var step: i32 = 0; step < MAX_STEPS; step = step + 1) {
                let p = ro + rd * t;
                let d = map_tile_dist(p, tile_base, tile_count);
                if (d < SURF_DIST) {
                    hit_clay = true;
                    break;
                }
                // Relaxed step to avoid punching holes through smin creases
                t = t + max(d * 0.94, 0.0012);
                if (t >= t_max) {
                    break;
                }
            }
            // Close crevice singularities: if very close at max steps, accept hit
            if (!hit_clay && t < t_max) {
                let p_end = ro + rd * t;
                if (map_tile_dist(p_end, tile_base, tile_count) < 0.012) {
                    hit_clay = true;
                }
            }
        }
    }

    if (hit_clay) {
        let p = ro + rd * t;
        let N = calc_normal(p, tile_base, tile_count);
        let V = -rd;
        let H = normalize(L + V);

        let albedo = map_tile_color(p, tile_base, tile_count);
        let ao = calc_contact_ao(p, N, tile_base, tile_count);
        let shadow = calc_single_tap_shadow(p, N, L, tile_base, tile_count);

        // Matte tactile clay lighting: wrapped diffuse + subsurface warmth + soft rim + studio spec
        let ndotl = max(dot(N, L), 0.0);
        let wrap_diff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
        let sss = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 2.5) * 0.22;
        let spec = pow(max(dot(N, H), 0.0), 24.0) * 0.14 * shadow;
        let rim = pow(1.0 - max(dot(N, V), 0.0), 3.5) * 0.16;
        let hemi = mix(vec3<f32>(0.22, 0.20, 0.26), vec3<f32>(0.95, 0.92, 0.88), N.y * 0.5 + 0.5);

        let direct = albedo * (wrap_diff * shadow * 0.82 + sss);
        let ambient = albedo * hemi * 0.32 * ao;
        col = direct + ambient + vec3<f32>(spec + rim * ao);
    } else if (hit_ground) {
        let p_g = ro + rd * t_ground;
        // Studio turntable grid (analytical derivative to satisfy WebGPU uniform control flow)
        let grid_uv = p_g.xz * 2.0;
        let grid_deriv = vec2<f32>(max(0.002, t_ground * 0.004));
        let grid_line = abs(fract(grid_uv - 0.5) - 0.5) / max(grid_deriv, vec2<f32>(1e-4));
        let line_alpha = 1.0 - min(min(grid_line.x, grid_line.y), 1.0);
        let dist_fade = exp(-0.06 * t_ground * t_ground);

        var ground_sh = 1.0;
        if (tile_count > 0u) {
            let d_occ = map_tile_dist(p_g + vec3<f32>(0.0, 0.08, 0.0), tile_base, tile_count);
            ground_sh = clamp(0.35 + 0.65 * smoothstep(-0.05, 0.28, d_occ), 0.3, 1.0);
        }
        let base_floor = mix(vec3<f32>(0.11, 0.12, 0.15), vec3<f32>(0.18, 0.20, 0.25), line_alpha * 0.45);
        col = mix(col, base_floor * ground_sh, dist_fade);
    }

    // Optional Tile Culling Heatmap Overlay (clay_params.w > 0.5)
    if (u.clay_params.w > 0.5) {
        let heat = clamp(f32(tile_count) / 8.0, 0.0, 1.0);
        let heat_col = mix(
            vec3<f32>(0.0, 0.25, 0.8),
            vec3<f32>(1.0, 0.15, 0.05),
            heat
        );
        let border = (px % TILE_SIZE == 0u) || (py % TILE_SIZE == 0u);
        if (tile_count > 0u) {
            col = mix(col, heat_col, 0.38);
        }
        if (border) {
            col = mix(col, vec3<f32>(1.0, 1.0, 1.0), 0.12);
        }
    }

    // ACES filmic tone mapping & gamma correction
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d_tm = 0.59;
    let e_tm = 0.14;
    col = clamp((col * (a * col + b)) / (col * (c * col + d_tm) + e_tm), vec3<f32>(0.0), vec3<f32>(1.0));
    col = pow(col, vec3<f32>(1.0 / 2.2));

    return vec4<f32>(col, 1.0);
}
`;
