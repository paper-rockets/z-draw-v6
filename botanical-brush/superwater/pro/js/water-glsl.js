// Core water maths as plain GLSL chunks (portable to Godot's shader language / Unity HLSL).
// Nothing here knows about Three.js objects: only uniforms and textures.
//   TERRAIN_GLSL  ground height + distance to the shoreline, from the baked terrain map
//   SHORE_GLSL    waves that roll in, break and wash up the beach (height, foam, swash)
//   NOISE_GLSL    small value noise
// Rule from Super Water: loops use a count the shader compiler cannot know (uTime<-1e9?0:N), and
// each heavy function is called from ONE place, so Windows' compiler does not copy it many times.

// Phone-safe hash (Pro sets SAFE_HASH): the classic fract(sin(big)) hash needs sin() of huge numbers,
// which phone GPUs work out roughly, so it shows as hard blocks and straight lines there.
// This one (sine-free, small numbers only) gives the same answer on every device. (The first phone
// fix mixed whole-number bits: right on phones too, but it made Windows' shader translator take
// ~3 s longer before the first picture.)
// Public hash12-style formula by David Hoskins (Hash without Sine); see THIRD_PARTY_NOTICES.md.
export const SAFE_HASH_GLSL = /* glsl */`
#if defined(SAFE_HASH) && !defined(SAFE_HASH_FN)
#define SAFE_HASH_FN
float safeHash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx)*0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y)*p3.z);
}
#endif`;

export const NOISE_GLSL = /* glsl */`${SAFE_HASH_GLSL}
#ifdef SAFE_HASH
float wHash(vec2 p){ return safeHash(p); }
#else
float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
#endif
float wNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
}`;

export const TERRAIN_GLSL = /* glsl */`
uniform sampler2D tTerrain; uniform float uMapSize;
// x = ground height (m), y = distance to the shoreline (m, + in water, - on land)
// SMOOTH_SHORE (Pro): y = the map's smoothed distance (alpha), so shore wave crests are round out
// at sea instead of cornered; Toon keeps the true distance
#ifdef SMOOTH_SHORE
#define TER_SWZ xw
#define TER_SWZ3 xwz
#else
#define TER_SWZ xy
#define TER_SWZ3 xyz
#endif
vec2 terrainAt(vec2 p){
  vec2 uv = p/uMapSize + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec2(-60.0, 1000.0);
  vec2 t = texture2D(tTerrain, uv).TER_SWZ;
  // beyond the edge of the map the sea is just deep: blend there over the last 5 %
  float edge = smoothstep(0.45, 0.5, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  return mix(t, vec2(-60.0, 1000.0), edge);
}
// same plus z = flood height (how high the sea must rise to reach this spot from the open sea)
vec3 terrainAt3(vec2 p){
  vec2 uv = p/uMapSize + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(-60.0, 1000.0, -60.0);
  vec3 t = texture2D(tTerrain, uv).TER_SWZ3;
  float edge = smoothstep(0.45, 0.5, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  return mix(t, vec3(-60.0, 1000.0, -60.0), edge);
}`;

