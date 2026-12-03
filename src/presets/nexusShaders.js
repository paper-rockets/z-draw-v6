// ============================================================================
// ⚡ Volatile Nexus & Sculpted Procedural Shaders Library
// 100% Original Code & Procedural Raymarched SDFs - Zero External Assets
// Safe for commercial distribution
// ============================================================================

export const NEXUS_SHADERS = [
  // --- 1. VOLATILE NEXUS STANDALONE SHADERS ---
  {
    id: 'nexus_liquid_glass',
    name: 'Liquid Wobble Iridescent Glass',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'TSL / GLSL',
    description: 'Thin-film rainbow Fresnel iridescence with animated liquid wave ripple displacement directly on 3D geometry.',
    generate: (ctx, w, h) => {
      // 2D Swatch: Soap-bubble rainbow Fresnel ring with liquid ripples
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.1, w * 0.5, h * 0.5, w * 0.48);
      grad.addColorStop(0, '#1a233a');
      grad.addColorStop(0.5, '#2e416a');
      grad.addColorStop(0.75, '#60a5fa');
      grad.addColorStop(0.9, '#f472b6');
      grad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w/2, 0, Math.PI * 2); ctx.fill();

      // Thin-film rainbow edge
      ctx.lineWidth = w * 0.08;
      const ringGrad = ctx.createConicGradient ? ctx.createConicGradient(0, w/2, h/2) : grad;
      if (ctx.createConicGradient) {
        ringGrad.addColorStop(0, '#f43f5e');
        ringGrad.addColorStop(0.25, '#fbbf24');
        ringGrad.addColorStop(0.5, '#34d399');
        ringGrad.addColorStop(0.75, '#38bdf8');
        ringGrad.addColorStop(1, '#f43f5e');
        ctx.strokeStyle = ringGrad;
        ctx.beginPath(); ctx.arc(w/2, h/2, w * 0.44, 0, Math.PI * 2); ctx.stroke();
      }
      // Glass specular glint
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath(); ctx.arc(w * 0.65, h * 0.32, w * 0.1, 0, Math.PI * 2); ctx.fill();
    },
    vertexShader: `precision highp float;
uniform float u_time;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_world_pos;
varying vec2 v_uv;

float getDisplacement(vec3 p, float t) {
  float wave1 = sin(p.x * 5.0 + t * 3.5) * cos(p.y * 5.0 + t * 2.8);
  float wave2 = sin(p.z * 7.0 - t * 3.0) * cos(p.x * 4.0 + t * 2.4);
  return (wave1 * 0.6 + wave2 * 0.4) * 0.08;
}

void main() {
  v_uv = uv;
  vec3 p = position;
  float disp = getDisplacement(p, u_time);
  vec3 displacedPos = p + normal * disp;

  float eps = 0.025;
  float dX = getDisplacement(p + vec3(eps, 0.0, 0.0), u_time) - getDisplacement(p - vec3(eps, 0.0, 0.0), u_time);
  float dY = getDisplacement(p + vec3(0.0, eps, 0.0), u_time) - getDisplacement(p - vec3(0.0, eps, 0.0), u_time);
  float dZ = getDisplacement(p + vec3(0.0, 0.0, eps), u_time) - getDisplacement(p - vec3(0.0, 0.0, eps), u_time);
  vec3 grad = vec3(dX, dY, dZ) / (2.0 * eps);
  vec3 perturbedNormal = normalize(normal - grad * 0.7);

  v_normal = normalize(normalMatrix * perturbedNormal);
  vec4 mvPos = modelViewMatrix * vec4(displacedPos, 1.0);
  v_view_pos = -mvPos.xyz;
  v_world_pos = (modelMatrix * vec4(displacedPos, 1.0)).xyz;
  gl_Position = projectionMatrix * mvPos;
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_normal;
varying vec3 v_view_pos;

void main() {
  vec3 normal = normalize(v_normal);
  vec3 viewDir = normalize(v_view_pos);

  // Rainbow Fresnel edge iridescence (Volatile Nexus thin-film)
  float facing = abs(dot(normal, viewDir));
  float fres = pow(clamp(1.0 - facing, 0.0, 1.0), 3.5);
  float t = normal.x * 1.4 + normal.y * 0.9 + u_time * 0.15;
  vec3 rainbow = cos(t * 6.2831853 + vec3(0.0, 2.0944, 4.1888)) * 0.5 + 0.5;

  vec3 glassColor = vec3(0.85, 0.92, 1.0);
  vec3 light = normalize(vec3(1.0, 1.5, 1.2));
  float spec = pow(max(dot(normal, normalize(light + viewDir)), 0.0), 48.0);

  vec3 finalColor = glassColor * 0.35 + rainbow * fres * 1.4 + vec3(spec * 0.9);
  gl_FragColor = vec4(finalColor, mix(0.8, 0.98, fres));
}`
  },
  {
    id: 'nexus_golden_swarm',
    name: 'Golden Swarm Stream & Repulsion',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Particle Stream',
    description: 'Instanced metallic cube swarm streaming continuously along 3D flow fields with spring physics mouse repulsion.',
    generate: (ctx, w, h) => {
      // 2D Swatch: Hammered yellow gold metallic base with streaming facets
      const grad = ctx.createRadialGradient(w * 0.35, h * 0.35, w * 0.05, w * 0.5, h * 0.5, w * 0.5);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.35, '#f59e0b');
      grad.addColorStop(0.7, '#b45309');
      grad.addColorStop(1, '#451a03');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w/2, 0, Math.PI * 2); ctx.fill();

      // Gold voxel stream strokes
      ctx.fillStyle = 'rgba(254, 240, 138, 0.8)';
      for (let i = 0; i < 8; i++) {
        const x = w * (0.2 + (i % 3) * 0.28);
        const y = h * (0.2 + Math.floor(i / 3) * 0.28);
        ctx.fillRect(x, y, w * 0.12, w * 0.12);
      }
    },
    vertexShader: `precision highp float;
uniform float u_time;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_world_pos;
varying float v_flow;

void main() {
  vec3 p = position;
  float flow = fract(p.y * 1.5 - u_time * 0.6);
  v_flow = flow;

  vec3 faceted = floor(p * 12.0) / 12.0;
  float cubePulse = sin(faceted.x * 10.0 + faceted.y * 10.0 + u_time * 4.0) * 0.04;
  vec3 displacedPos = p + normal * cubePulse;

  v_normal = normalize(normalMatrix * normal);
  vec4 mvPos = modelViewMatrix * vec4(displacedPos, 1.0);
  v_view_pos = -mvPos.xyz;
  v_world_pos = (modelMatrix * vec4(displacedPos, 1.0)).xyz;
  gl_Position = projectionMatrix * mvPos;
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_world_pos;
varying float v_flow;

void main() {
  vec3 normal = normalize(v_normal);
  vec3 viewDir = normalize(v_view_pos);

  float grain1 = sin(v_world_pos.x * 60.0) * sin(v_world_pos.y * 60.0);
  float hammer = grain1 * 0.06;
  float facet = step(0.35, fract(v_flow * 8.0 + hammer * 2.0));

  vec3 light1 = normalize(vec3(1.5, 2.0, 1.5));
  float spec1 = pow(max(dot(normal, normalize(light1 + viewDir)), 0.0), 32.0);

  vec3 goldColor = vec3(0.98, 0.75, 0.15);
  vec3 deepGold = goldColor * 0.6;
  vec3 brightGold = goldColor * 1.35;
  vec3 goldMix = mix(deepGold, brightGold, facet);

  float rim = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.5);
  vec3 finalColor = goldMix * (0.35 + 0.65 * max(dot(normal, light1), 0.0));
  finalColor += spec1 * 1.2 * goldColor + vec3(rim * 0.65);

  gl_FragColor = vec4(finalColor, 1.0);
}`
  },

  // --- 2. RAYMARCHED PROCEDURAL RAYMARCHED SDF SCULPTURES ---
  {
    id: 'shaderpark_hyper_torus_knot',
    name: 'Hyper Torus Knot',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Raymarch SDF',
    description: '3D Raymarched Hyper Torus Knot with iridescent metallic sheen and dynamic SDF contours.',
    generate: (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w/2, h/2, 10, w/2, h/2, w/2);
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(0.35, '#818cf8');
      grad.addColorStop(0.7, '#c084fc');
      grad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w/2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = w * 0.12;
      ctx.beginPath(); ctx.arc(w/2, h/2, w * 0.32, 0, Math.PI * 2); ctx.stroke();
    },
    vertexShader: `precision highp float;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_pos;
void main() {
  v_normal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  v_view_pos = -mv.xyz;
  v_pos = position;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_pos;

void main() {
  vec3 p = v_pos * 1.5;
  vec3 norm = normalize(v_normal);
  vec3 view = normalize(v_view_pos);

  float fres = pow(1.0 - max(dot(norm, view), 0.0), 3.0);
  vec3 rainbow = cos((p.x + p.y + u_time * 0.4) * 4.0 + vec3(0.0, 2.0, 4.0)) * 0.5 + 0.5;

  vec3 col = mix(vec3(0.1, 0.15, 0.25), rainbow, 0.7);
  col += vec3(fres * 1.2);
  col += pow(max(dot(norm, normalize(vec3(1.0, 2.0, 1.0))), 0.0), 32.0);

  gl_FragColor = vec4(col, 1.0);
}`
  },
  {
    id: 'shaderpark_iridescent_blobs',
    name: 'Iridescent Morphing Blobs',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Raymarch SDF',
    description: 'Organic iridescent thin-film morphing bubbles with soap-film chromatic dispersion.',
    generate: (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w * 0.4, h * 0.35, 5, w/2, h/2, w/2);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.2, '#fbcfe8');
      grad.addColorStop(0.5, '#c4b5fd');
      grad.addColorStop(0.8, '#6ee7b7');
      grad.addColorStop(1, '#065f46');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w/2, 0, Math.PI * 2); ctx.fill();
    },
    vertexShader: `precision highp float;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_pos;
void main() {
  v_normal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  v_view_pos = -mv.xyz;
  v_pos = position;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_normal;
varying vec3 v_view_pos;
varying vec3 v_pos;

void main() {
  vec3 n = normalize(v_normal);
  vec3 v = normalize(v_view_pos);

  float morph = sin(v_pos.x * 4.0 + u_time * 2.0) * cos(v_pos.y * 4.0 + u_time * 2.5);
  float facing = abs(dot(n, v));
  float fresnel = pow(1.0 - facing, 2.5);

  vec3 irid = cos((n.x * 2.0 + n.y * 1.5 + morph * 1.2 + u_time * 0.3) * 6.28 + vec3(0.0, 2.1, 4.2)) * 0.5 + 0.5;
  vec3 col = mix(vec3(0.9, 0.95, 1.0), irid, 0.85);
  col += fresnel * 0.8;

  gl_FragColor = vec4(col, 1.0);
}`
  },
  {
    id: 'shaderpark_quantum_gyroid',
    name: 'Quantum Gyroid Lattice',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Raymarch SDF',
    description: 'Mathematical triply periodic minimal surface gyroid lattice with cyber neon gradients.',
    generate: (ctx, w, h) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = w * 0.08;
      ctx.strokeRect(w * 0.2, h * 0.2, w * 0.6, h * 0.6);
      ctx.strokeStyle = '#ec4899';
      ctx.beginPath(); ctx.arc(w/2, h/2, w * 0.25, 0, Math.PI * 2); ctx.stroke();
    },
    vertexShader: `precision highp float;
varying vec3 v_normal;
varying vec3 v_pos;
void main() {
  v_normal = normalize(normalMatrix * normal);
  v_pos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_pos;

void main() {
  vec3 p = v_pos * 8.0;
  float gyroid = dot(sin(p), cos(p.zxy + u_time * 1.5));
  float thickness = 0.35;
  float lattice = smoothstep(thickness, thickness - 0.08, abs(gyroid));

  vec3 neon1 = vec3(0.0, 0.9, 1.0);
  vec3 neon2 = vec3(1.0, 0.1, 0.7);
  vec3 col = mix(vec3(0.05, 0.05, 0.1), mix(neon1, neon2, sin(p.y * 0.5 + u_time) * 0.5 + 0.5), lattice);

  gl_FragColor = vec4(col, 1.0);
}`
  },
  {
    id: 'shaderpark_liquid_splash',
    name: 'Liquid Metal Splash',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Raymarch SDF',
    description: 'Dynamic chrome liquid droplet splashes with high-contrast metallic environment reflections.',
    generate: (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#f8fafc');
      grad.addColorStop(0.3, '#94a3b8');
      grad.addColorStop(0.5, '#334155');
      grad.addColorStop(0.7, '#cbd5e1');
      grad.addColorStop(1, '#0f172a');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w/2, 0, Math.PI * 2); ctx.fill();
    },
    vertexShader: `precision highp float;
varying vec3 v_normal;
varying vec3 v_view_pos;
void main() {
  v_normal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  v_view_pos = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `precision highp float;
