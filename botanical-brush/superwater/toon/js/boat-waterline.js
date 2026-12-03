// Continuous local water contact from the loaded model's measured waterline.
// Exact profile for fragment depth; the vertex shader uses a cheaper measured envelope.
export const BOAT_WATERLINE_GLSL = /* glsl */`
vec3 boatWaterline(vec3 world){
  if (uShipHull.w < 0.5) return world;
    vec3 lp = (uShipInv*vec4(world, 1.0)).xyz;
    float f = (lp.z - uShipHull.x)/max(uShipHull.y - uShipHull.x, 0.001)*31.0;
    float fc = clamp(f, 0.0, 30.999); int i = int(fc);
    vec2 width = mix(uHullW[i], uHullW[i + 1], fract(fc));
    float margin = max(width.y*0.5, 0.15);
    float beyond = max(max(uShipHull.x - lp.z, lp.z - uShipHull.y), 0.0);
    float contact = (1.0 - smoothstep(width.y*0.9, width.y + margin, abs(lp.x)))
                  *(1.0 - smoothstep(0.0, margin, beyond));
    // Match water to the hull's tilted waterline. Crests cannot flood a deck or
    // troughs expose a hole. The transition is local; offshore waves keep their size.
    float up = uShipInv[1][1];
    if (abs(up) > 0.1) world.y -= lp.y/up*contact;
  return world;
}
`;
