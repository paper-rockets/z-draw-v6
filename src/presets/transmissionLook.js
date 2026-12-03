// Owner 2026-11-20 ('copy their material', https://bone.niccolofanton.dev/): the grainy, colour-split glass of the
// Bone N demo. That demo uses drei's MeshTransmissionMaterial; the shader below is copied from
// @react-three/drei 10.7.9 core/MeshTransmissionMaterial.js (MIT, pmndrs), only the React parts are left out.
// Self-contained (three.js only, no app code), like matcapLit.js and litGradient.js, so it can be reused.
//
// What it does: real see-through glass (MeshPhysicalMaterial transmission) that
//   - splits the light behind it into red, green and blue (chromaticAberration: each channel bends by a different ior),
//   - blurs it with a few random samples per pixel (samples, roughness): with 1 sample the blur turns into film grain,
//   - wobbles it with 3D noise (distortion, distortionScale) that slowly moves (temporalDistortion, needs time).
// It uses three.js's own transmission picture (the scene behind, drawn once more; drei's 'transmissionSampler' mode),
// so the material's normal 'transmission' value must be above 0. drei's extra FBO mode (own buffer, backside) is not copied.
//
// Usage: new THREE.MeshPhysicalMaterial({ transmission: 0.96, roughness: 0.22, thickness: 0.4, ior: 1.17,
//          ...transmissionLookHooks({ chromaticAberration: 0.6, distortion: 1, temporalDistortion: 0.035, samples: 1 }) })
// Returns material settings: { onBeforeCompile, customProgramCacheKey, onBeforeRender } (onBeforeRender moves the time).
export const TRANSMISSION_LOOK_DEFAULTS = {
  samples: 6, chromaticAberration: 0.05, anisotropicBlur: 0.1, distortion: 0, distortionScale: 0.5, temporalDistortion: 0,
};

// Z Draw addition (owner 2026-11-20: 'I just like how it looks, those speckles of colours are cool'; not in drei):
// speckle: { amount 0..1, scale, speed, colours: [4 hex] } paints the glass itself with drifting patches of colour
// (smooth 3D noise picks between the 4 colours) made of grainy speckles (each pixel's colour jittered at random), so
// the colour grain shows even on a plain white background with nothing behind the glass. Patches come and go
// (some areas stay clear). Multiplies what the glass shows, after the copied refraction.
const SPECKLE_GLSL = /*glsl*/`
          {
            vec3 sp = pos * zdSpScale + vec3( time * zdSpSpeed, -time * zdSpSpeed * 0.7, time * zdSpSpeed * 0.4 );
            float na = clamp( snoiseFractal( sp ) * 1.8 + 0.5, 0.0, 1.0 );
            float nb = clamp( snoiseFractal( sp.yzx * 1.3 + 7.31 ) * 1.8 + 0.5, 0.0, 1.0 );
            float nm = clamp( snoiseFractal( sp.zxy * 0.8 - 3.7 ) * 1.8 + 0.5, 0.0, 1.0 );
            vec3 zdTint = mix( mix( zdSpA, zdSpB, smoothstep( 0.33, 0.67, na ) ), mix( zdSpC, zdSpD, smoothstep( 0.33, 0.67, na ) ), smoothstep( 0.33, 0.67, nb ) );
            vec3 jitter = vec3( rand( runningSeed++ ), rand( runningSeed++ ), rand( runningSeed++ ) ) - 0.5;
            vec3 speck = clamp( zdTint + jitter * 0.85, 0.0, 1.0 );
            float cover = smoothstep( 0.2, 0.55, nm ) * zdSpAmount;
            // grain also inside a patch: a share of pixels stays clear, more towards the patch edge
            cover *= step( rand( runningSeed++ ), 0.55 + 0.45 * smoothstep( 0.25, 0.7, nm ) );
            transmission = mix( transmission, transmission * speck * 1.1, cover );
          }`;