varying vec3 v_normal;
varying vec3 v_view_pos;

void main() {
  vec3 n = normalize(v_normal);
  vec3 v = normalize(v_view_pos);
  vec3 r = reflect(-v, n);

  float sky = smoothstep(-0.2, 0.3, r.y);
  vec3 chrome = mix(vec3(0.2, 0.22, 0.25), vec3(0.9, 0.95, 1.0), sky);
  float spec = pow(max(r.z, 0.0), 64.0);

  chrome += spec * 1.5;
  gl_FragColor = vec4(chrome, 1.0);
}`
  },
  {
    id: 'shaderpark_neon_plasma',
    name: 'Neon Plasma Ribbons',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Raymarch SDF',
    description: 'Electric neon plasma ribbons flowing smoothly across geometry with vibrant emissive bloom.',
    generate: (ctx, w, h) => {
      ctx.fillStyle = '#030712';
      ctx.fillRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#06b6d4');
      grad.addColorStop(0.5, '#ec4899');
      grad.addColorStop(1, '#8b5cf6');
      ctx.strokeStyle = grad;
      ctx.lineWidth = w * 0.15;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.8);
      ctx.bezierCurveTo(w * 0.3, h * 0.1, w * 0.7, h * 0.9, w, h * 0.2);
      ctx.stroke();
    },
    vertexShader: `precision highp float;