// Shore waves. Crests travel toward the shore (phase grows with distance from the shore, like a
// wave slowing down in shallow water: arrival time ~ sqrt(distance)), get taller as the water gets
// shallow, break into foam, then run up the sand and slide back.
export const SHORE_GLSL = /* glsl */`
uniform float uShoreAmp, uShorePeriod, uShoreFoam;
// phase (in waves) at a point; whole numbers = a crest
float shorePhase(vec2 p, float sd, float t){
  float wob = (wNoise(p*0.012) - 0.5)*1.4 + (wNoise(p*0.045 + 7.0) - 0.5)*0.35;
  return t/uShorePeriod + 0.31*sqrt(max(sd, 0.0) + 1.0) + wob;
}
// in the water: x = height (m), y = foam 0..1
vec2 shoreWave(vec2 p, vec2 ter, float t){
  float sd = ter.y, d = max(-ter.x, 0.0);
  if (sd > 95.0 || sd < -1.0 || uShoreAmp <= 0.0) return vec2(0.0);
  float ph = shorePhase(p, sd, t), f = fract(ph);
  // steep front on the shore side (f near 1), long gentle back (f near 0)
  float shape = max(exp(-f*4.5), pow(smoothstep(0.78, 1.0, f), 2.0));
#ifdef SMOOTH_SHORE
  // Pro: shore waves only rise in the last ~40 m before the beach (out further they showed from above
  // as thin rings all round the island), and only in short sections with real gaps between them
  float env = smoothstep(40.0, 15.0, sd);
  float secs = smoothstep(0.38, 0.62, wNoise(p*0.055 + vec2(ph*0.37, -ph*0.23)));
  const float secMin = 0.0;
#else
  float env = smoothstep(95.0, 45.0, sd);
#endif
  float sets = 0.45 + 0.55*wNoise(p*0.011 + vec2(t*0.021, -t*0.013));
  float shoal = clamp(pow(4.0/max(d, 0.8), 0.35), 1.0, 1.8) * mix(0.45, 1.0, smoothstep(0.2, 1.4, d));
  // the crests come in sections ~20-40 m long that rise and fade as they travel (never one long ring)
#ifndef SMOOTH_SHORE
  float secs = smoothstep(0.28, 0.62, wNoise(p*0.03 + vec2(ph*0.29, -ph*0.19)));
  const float secMin = 0.12;
#endif
  float A = uShoreAmp*env*sets*shoal*mix(secMin, 1.0, secs);
  float h = A*(shape - 0.18);
  // deeper than every foam part below reaches (lip 5.6B, surf 4B+0.1, old foam 7.3B, edge 0.7 m):
  // the foam is exactly 0 there, so skip its ten noise lookups (same picture, less work)
  float B = max(uShoreAmp, 0.3);
  if (d >= max(7.3*B, 0.7)) return vec2(h, 0.0);
  // foam: the curling lip, the white water left behind it, a light froth over the surf zone
  // each crest breaks in pieces, not as one line: a noise along the shore switches parts on
  float pieces = smoothstep(0.25, 0.7, wNoise(p*0.07 + vec2(floor(ph + 0.5)*3.7, 0.0)));   // changes between crests, not on one
#ifdef SMOOTH_SHORE
  // Pro: real gaps between the breaking pieces (a faint lip everywhere read as one long line round
  // the island), and the foam at the water's edge comes and goes in stretches, new ones every wave
  float pMin = 0.0, tMin = 0.08, edgeGap = smoothstep(0.3, 0.62, wNoise(p*0.035 + vec2(floor(ph)*1.7, 3.0)));
#else
  float pMin = 0.35, tMin = 0.3, edgeGap = 1.0;
#endif
  // how much white water each part of the crest leaves: thick in places, torn to threads in others
  float thick = wNoise(p*0.045 + vec2(floor(ph)*2.3, 1.7))*0.7 + wNoise(p*0.16 - t*0.03)*0.3;
  // waves break where the water gets about as shallow as they are tall, so the surf zone follows
  // the wave size and the sea floor: wide on a gentle shelf, a narrow band at a steep shore
  float surf =smoothstep(4.0*B + 0.1, 0.9*B, d)*env;
  // the lip: a wide torn band, fading on both sides of the crest (c = waves from the crest,
  // - on the shore side); the crest line is pushed back and forth by noise so its edge is ragged
  float c = (f > 0.5 ? f - 1.0 : f) - (wNoise(p*0.5 + floor(ph + 0.5)*1.3) - 0.5)*0.07 - (wNoise(p*1.7) - 0.5)*0.03;
  float lip = (c < 0.0 ? smoothstep(-0.24, -0.01, c) : exp(-c*14.0))*smoothstep(5.6*B, 1.8*B, d)*env*sets*mix(pMin, 1.0, pieces)*1.3;
  float trail = exp(-f*mix(5.0, 2.2, thick))*surf*mix(tMin, 1.0, pieces)*mix(0.55, 1.15, thick);
  // old foam: a thin net left by earlier waves, lasting the whole wave and reaching further out
  float old = exp(-f*1.2)*smoothstep(7.3*B, 1.35*B, d)*env*0.42*smoothstep(0.25, 0.65, wNoise(p*0.08 + vec2(floor(ph)*1.9, 4.0)));
  float froth = surf*0.22*smoothstep(0.35, 0.8, wNoise(p*0.25 + t*0.04));
  float edge = smoothstep(0.7, 0.0, d)*0.4*wNoise(p*0.3 - t*0.1)*edgeGap;
  float foam = clamp(max(lip, max(trail*0.85 + froth, old))*mix(secMin*1.25, 1.0, secs) + edge, 0.0, 0.85)*uShoreFoam;
  return vec2(h, foam);
}
// how far up the wash has run (0..1) at wave phase u: rushes up fast (first 30 % of the wave),
// slides back slower, then dry until the next one
float swashRun(float u){ return u < 0.3 ? sin(u/0.3*1.5708) : max(cos((u - 0.3)/0.55*1.5708), 0.0); }
// The wash on the sand, for ANY shore: it climbs to a HEIGHT (set by the wave size), so on a flat beach
// it runs far and on a steep one only a little, with nothing to tune per beach.
// ter = (ground height, shore distance, flood height), g = ground slope (rise per metre in x and z).
// x = covered by the wash sheet 0..1, y = foam on the sheet, z = wet sand 0..1, w = old high-water lines
vec4 shoreSwashH(vec2 p, vec3 ter, vec2 g, float t){
  float sd = ter.y;
  // (down to 8 m below the waterline: sand the sea uncovers in a trough is still under the wash)
  // (sea side: as far out as a trough can uncover sand on a flat shelf, faded out so there is no line)
  if (sd > 40.0 || sd < -150.0 || uShoreAmp <= 0.0) return vec4(0.0);
  float y = max(ter.x, ter.z);                       // ground, or the crest the water must get over to reach it
#ifdef SMOOTH_SHORE
  // in a hollow behind a crest (flood height above the ground) the floor is flat, so a wave that got
  // over the crest flooded the whole hollow at once (a big sheet with a hard edge): there the water
  // spreads as if the ground still rose gently
  float slope = max(length(g), 0.01 + 0.05*smoothstep(0.0, 0.15, ter.z - ter.x));
#else
  float slope = max(length(g), 0.01);
#endif
  float ph = shorePhase(p, 0.0, t), u = fract(ph), r = swashRun(u);
  float sets = 0.45 + 0.55*wNoise(p*0.011 + vec2(t*0.021, -t*0.013));
  float top = 0.15 + 0.7*uShoreAmp;                  // metres above the sea the biggest wash reaches
  // the front runs up in pointed tongues (the lower of two noises has sharp tips), new ones every wave
  float tongue = min(wNoise(p*0.06 + vec2(floor(ph)*5.31, 2.0)), wNoise(p*0.1 + vec2(-3.7, floor(ph)*2.9)));
  // only some sections of each wave run high up the sand (same sections as the waves in the water)
  float secs = smoothstep(0.28, 0.62, wNoise(p*0.03 + vec2(ph*0.29, -ph*0.19)));
  float frontH = top*sets*r*mix(0.45, 1.3, smoothstep(0.1, 0.7, tongue))*mix(0.3, 1.0, secs);
  // metres from the front along the ground (+ = seaward, under the water), front slightly wobbly
  float behind = (frontH - y)/slope + (wNoise(p*0.3 + t*0.2) - 0.5)*0.6;
  float inReach = 1.0;
#ifdef SMOOTH_SHORE
  // and no wave runs further inland than ~10-30 m (more with bigger waves), ragged so it is no line
  float reach = (8.0 + 14.0*uShoreAmp)*(0.6 + 0.8*wNoise(p*0.05 + 13.0));
  inReach = smoothstep(-reach, -reach*0.6, sd);
#endif
  float cover = smoothstep(-0.3, 0.5, behind)*smoothstep(40.0, 25.0, sd)*inReach;
  // foam: a thin bright line at the front, and a lacy net over the whole sheet (thicker near the
  // front) that rides up with the water and drains back with it
  float moving = smoothstep(0.0, 0.05, u)*(1.0 - smoothstep(0.65, 0.9, u));
  float edgeLine = smoothstep(-0.25, 0.1, behind)*smoothstep(0.9, 0.2, behind)*moving*smoothstep(0.2, 0.5, wNoise(p*0.18 + vec2(t*0.1, 0.0)))*secs*inReach;
  float net = cover*mix(0.42, 0.7, exp(-max(behind, 0.0)/6.0))*smoothstep(0.0, 0.04, u)*(1.0 - smoothstep(0.5, 0.9, u));
  float foam = clamp(edgeLine*0.95 + net, 0.0, 1.0)*uShoreFoam;
  // wet sand: soaked up to where the biggest waves reach, drying out above (no hard edge)
  float wet = smoothstep(top*0.95*(0.7 + 0.6*wNoise(p*0.03) + 0.15*wNoise(p*0.12)), top*0.3, y);
#ifdef SMOOTH_SHORE
  wet *= smoothstep(-reach*1.6, -reach*0.9, sd);     // (a hollow far inland is not soaked as a whole)
#endif
  // old high-water lines: two thin wavy lines of darker sand and weed where big waves stopped
  float m1 = (y - top*(1.0 + 0.2*wNoise(p*0.04)))/slope, m2 = (y - top*(1.35 + 0.3*wNoise(p*0.03 + 5.0)))/slope;
  // (short broken pieces, not lines all round the island)
  float marks = (exp(-m1*m1*6.0)*smoothstep(0.5, 0.7, wNoise(p*0.045 + 3.0)) + exp(-m2*m2*8.0)*0.7*smoothstep(0.5, 0.7, wNoise(p*0.05 - 6.0)))
              *smoothstep(0.3, 0.6, wNoise(p*0.15 + 2.0));
  return vec4(cover, foam, wet, marks);
}
// older call (Toon page): works out the slope itself
vec3 shoreSwash(vec2 p, vec2 ter, float t){
  vec2 g = vec2(terrainAt(p + vec2(0.8, 0.0)).x - ter.x, terrainAt(p + vec2(0.0, 0.8)).x - ter.x)/0.8;
  return shoreSwashH(p, vec3(ter, ter.x), g, t).xyz;
}`;

