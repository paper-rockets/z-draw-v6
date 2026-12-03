import { Mesh, MeshToonMaterial, ShaderMaterial, type Object3D } from 'three';

const shaderChoice = { value: 0 };
const prepared = new WeakSet<ShaderMaterial | MeshToonMaterial>();

export function setPlantSetShader(choice: string) {
  const index = ['classic', 'soft', 'cel', 'off', 'flat', 'anime', 'step3', 'painted', 'ghibli'].indexOf(choice);
  if (index >= 0) shaderChoice.value = index;
}

const SHADING = `
uniform float uPlantSetShader;
vec3 plantSetShading(vec3 classic, vec3 pigment, float light, float facing) {
  if (uPlantSetShader == 0.0) return classic;
  float edge = 1.0 - clamp(abs(facing), 0.0, 1.0);
  if (uPlantSetShader == 1.0) {
    float fill = smoothstep(-0.62, 0.80, light);
    vec3 tint = mix(vec3(0.91, 0.97, 1.10), vec3(1.09, 1.03, 0.94), fill);
    vec3 soft = pigment * tint * (0.83 + 0.30 * fill);
    return soft + mix(pigment, vec3(1.0), 0.28) * (0.07 * edge * edge);
  }
  if (uPlantSetShader == 2.0) {
    float mid = smoothstep(-0.08, -0.02, light);
    float high = smoothstep(0.53, 0.59, light);
    vec3 tint = mix(vec3(0.77, 0.86, 1.02), vec3(1.10, 1.03, 0.90), mid);
    float shade = 0.58 + 0.34 * mid + 0.26 * high;
    return pigment * tint * shade * (1.0 - 0.33 * smoothstep(0.77, 0.96, edge));
  }
  // owner 2026-12-01 'add to all': the four extra looks of the Living Meadow page (4 Flat, 5 Anime, 6 3-Step, 7 Painted)
  if (uPlantSetShader == 4.0) return pigment * 1.02;
  float halfL = light * 0.5 + 0.5;
  if (uPlantSetShader == 5.0) {
    float lit = smoothstep(0.47, 0.53, halfL);
    vec3 tint = mix(vec3(0.78, 0.87, 1.06), vec3(1.08, 1.03, 0.94), lit);
    return pigment * tint * (0.66 + 0.42 * lit) + mix(pigment, vec3(1.0), 0.4) * (0.22 * edge * edge * edge);
  }
  if (uPlantSetShader == 6.0) {
    float lit = 0.5 * smoothstep(0.38, 0.41, halfL) + 0.5 * smoothstep(0.68, 0.71, halfL);
    return pigment * (0.62 + 0.5 * lit);
  }
  if (uPlantSetShader == 7.0) {
    float wobble = sin(gl_FragCoord.x * 0.07 + gl_FragCoord.y * 0.031) * sin(gl_FragCoord.y * 0.09 - gl_FragCoord.x * 0.027);
    float lit = smoothstep(0.35, 0.7, halfL + wobble * 0.08);
    vec3 tint = mix(vec3(0.86, 0.93, 1.08), vec3(1.06, 1.02, 0.95), lit);
    return pigment * tint * (0.68 + 0.42 * lit);
  }
  if (uPlantSetShader == 8.0) {
    float lit = smoothstep(0.18, 0.82, halfL);
    vec3 tint = mix(vec3(0.72, 0.84, 1.04), vec3(1.10, 1.05, 0.90), lit);
    vec3 c = pigment * tint * (0.70 + 0.42 * lit);
    c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.12);
    return c + mix(pigment, vec3(1.0), 0.5) * (0.16 * edge * edge);
  }
  float diffuse = 0.46 + 0.65 * clamp((light + 0.35) / 1.35, 0.0, 1.0);
  return pigment * diffuse;
}
`;