export function transmissionLookHooks(o = {}) {
  const c = { ...TRANSMISSION_LOOK_DEFAULTS, ...o };
  const samples = Math.max(1, Math.round(c.samples));
  const speckle = c.speckle && c.speckle.amount > 0 ? c.speckle : null;
  const uniforms = {
    chromaticAberration: { value: c.chromaticAberration },
    anisotropicBlur: { value: c.anisotropicBlur },
    time: { value: 0 },
    distortion: { value: c.distortion },
    distortionScale: { value: c.distortionScale },
    temporalDistortion: { value: c.temporalDistortion },
    buffer: { value: null },
    _transmission: { value: 1 },
  };
  if (speckle) {
    const C = (h, d) => { const x = parseInt(String(h || d).replace('#', ''), 16); return { r: ((x >> 16) & 255) / 255, g: ((x >> 8) & 255) / 255, b: (x & 255) / 255 }; };
    const cols = speckle.colours || ['#ff2d8a', '#2ec5e6', '#e8262a', '#2b3aa8'];
    // plain {r,g,b} values (three's vec3 upload reads r/g/b like a Color); sRGB hex roughly turned linear with a 2.2 power
    const lin = (o2) => ({ r: o2.r ** 2.2, g: o2.g ** 2.2, b: o2.b ** 2.2 });
    Object.assign(uniforms, {
      zdSpAmount: { value: Math.min(1, speckle.amount) },
      zdSpScale: { value: speckle.scale ?? 1.2 },
      zdSpSpeed: { value: speckle.speed ?? 0.15 },
      zdSpA: { value: lin(C(cols[0], '#ff2d8a')) }, zdSpB: { value: lin(C(cols[1], '#2ec5e6')) },
      zdSpC: { value: lin(C(cols[2], '#e8262a')) }, zdSpD: { value: lin(C(cols[3], '#2b3aa8')) },
    });
  }
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    customProgramCacheKey: () => `zd-transmission-look-v1-${samples}${speckle ? '-s' : ''}`,
    onBeforeRender() {
      // drei sets time from the R3F clock every frame; here the material does it itself.
      uniforms.time.value = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) / 1000;
      uniforms._transmission.value = this.transmission;
    },
    onBeforeCompile(shader) {
      Object.assign(shader.uniforms, uniforms);
      // three.js puts in USE_TRANSMISSION itself because transmission > 0; drei's sampler flag:
      shader.defines = shader.defines || {};
      shader.defines.USE_SAMPLER = '';

      // Head (copied)
      shader.fragmentShader = /*glsl*/`
      uniform float chromaticAberration;
      uniform float anisotropicBlur;
      uniform float time;
      uniform float distortion;
      uniform float distortionScale;
      uniform float temporalDistortion;
      uniform sampler2D buffer;
      ${speckle ? 'uniform float zdSpAmount; uniform float zdSpScale; uniform float zdSpSpeed; uniform vec3 zdSpA; uniform vec3 zdSpB; uniform vec3 zdSpC; uniform vec3 zdSpD;' : ''}

      vec3 random3(vec3 c) {
        float j = 4096.0*sin(dot(c,vec3(17.0, 59.4, 15.0)));
        vec3 r;
        r.z = fract(512.0*j);
        j *= .125;
        r.x = fract(512.0*j);
        j *= .125;
        r.y = fract(512.0*j);
        return r-0.5;
      }

      uint hash( uint x ) {
        x += ( x << 10u );
        x ^= ( x >>  6u );
        x += ( x <<  3u );
        x ^= ( x >> 11u );
        x += ( x << 15u );
        return x;
      }

      // Compound versions of the hashing algorithm I whipped together.
      uint hash( uvec2 v ) { return hash( v.x ^ hash(v.y)                         ); }
      uint hash( uvec3 v ) { return hash( v.x ^ hash(v.y) ^ hash(v.z)             ); }
      uint hash( uvec4 v ) { return hash( v.x ^ hash(v.y) ^ hash(v.z) ^ hash(v.w) ); }

      // Construct a float with half-open range [0:1] using low 23 bits.
      // All zeroes yields 0.0, all ones yields the next smallest representable value below 1.0.
      float floatConstruct( uint m ) {
        const uint ieeeMantissa = 0x007FFFFFu; // binary32 mantissa bitmask
        const uint ieeeOne      = 0x3F800000u; // 1.0 in IEEE binary32
        m &= ieeeMantissa;                     // Keep only mantissa bits (fractional part)
        m |= ieeeOne;                          // Add fractional part to 1.0
        float  f = uintBitsToFloat( m );       // Range [1:2]
        return f - 1.0;                        // Range [0:1]
      }

      // Pseudo-random value in half-open range [0:1].
      float randomBase( float x ) { return floatConstruct(hash(floatBitsToUint(x))); }
      float randomBase( vec2  v ) { return floatConstruct(hash(floatBitsToUint(v))); }
      float randomBase( vec3  v ) { return floatConstruct(hash(floatBitsToUint(v))); }
      float randomBase( vec4  v ) { return floatConstruct(hash(floatBitsToUint(v))); }
      float rand(float seed) {
        float result = randomBase(vec3(gl_FragCoord.xy, seed));
        return result;
      }

      const float F3 =  0.3333333;
      const float G3 =  0.1666667;

      float snoise(vec3 p) {
        vec3 s = floor(p + dot(p, vec3(F3)));
        vec3 x = p - s + dot(s, vec3(G3));
        vec3 e = step(vec3(0.0), x - x.yzx);
        vec3 i1 = e*(1.0 - e.zxy);
        vec3 i2 = 1.0 - e.zxy*(1.0 - e);
        vec3 x1 = x - i1 + G3;
        vec3 x2 = x - i2 + 2.0*G3;
        vec3 x3 = x - 1.0 + 3.0*G3;
        vec4 w, d;
        w.x = dot(x, x);
        w.y = dot(x1, x1);
        w.z = dot(x2, x2);
        w.w = dot(x3, x3);
        w = max(0.6 - w, 0.0);
        d.x = dot(random3(s), x);
        d.y = dot(random3(s + i1), x1);
        d.z = dot(random3(s + i2), x2);
        d.w = dot(random3(s + 1.0), x3);
        w *= w;
        w *= w;
        d *= w;
        return dot(d, vec4(52.0));
      }

      float snoiseFractal(vec3 m) {
        return 0.5333333* snoise(m)
              +0.2666667* snoise(2.0*m)
              +0.1333333* snoise(4.0*m)
              +0.0666667* snoise(8.0*m);
      }\n` + shader.fragmentShader;

      // Replace three's transmission functions (copied)
      shader.fragmentShader = shader.fragmentShader.replace('#include <transmission_pars_fragment>', /*glsl*/`
        #ifdef USE_TRANSMISSION
          // Transmission code is based on glTF-Sampler-Viewer
          // https://github.com/KhronosGroup/glTF-Sample-Viewer
          uniform float _transmission;
          uniform float thickness;
          uniform float attenuationDistance;
          uniform vec3 attenuationColor;
          #ifdef USE_TRANSMISSIONMAP
            uniform sampler2D transmissionMap;
          #endif
          #ifdef USE_THICKNESSMAP
            uniform sampler2D thicknessMap;
          #endif
          uniform vec2 transmissionSamplerSize;
          uniform sampler2D transmissionSamplerMap;
          uniform mat4 modelMatrix;
          uniform mat4 projectionMatrix;
          varying vec3 vWorldPosition;
          vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in vec3 modelScale ) {
            // Direction of refracted light.
            // n is normalized once when the sample normal is built.
            vec3 refractionVector = refract( - v, n, 1.0 / ior );
            // The thickness is specified in local space.
            return normalize( refractionVector ) * thickness * modelScale;
          }
          float applyIorToRoughness( const in float roughness, const in float ior ) {
            // Scale roughness with IOR so that an IOR of 1.0 results in no microfacet refraction and
            // an IOR of 1.5 results in the default amount of microfacet refraction.
            return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
          }
          vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
            float framebufferLod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
            #ifdef USE_SAMPLER
              #ifdef texture2DLodEXT
                return texture2DLodEXT(transmissionSamplerMap, fragCoord.xy, framebufferLod);
              #else
                return texture2D(transmissionSamplerMap, fragCoord.xy, framebufferLod);
              #endif
            #else
              return texture2D(buffer, fragCoord.xy);
            #endif
          }
          vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
            const in vec3 position, const in vec3 modelScale, const in vec3 attenuationCoefficient, const in vec3 F,
            const in mat4 viewMatrix, const in mat4 projMatrix, const in float ior, const in float thickness,
            const in float attenuationDistance ) {
            vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelScale );
            vec3 refractedRayExit = position + transmissionRay;
            // Project refracted vector on the framebuffer, while mapping to normalized device coordinates.
            vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
            vec2 refractionCoords = ndcPos.xy / ndcPos.w;
            refractionCoords += 1.0;
            refractionCoords /= 2.0;
            // Sample framebuffer to get pixel the refracted ray hits.
            vec4 transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
            vec3 attenuatedColor = transmittedLight.rgb;
            if ( !isinf( attenuationDistance ) ) {
              // Apply Beer's law.
              attenuatedColor *= exp( - attenuationCoefficient * length( transmissionRay ) );
            }
            return vec4( ( 1.0 - F ) * attenuatedColor * diffuseColor, transmittedLight.a );
          }
        #endif\n`);

      // Add refraction (copied)
      shader.fragmentShader = shader.fragmentShader.replace('#include <transmission_fragment>', /*glsl*/`
        // Improve the refraction to use the world pos
        material.transmission = _transmission;
        material.transmissionAlpha = 1.0;
        material.thickness = thickness;
        material.attenuationDistance = attenuationDistance;
        material.attenuationColor = attenuationColor;
        #ifdef USE_TRANSMISSIONMAP
          material.transmission *= texture2D( transmissionMap, vUv ).r;
        #endif
        #ifdef USE_THICKNESSMAP
          material.thickness *= texture2D( thicknessMap, vUv ).g;
        #endif

        if (material.transmission != 0.0) {
          vec3 pos = vWorldPosition;
          float runningSeed = 0.0;
          vec3 v = normalize( cameraPosition - pos );
          vec3 n = inverseTransformDirection( normal, viewMatrix );
          vec3 transmission = vec3(0.0);
          float randomCoords = rand(runningSeed++);
          float thickness_smear = thickness * max(pow(roughnessFactor, 0.33), anisotropicBlur);
          vec3 distortionNormal = vec3(0.0);
          vec3 temporalOffset = vec3(time, -time, -time) * temporalDistortion;

          vec3 modelScale = vec3(
            length( vec3( modelMatrix[ 0 ].xyz ) ),
            length( vec3( modelMatrix[ 1 ].xyz ) ),
            length( vec3( modelMatrix[ 2 ].xyz ) )
          );

          // Beer's-law coefficient
          vec3 attenuationCoefficient = vec3(0.0);
          if ( !isinf( material.attenuationDistance ) ) {
            attenuationCoefficient = -log( material.attenuationColor ) / material.attenuationDistance;
          }

          if (distortion > 0.0) {
            distortionNormal = distortion * vec3(snoiseFractal(vec3((pos * distortionScale + temporalOffset))), snoiseFractal(vec3(pos.zxy * distortionScale - temporalOffset)), snoiseFractal(vec3(pos.yxz * distortionScale + temporalOffset)));
          }
          for (float i = 0.0; i < ${samples}.0; i ++) {
            vec3 sampleNorm;
            if (roughnessFactor > 0.0) {
              sampleNorm = normalize(n + roughnessFactor * roughnessFactor * 2.0 * normalize(vec3(rand(runningSeed++) - 0.5, rand(runningSeed++) - 0.5, rand(runningSeed++) - 0.5)) * pow(rand(runningSeed++), 0.33) + distortionNormal);
            } else {
              // Smooth surfaces skip four hashes, a pow, and a normalization per sample
              sampleNorm = normalize(n + distortionNormal);
            }
            float sampleProgress = (i + randomCoords) / float(${samples});
            float sampleThickness = material.thickness + thickness_smear * sampleProgress;
            // Fresnel is identical for RGB; only the refracted IOR changes.
            vec3 F = EnvironmentBRDF( sampleNorm, v, material.specularColor, material.specularF90, material.roughness );
            if (chromaticAberration == 0.0) {
              // With one IOR, a single framebuffer sample supplies all RGB channels
              transmission += getIBLVolumeRefraction(
                sampleNorm, v, material.roughness, material.diffuseColor, pos, modelScale, attenuationCoefficient, F,
                viewMatrix, projectionMatrix, material.ior, sampleThickness, material.attenuationDistance
              ).rgb;
            } else {
              float aberration = chromaticAberration * sampleProgress;
              transmission.r += getIBLVolumeRefraction(
                sampleNorm, v, material.roughness, material.diffuseColor, pos, modelScale, attenuationCoefficient, F,
                viewMatrix, projectionMatrix, material.ior, sampleThickness, material.attenuationDistance
              ).r;
              transmission.g += getIBLVolumeRefraction(
                sampleNorm, v, material.roughness, material.diffuseColor, pos, modelScale, attenuationCoefficient, F,
                viewMatrix, projectionMatrix, material.ior * (1.0 + aberration), sampleThickness, material.attenuationDistance
              ).g;
              transmission.b += getIBLVolumeRefraction(
                sampleNorm, v, material.roughness, material.diffuseColor, pos, modelScale, attenuationCoefficient, F,
                viewMatrix, projectionMatrix, material.ior * (1.0 + 2.0 * aberration), sampleThickness, material.attenuationDistance
              ).b;
            }
          }
          transmission /= ${samples}.0;
          ${speckle ? SPECKLE_GLSL : ''}
          totalDiffuse = mix( totalDiffuse, transmission, material.transmission );
        }\n`);
    },
  };
}