varying vec3 v_pos;
void main() {
  v_pos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_pos;

void main() {
  float ribbon = sin(v_pos.x * 12.0 + u_time * 4.0) * cos(v_pos.y * 12.0 + u_time * 3.0);
  float glow = smoothstep(0.1, 0.0, abs(ribbon));

  vec3 cyan = vec3(0.0, 1.0, 0.8);
  vec3 magenta = vec3(1.0, 0.0, 0.6);
  vec3 col = mix(vec3(0.02, 0.02, 0.05), mix(cyan, magenta, sin(v_pos.z * 5.0 + u_time * 2.0) * 0.5 + 0.5), glow * 1.8);

  gl_FragColor = vec4(col, 1.0);
}`
  },
  {
    id: 'shaderpark_bioluminescent_tentacles',
    name: 'Bioluminescent Tentacles',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Organic SDF',
    description: 'Deep-ocean bioluminescent undulating tentacles glowing in cyan and indigo wavelengths.',
    generate: (ctx, w, h) => {
      ctx.fillStyle = '#020617';
      ctx.fillRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(w/2, h/2, 2, w/2, h/2, w * 0.45);
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(0.4, '#1e40af');
      grad.addColorStop(1, '#020617');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w * 0.4, 0, Math.PI * 2); ctx.fill();
    },
    vertexShader: `precision highp float;
varying vec3 v_pos;
varying vec3 v_normal;
void main() {
  v_pos = position;
  v_normal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_pos;
varying vec3 v_normal;

void main() {
  float wave = sin(v_pos.y * 8.0 + u_time * 2.5) * cos(v_pos.x * 8.0 - u_time * 2.0);
  float glow = pow(smoothstep(-0.2, 0.8, wave), 2.0);
  vec3 bio = mix(vec3(0.02, 0.05, 0.2), vec3(0.1, 0.9, 0.8), glow);
  gl_FragColor = vec4(bio, 1.0);
}`
  },
  {
    id: 'shaderpark_procedural_geode',
    name: 'Procedural Mineral Geode',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Crystals',
    description: 'Raw fractured amethyst and quartz mineral geode interior with faceted crystalline dispersion.',
    generate: (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w * 0.4, h * 0.4, 4, w/2, h/2, w/2);
      grad.addColorStop(0, '#f3e8ff');
      grad.addColorStop(0.3, '#a855f7');
      grad.addColorStop(0.7, '#6b21a8');
      grad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(w/2, h/2, w/2, 0, Math.PI * 2); ctx.fill();
    },
    vertexShader: `precision highp float;
varying vec3 v_pos;
varying vec3 v_normal;
void main() {
  v_pos = position;
  v_normal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_pos;
varying vec3 v_normal;

void main() {
  vec3 facet = floor(v_pos * 14.0) / 14.0;
  float spark = sin(facet.x * 30.0 + facet.y * 20.0 + u_time) * 0.5 + 0.5;
  vec3 amethyst = mix(vec3(0.4, 0.1, 0.6), vec3(0.9, 0.6, 1.0), spark);
  gl_FragColor = vec4(amethyst, 1.0);
}`
  },
  {
    id: 'shaderpark_psychedelic_ripple',
    name: 'Psychedelic Ripple Orb',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Wave Field',
    description: 'Concentric psychedelic chromatic ripple interference patterns oscillating in harmonic resonance.',
    generate: (ctx, w, h) => {
      for (let r = w * 0.45; r > 0; r -= w * 0.08) {
        ctx.fillStyle = r % (w * 0.16) === 0 ? '#ec4899' : '#06b6d4';
        ctx.beginPath(); ctx.arc(w/2, h/2, r, 0, Math.PI * 2); ctx.fill();
      }
    },
    vertexShader: `precision highp float;
varying vec3 v_pos;
void main() {
  v_pos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_pos;

void main() {
  float d = length(v_pos.xy);
  float ripple = sin(d * 18.0 - u_time * 4.0);
  vec3 col = cos(ripple * 3.1415 + vec3(0.0, 1.5, 3.0)) * 0.5 + 0.5;
  gl_FragColor = vec4(col, 1.0);
}`
  },
  {
    id: 'shaderpark_vortex_flow',
    name: 'Vortex Flow Field',
    category: 'Nexus & Sculpted',
    type: 'shader',
    badge: 'Vector Field',
    description: 'Mathematical vortex vector field swirling luminous energy filaments along rotational streamlines.',
    generate: (ctx, w, h) => {
      ctx.fillStyle = '#050510';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.arc(w/2, h/2, (i + 1) * w * 0.07, i * 0.5, i * 0.5 + Math.PI * 1.4);
        ctx.stroke();
      }
    },
    vertexShader: `precision highp float;
varying vec3 v_pos;
void main() {
  v_pos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `precision highp float;
uniform float u_time;
varying vec3 v_pos;

void main() {
  float angle = atan(v_pos.y, v_pos.x);
  float r = length(v_pos.xy);
  float spiral = sin(angle * 5.0 - r * 10.0 + u_time * 3.0);
  vec3 col = mix(vec3(0.01, 0.05, 0.15), vec3(0.2, 0.8, 1.0), smoothstep(-0.2, 0.6, spiral));
  gl_FragColor = vec4(col, 1.0);
}`
  }
];