// A shared shear keeps all the vertices at a joint together, even on a coarse stem.
// The placement code reserves the matching maximum sway of 0.11 times the plant height.
function keepPlantJoints(vertex: string): string {
  return vertex
    .replace(/if \(aVertMeta\.z > 0\.5 && aVertMeta\.z < 3\.5\) \{[^}]+\}/, '')
    .replace(/aInstMorph\.y \* (h|bowH) \* (h|bowH)/, '0.0')
    .replace('vec3 windOff = wDir * disp + vec3(0.0, -abs(disp) * 0.28 * flex, 0.0);',
      'vec3 windOff = wDir * (0.055 * min(swayMul, 1.0) * uWindStrength * wave * (worldPos.y - worldRoot.y));')
    .replace('worldPos.xyz += ws.offset;',
      'ws.offset = normalize(uWindDir) * (0.055 * uWindStrength * (2.0 * ws.gustCrest - 1.0) * (worldPos.y - worldRoot.y));\nworldPos.xyz += ws.offset;')
    .replace('vAlpha = g * smoothstep(0.0, 0.15, cyc) * smoothstep(1.0, 0.72, cyc);',
      'vAlpha = step(0.001, uWindStrength) * g * smoothstep(0.0, 0.15, cyc) * (1.0 - smoothstep(0.72, 1.0, cyc));')
    .replace('float bend=h*h*aRoot.w*0.25*clamp(uWindStrength,0.,2.)*wave;',
      'float bend=(local.y-aRoot.y)*0.055*clamp(uWindStrength,0.,2.)*wave;')
    .replace('p+=envelope*w*(dir*(.036+.045*wave)+lateral*.018*flutter);',
      'p+=rel.y*w*(dir*(.047*sin(uTime*1.9+dot(root.xz,vec2(2.1,1.3))))+lateral*.008*sin(uTime*3.1+root.x));');
}

// Inject at the final colour so the original pigment, markings, growth and instancing stay in place.
const PAINT_OUTPUTS = [
  ['gl_FragColor = vec4(finalCol, 1.0);', 'baseCol, dot(N, L), dot(N, V)'],
  ['gl_FragColor = vec4(lit, 1.0);', 'pigment, ndl, ndv'],
  ['gl_FragColor=vec4(max(outCol*uLitTint,vec3(0.)),1.);', 'pigment, nl, dot(N, V)'],
  ['gl_FragColor=vec4(col,1.);', 'base, nd, dot(n, v)'],
] as const;

const BANK_OUTPUT = 'gl_FragColor = vec4(linearToScreen(tc * uLitTint), 1.0);';

export function preparePlantSetMaterials(root: Object3D) {
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!(material instanceof ShaderMaterial || material instanceof MeshToonMaterial) || prepared.has(material)) continue;
      prepared.add(material);
      if (material instanceof ShaderMaterial) {
        material.vertexShader = keepPlantJoints(material.vertexShader);
        const spot = PAINT_OUTPUTS.find(([output]) => material.fragmentShader.includes(output));
        let fragment = material.fragmentShader;
        if (spot) {
          const [output, inputs] = spot;
          fragment = fragment.replace(output, `${output}\ngl_FragColor.rgb = plantSetShading(gl_FragColor.rgb, ${inputs});`);
        } else if (fragment.includes(BANK_OUTPUT)) {
          fragment = fragment.replace(BANK_OUTPUT,
            'gl_FragColor = vec4(linearToScreen(plantSetShading(tc * uLitTint, toonBase, dot(N, L), dot(N, V))), 1.0);');
        } else continue;
        material.uniforms.uPlantSetShader = shaderChoice;
        material.fragmentShader = SHADING + fragment;
        material.needsUpdate = true;
      } else {
        material.onBeforeCompile = (shader) => {
          shader.uniforms.uPlantSetShader = shaderChoice;
          shader.fragmentShader = SHADING + shader.fragmentShader.replace('#include <tonemapping_fragment>', `
            #if NUM_DIR_LIGHTS > 0
              gl_FragColor.rgb = plantSetShading(gl_FragColor.rgb, diffuseColor.rgb,
                dot(normal, directionalLights[0].direction), dot(normal, normalize(vViewPosition)));
            #endif
            #include <tonemapping_fragment>
          `);
        };
      }
    }
  });
}
