// Lens depth of field, the shader part. ONE copy: Z Draw's post-processing engine and the standalone
// LensDOF.js both import these two strings, so a fix here reaches both.
//
// The code that includes them must already declare:
//   uniform sampler2D tDiffuse, tDepth;  uniform vec2 uResolution;  float rand(vec2);
// (tDepth is a depth texture, tDiffuse is the colour picture the blur reads.)

export const LENS_DOF_UNIFORMS_GLSL = /* glsl */ `
uniform float uFocusDistance;   // scene units, used when autofocus is off
uniform float uAperture;        // artistic blur amount, fraction of picture height
uniform bool  uDofAutofocus;    // focus on whatever is at the picture centre
uniform float uDofRange;        // scene units kept sharp around the focus (artistic)
uniform bool  uDofThinLens;     // true: real lens maths, false: artistic
uniform float uDofFocalLength;  // mm
uniform float uDofFNumber;      // f-stop
uniform int   uDofSamples;      // 4 to 64
uniform float uDofMaxRadius;    // biggest blur, fraction of picture height
uniform float uBokehGain;       // extra weight for bright spots
uniform float uBokehThreshold;  // how bright a spot must be
uniform float uBokehPower;      // how fast the boost grows
uniform float uNear;
uniform float uFar;
uniform sampler2D tDofLow;      // optional quarter-size blurred copy of tDiffuse
uniform bool  uDofHasLow;       // false: tDofLow is not supplied, only the sharp picture is read
`;

export const LENS_DOF_FUNCTIONS_GLSL = /* glsl */ `
float dofLinearDepth(vec2 p) {
  float z = texture2D(tDepth, p).x;
  // Cleared far value (sky / backdrop): treat as far away.
  if (z >= 0.99999) return uFar;
  float ndc = z * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - ndc * (uFar - uNear));
}

// Blur radius for a point at distance d, as a fraction of the picture height.
float dofCoc(float d, float focus) {
  float coc;
  if (uDofThinLens) {
    // Thin lens: c = f^2 / (N (F - f)) * |d - F| / d, scene units read as metres, 24 mm sensor height.
    float f = uDofFocalLength * 0.001;
    float F = max(focus, f * 1.05);
    float c = (f * f) / (uDofFNumber * (F - f)) * abs(d - F) / max(d, 0.0001);
    coc = c / 0.024;
  } else {
    // Artistic: how far outside the sharp range, relative to the focus distance, saturating.
    float x = max(abs(d - focus) - uDofRange * 0.5, 0.0) / max(focus, 0.001);
    coc = uAperture * 2.0 * (x / (1.0 + x));
  }
  return min(coc, uDofMaxRadius);
}

// Set by applyLensBlur: 0 = sharp pixel, 1 = blurred (or touched by a blurry thing in front). A denoise pass can use it
// to smooth only the blurred parts, where the sample pattern shows as grain (owner phone picture 2026-11-20).
float dofBlurAmount = 0.0;

// Extra weight for bright spots, so they turn into bokeh discs (same formula as dof.niccolofanton.dev).
float dofHighlight(vec3 c) {
  float v = clamp((dot(c, vec3(0.2126, 0.7152, 0.0722)) - uBokehThreshold) / max(1.0 - uBokehThreshold, 0.001), 0.0, 1.0);
  return v > 0.0 ? 1.0 + uBokehGain * pow(v, uBokehPower) : 1.0;
}

// Gather blur, made to work like the one in dof.niccolofanton.dev (owner 2026-11-21: 'make it look like theirs'):
// 1) find how wide this pixel's blur must be: its own blur, or a blurry thing in front of it reaching over it
//    (8 probes at half the biggest blur); 2) spread all samples over THAT circle (not over the biggest blur allowed,
//    which left wide gaps = grain); 3) each sample counts if its own blur reaches this pixel (things in front) or this
//    pixel's blur reaches it (things behind), with soft edges, so sharp subjects get no halo.
vec3 applyLensBlur(vec2 uv, vec3 centre) {
  float focus = uDofAutofocus ? dofLinearDepth(vec2(0.5)) : uFocusDistance;
  float dC = dofLinearDepth(uv);
  float cocC = dofCoc(dC, focus);
  float aspect = uResolution.x / uResolution.y;
  float pixel = 1.0 / uResolution.y;
  // How much nearer a thing must be to count as 'in front' (their focus range).
  float gap = uDofThinLens ? max(dC * 0.02, 0.001) : max(uDofRange * 0.5, 0.001);
  float gatherR = cocC;
  float probe = uDofMaxRadius * 0.5;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.78539816;
    vec2 p = uv + vec2(cos(a) / aspect, sin(a)) * probe;
    float dP = dofLinearDepth(p);
    if (dP > dC - gap) continue;
    float cP = dofCoc(dP, focus);
    gatherR = max(gatherR, cP * clamp((cP - probe) / max(cP * 0.5, 4.0 * pixel) + 1.0, 0.0, 1.0));
  }
  float gPx = gatherR / pixel;
  if (gPx < 0.5) { dofBlurAmount = 0.0; return centre; }
  float n = float(uDofSamples);
  float wC = dofHighlight(centre);
  vec3 acc = centre * wC;
  float wsum = wC;
  float edgeC = 1.0 / max(cocC * 0.5, 4.0 * pixel);
  // Interleaved gradient noise turns the spiral per pixel: a fine, even pattern that the denoise pass smooths away.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  for (int i = 0; i < 64; i++) {
    if (i >= uDofSamples) break;
    float r = sqrt((float(i) + 0.5) / n) * gatherR;
    float a = float(i) * 2.39996323 + jitter;
    vec2 puv = uv + vec2(cos(a) / aspect, sin(a)) * r;
    float dS = dofLinearDepth(puv);
    float cocS = dofCoc(dS, focus);
    float coverC = clamp((cocC - r) * edgeC + 1.0, 0.0, 1.0);                                   // this pixel's blur reaches the sample
    float coverS = clamp((cocS - r) / max(cocS * 0.5, 4.0 * pixel) + 1.0, 0.0, 1.0);          // the sample's blur reaches this pixel
    float inFront = step(gap, dC - dS);
    float behind = step(gap, dS - dC);
    float w = inFront * coverS + behind * coverC + (1.0 - inFront) * (1.0 - behind) * max(coverC, coverS);
    if (w <= 0.0) continue;
    // Samples far apart read the small pre-blurred copy (tDofLow), so thin bright lines do not turn into speckle. The copy is
    // made by a normal drawing pass, not GPU mipmaps (phones built those wrong: pink wash, blue ring, owner 2026-11-20).
    float lowMix = uDofHasLow ? smoothstep(1.5, 4.0, cocS * uResolution.y / sqrt(n)) : 0.0;
    vec3 s = texture2D(tDiffuse, puv).rgb;
    if (lowMix > 0.0) s = mix(s, texture2D(tDofLow, puv).rgb, lowMix);
    w *= dofHighlight(s);
    acc += s * w;
    wsum += w;
  }
  dofBlurAmount = smoothstep(0.5, 6.0, gPx);
  return mix(centre, acc / max(wsum, 0.0001), smoothstep(0.5, 1.5, gPx));
}
`;