// Foam picture lookup: soft bubbly cells; amount 0..1 eats into the picture from its brightest parts
export const FOAM_GLSL = /* glsl */`
uniform sampler2D tFoam;
float foamPattern(vec2 p, float amount){
  if (amount < 0.005) return 0.0;
  float a = texture2D(tFoam, p*0.11).r, b = texture2D(tFoam, p*0.37 + 0.3).r;
  float pat = a*0.75 + b*0.25;
  return smoothstep(1.0 - amount, 1.0 - amount + 0.16, pat)*min(amount*1.6, 1.0);
}
// Surf foam: same picture with soft edges and see-through, a thin milky film that only turns thick
// white in the middle of the densest patches
float foamSoftAlpha(float pat, float amount){
  float t0 = 1.0 - amount;
  float lace = smoothstep(t0 - 0.08, t0 + 0.3, pat);
  float core = smoothstep(t0 + 0.12, t0 + 0.5, pat);
  return lace*mix(0.35, 0.9, core)*min(amount*1.6, 1.0);
}
float foamPatternSoft(vec2 p, float amount){
  if (amount < 0.005) return 0.0;
  float a = texture2D(tFoam, p*0.11).r, b = texture2D(tFoam, p*0.37 + 0.3).r;
  return foamSoftAlpha(a*0.75 + b*0.25, amount);
}
// Surf foam combed into threads along dir (toward the open sea), like foam dragged back by the
// draining water: the big pattern is smeared over ~3 m along dir, the fine one stays sharp
float foamPatternStreak(vec2 p, vec2 dir, float amount){
  if (amount < 0.005) return 0.0;
  vec2 s = dir*1.1;
  float a = texture2D(tFoam, p*0.11).r*0.4 + texture2D(tFoam, (p + s)*0.11).r*0.3
          + texture2D(tFoam, (p + 2.0*s)*0.11).r*0.2 + texture2D(tFoam, (p + 3.0*s)*0.11).r*0.1;
  float b = texture2D(tFoam, p*0.37 + 0.3).r;
  return foamSoftAlpha(clamp(0.5 + (a*0.75 + b*0.25 - 0.5)*1.5, 0.0, 1.0), amount);
}`;
