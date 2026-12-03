// Looks (materials and shaders) for the Colour menu: the list, the collections and how a look is applied.
import { REMOVED_MATCAPS } from '../../presets/removedMatcaps';
import LIT_TWINS_JSON from '../../presets/litTwins.json';
// Real pictures of the Lit finishes (scripts/make-lit-previews.mjs, owner 2026-11-20 'show accurate images').
import LIT_PREVIEW_IDS from '../../presets/litPreviews.json';
const LIT_PREVIEWS = new Set<string>(LIT_PREVIEW_IDS as string[]);
import * as THREE from 'three';
import { rgbToHex } from '../../core/colorMath';
import { ALL_MATERIAL_PRESETS, createMatCap } from '../../presets/materialPresets';
import { LIT_FINISHES, litPhysicalParams } from '../../presets/litFinishes';
import type { BrushSettings } from '../../types';

export const LOOK_COLLECTIONS: [string, string][] = [
  ['featured', 'Featured'], ['dopamine', 'Bright & bold'], ['nexus', 'Nexus & Sculpted'], ['kids', 'Kids & Dough'], ['candy', 'Candy'],
  ['stars', 'Stars & Galaxy'], ['animated', 'Animated'], ['glass', 'Glass'], ['marble', 'Marble'], ['toon', 'Toon'],
  ['metals', 'Metals'], ['clays', 'Clay'], ['livingink', 'Living Ink'], ['all', 'All looks'],
];

const QUICK_SHADER_NAMES = [
  'Flat Graphic White', 'Toon Classic 2-Tone', 'Crystal Clear Glass', 'Prism Rainbow Glass', 'Starlight Radiant Prism',
  'Polished Gold Ingot', 'Burnished Copper', 'Electric Neon Cyan', 'Hot Molten Lava', 'Toon Manga Ink & White',
];
const QUICK_SHADER_LABEL_MAP: Record<string, string> = {
  'Flat Graphic White': 'Clay', 'Toon Classic 2-Tone': 'Toon', 'Crystal Clear Glass': 'Glass', 'Prism Rainbow Glass': 'Prism',
  'Starlight Radiant Prism': 'Star', 'Polished Gold Ingot': 'Metal', 'Burnished Copper': 'Copper', 'Electric Neon Cyan': 'Glow',
  'Hot Molten Lava': 'Lava', 'Toon Manga Ink & White': 'Ink',
};
const PRESET_REPRESENTATIVE_COLORS: Record<string, string> = {
  'Flat Graphic White': '#ffffff', 'Toon Classic 2-Tone': '#e0e7ff', 'Crystal Clear Glass': '#67e8f9', 'Prism Rainbow Glass': '#f472b6',
  'Starlight Radiant Prism': '#fde047', 'Polished Gold Ingot': '#facc15', 'Burnished Copper': '#fb923c', 'Electric Neon Cyan': '#00f7ff',
  'Hot Molten Lava': '#ff4500', 'Toon Manga Ink & White': '#27272a',
};
export const DEFAULT_VERTEX_SHADER = `
precision mediump float;
varying vec3 v_normal;
varying vec2 v_uv;
void main() {
  v_normal = normalize(normalMatrix * normal);
  v_uv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export function lookLabel(name: string): string {
  const short: Record<string, string> = {
    'Rainbow Dough Swirl': 'Rainbow', 'Galaxy Cosmic Dough': 'Galaxy', 'Pastel Unicorn Dough': 'Pastel',
    'Sunset Sherbet Dough': 'Sunset', 'Chocolate Caramel Dough': 'Caramel', 'Arctic Mint Dough': 'Mint',
    'Toxic Lime Dough': 'Lime', 'Berry Smoothie Dough': 'Berry', 'Glossy Rainbow Dough': 'Glossy Rainbow',
    'Glossy Bubblegum Dough': 'Bubblegum', 'Glossy Neon Dough': 'Neon', 'Glossy Berry Dough': 'Glossy Berry',
    'Metallic Gold Dough': 'Gold', 'Metallic Silver Dough': 'Silver', 'Metallic Rose Dough': 'Rose Gold',
    'Metallic Cosmic Dough': 'Cosmic', 'Strawberry Red Dough': 'Strawberry', 'Sunshine Yellow Dough': 'Sunshine',
    'Sky Blue Dough': 'Sky', 'Lime Green Dough': 'Green', 'Tangerine Orange Dough': 'Tangerine',
    'Grape Purple Dough': 'Grape', 'Bubblegum Pink Dough': 'Pink', 'Snow White Dough': 'Snow',
    'Turquoise Magic Dough': 'Turquoise', 'Rainbow Swirl Lollipop': 'Lollipop',
  };
  if (short[name]) return short[name];
  if (QUICK_SHADER_LABEL_MAP[name]) return QUICK_SHADER_LABEL_MAP[name];
  const clean = (QUICK_SHADER_LABEL_MAP[name] || name)
    .replace(/^(Blobmixer:|MatCaps:|Animated|Toon)\s*/i, '')
    .replace(/play-?doh|playdough|dough/gi, '')
    .replace(/#[0-9a-f]+/gi, '').replace(/\s+/g, ' ').trim();
  return clean.split(' ').slice(0, 2).join(' ') || name;
}


/** Owner 2026-11-30 ('Own name for each'): shown words only; the looks keep their real names, so saved drawings still match. */
const OWN_LABELS: Record<string, string> = {
  'Deep Chrome Steel #39433A': 'Sage Chrome',
  'Deep Chrome Steel #403A34': 'Bronze Chrome',
  'Dark Chrome Steel #474643': 'Slate Chrome',
  'Dark Chrome Steel #4F4F4F': 'Black Chrome',
  'Dark Chrome Steel #5B574E': 'Teal Chrome',
  'Dark Chrome Steel #605352': 'Rose Chrome',
  'Dark Chrome Steel #647171': 'Navy Chrome',
  'Dark Chrome Steel #6D6D6D': 'Graphite Chrome',
  'Medium Chrome Steel #747A6F': 'Smoke Chrome',
  'Medium Chrome Steel #807068': 'Mocha Chrome',
  'Medium Chrome Steel #8E907C': 'Moss Chrome',
  'Medium Chrome Steel #9F9F9F': 'Silver Chrome',
  'Medium Gold Brass #BDB466': 'Pale Gold',
  'Medium Gold Brass #EDED06': 'Lemon Gold',
  'Medium Gold Brass #FBB82D': 'Honey Gold',
  'Basic Studio Gray 1': 'Grey Studio',
  'Basic Studio Gray 2': 'Brown Studio',
  'Twin Deep Chrome 1': 'Sage Chrome',
  'Twin Deep Chrome 2': 'Bronze Chrome',
  'Twin Dark Chrome 1': 'Slate Chrome',
  'Twin Dark Chrome 2': 'Black Chrome',
  'Twin Dark Chrome 3': 'Teal Chrome',
  'Twin Dark Chrome 4': 'Rose Chrome',
  'Twin Dark Chrome 5': 'Navy Chrome',
  'Twin Dark Chrome 6': 'Graphite Chrome',
  'Twin Medium Chrome 1': 'Smoke Chrome',
  'Twin Medium Chrome 2': 'Mocha Chrome',
  'Twin Medium Chrome 3': 'Moss Chrome',
  'Twin Medium Chrome 4': 'Silver Chrome',
  'Twin Medium Gold 1': 'Pale Gold',
  'Twin Medium Gold 2': 'Lemon Gold',
  'Twin Medium Gold 3': 'Honey Gold',
  'Twin Basic Studio 1': 'Grey Studio',
  'Twin Basic Studio 2': 'Brown Studio',
  'Vivid Dichroic sunset': 'Vivid Sunset',
  'Vivid Dichroic ice': 'Vivid Ice',
  'Vivid Dichroic hot': 'Vivid Hot',
  'Vivid Dichroic cold': 'Vivid Cold',
  'Ref Iridescent lamp': 'Iridescent Lamp',
  'Ref Iridescent pearl': 'Iridescent Pearl',
  'Ref Sheen chair (blue)': 'Blue Sheen',
  'Ref Sheen velvet (wine)': 'Wine Velvet',
  'Ref Glass flower pink': 'Pink Petal',
  'Ref Glass flower aqua': 'Aqua Petal',
  'Ref Glass + alpha (faded)': 'Faded Glass',
  'Ref Glass + alpha (ghost)': 'Ghost Glass',
};

/** Compact labels for the three-column Material grid. Saved looks keep their full names. */
export function materialTileLabel(name: string): string {
  // Twin / Dichroic / Glaze tiles sit in their own group (concept C), so the group word is left off the tile.
  const compact = name.replace(/^(Twin|Dichroic|Glaze)( ·)? /, '').replace(/^(Studio|Shake) /, '');
  if (OWN_LABELS[name]) return OWN_LABELS[name];
  if (name === 'Shake Ceramic') return 'Glazed';
  // A word with a hyphen (Purple-Gold) must not break across lines at the hyphen: use a non-breaking hyphen.
  // Owner 2026-11-30 ('Make up a shorter name'): these two were wider than their tiles.
  const label = ({ 'Luminescent Milk': 'Moon Milk', 'Marshmallow Puffy': 'Soft Puff' } as Record<string, string>)[lookLabel(compact)] ?? lookLabel(compact);
  return label.replace(/-/g, '‑');
}

const litId = (name: unknown) => 'lit_' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_');
/** Lit finishes: real lit materials (they react to the scene lights), unlike the painted MatCap pictures. */
const LIT_PRESETS: any[] = (LIT_FINISHES as any[]).map((e) => {
  const [name, , kind, colour, rough] = e;
  const own = colour || '#cf5b52';
  const metal = kind === 'metal';
  return {
    id: litId(name), name: String(name).replace(/\s*[·]\s*/g, ' '), category: 'Lit finish', type: 'lit',
    ...(LIT_PREVIEWS.has(litId(name)) ? { url: `${import.meta.env.BASE_URL}lit-previews/${litId(name)}.webp` } : {}),
    finish: e, color: own,
    // Menu picture: a small ball with a highlight, drawn by hand (the real finish is drawn by the lights).
    generate: (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const c = new THREE.Color(own);
      const dark = '#' + c.clone().multiplyScalar(metal ? 0.18 : 0.45).getHexString();
      const light = '#' + c.clone().lerp(new THREE.Color('#ffffff'), metal ? 0.55 : 0.3).getHexString();
      const g = ctx.createRadialGradient(w * 0.38, h * 0.34, w * 0.04, w * 0.5, h * 0.5, w * 0.48);
      g.addColorStop(0, light); g.addColorStop(0.5, own); g.addColorStop(1, dark);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2); ctx.fill();
      const hl = ctx.createRadialGradient(w * 0.36, h * 0.3, 0, w * 0.36, h * 0.3, w * (rough < 0.3 ? 0.14 : 0.24));
      hl.addColorStop(0, 'rgba(255,255,255,' + (rough < 0.3 ? 0.95 : 0.55) + ')'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2); ctx.fill();
    },
  };
});

/** Every look once, quick favourites first. Two looks with one name would always highlight the first, so twins are skipped. */
export const ALL_LOOKS: any[] = (() => {
  const ids = new Set<string>();
  const names = new Set<string>();
  const ordered: any[] = [];
  const add = (preset: any) => {
    if (!preset || ids.has(preset.id) || names.has(preset.name)) return;
    ids.add(preset.id); names.add(preset.name); ordered.push(preset);
  };
  QUICK_SHADER_NAMES.forEach((name) => add((ALL_MATERIAL_PRESETS as any[]).find((p) => p.name === name)));
  (ALL_MATERIAL_PRESETS as any[]).forEach(add);
  LIT_PRESETS.forEach(add);
  return ordered;
})();

const has = (text: string, words: string[]) => words.some((w) => text.includes(w));

function inCollection(preset: any, collection: string): boolean {
  const name = preset.name.toLowerCase();
  const cat: string = preset.category || '';
  // Lit finishes live under Shaded on the Colour tab, not in the Material collections.
  if (preset.type === 'lit') return collection === 'lit';
  // Water looks are left out on purpose (owner request).
  if (has(name, ['water', 'ocean', 'sea']) || cat.toLowerCase().includes('water')) return false;
  switch (collection) {
    case 'featured': return QUICK_SHADER_NAMES.includes(preset.name);
    case 'lit': return preset.type === 'lit';
    case 'dopamine': return ['Iridescent', 'Candy', 'Holographic', 'Kids Toy', 'Stars'].some((c) => cat.includes(c));
    case 'kids':
      if (name.includes('skin')) return false;
      return cat.includes('Kids Toy') || has(preset.id, ['playdoh', 'playdough', 'toy'])
        || has(name, ['dough', 'creamsicle', 'speedster', 'alien slime']) || (name.includes('rainbow') && name.includes('clay'));
    case 'candy': return cat.includes('Candy') || has(name, ['candy', 'gummy', 'lollipop', 'donut', 'marshmallow', 'pop', 'cherry', 'creamsicle', 'slime']);
    case 'stars': return cat.includes('Stars') || has(name, ['star', 'galaxy', 'nebula', 'supernova', 'glitter', 'space']);
    case 'animated': return cat.includes('Animated') || preset.type === 'shader' || preset.type === 'effect';
    case 'glass': return cat.includes('Glass') || has(name, ['glass', 'crystal', 'prism']);
    case 'marble': return cat.includes('Marble') || has(name, ['marble', 'travertine', 'terrazzo', 'lapis', 'onyx', 'ebru']);
    case 'metals': return cat.includes('Metal') || cat.includes('Gold');
    case 'clays': return cat.includes('Clay') || cat.includes('Earth') || cat.includes('Toy');
    case 'toon': return cat.includes('Toon');
    case 'livingink': return cat.includes('Living Ink');
    case 'nexus': return cat.includes('Nexus') || preset.id.startsWith('nexus_') || preset.id.startsWith('shaderpark_');
    default: return true;
  }
}

/** Looks in a collection, one per short name so the grid never shows near-identical twins. */
const FEATURED: Record<string, string[]> = {
  featured: ['Polished Gold Ingot', 'Electric Neon Cyan', 'Hot Molten Lava', 'Toon Classic 2-Tone', 'Crystal Clear Glass', 'Burnished Copper',
    'Starlight Radiant Prism', 'Flat Graphic White', 'Prism Rainbow Glass', 'Toon Manga Ink & White'],
  dopamine: ['Starlight Radiant Prism', 'Rainbow Dough Swirl', 'Galaxy Cosmic Dough', 'Pastel Unicorn Dough', 'Sunset Sherbet Dough', 'Glossy Bubblegum Dough'],
  kids: ['Rainbow Dough Swirl', 'Pastel Unicorn Dough', 'Sunset Sherbet Dough', 'Arctic Mint Dough', 'Berry Smoothie Dough', 'Glossy Bubblegum Dough'],
};

export function looksIn(collection: string): any[] {
  const seen = new Set<string>();
  const list = ALL_LOOKS.filter((preset) => {
    if (!inCollection(preset, collection)) return false;
    const label = lookLabel(preset.name).toLowerCase();
    if (seen.has(label)) return false;
    seen.add(label);
    return true;
  });
  const featured = FEATURED[collection] ?? [];
  const rank = (p: any) => { const i = featured.indexOf(p.name); return i < 0 ? featured.length : i; };
  return list.sort((a, b) => rank(a) - rank(b));
}

export function lookPreviewUrl(preset: any): string | undefined {
  return preset.url || (typeof preset.generate === 'function' ? createMatCap(preset.generate) : undefined);
}

/** Painted (MatCap) looks can be tinted; moving shaders draw their own colours. */
export const canTint = (preset: any): boolean => !!preset && preset.type !== 'shader' && preset.type !== 'effect' && preset.type !== 'lit';

/** Tint choices: the first one shows the look as painted. */
export const LOOK_TINTS: [string, string][] = [['#ffffff', 'As painted'], ['#f2c66d', 'Warm gold'], ['#e0a18a', 'Rose'], ['#a8c8ff', 'Cool blue']];

/** One short word under the big preview: what kind of look it is. */
export function lookKind(preset: any): string {
  if (!preset) return '';
  if (preset.type === 'effect' || preset.type === 'shader') return 'Moving';
  if (preset.type === 'lit') return 'Lit';
  const cat: string = preset.category || '';
  const kinds: [string, string][] = [['Metal', 'Metal'], ['Gold', 'Metal'], ['Glass', 'Glass'], ['Toon', 'Toon'], ['Clay', 'Clay'], ['Marble', 'Marble'], ['Candy', 'Candy'], ['Stars', 'Stars'], ['Kids Toy', 'Dough']];
  return kinds.find(([c]) => cat.includes(c))?.[1] ?? 'Painted';
}

interface ApplyContext {
  target: 'brush' | 'model';
  /** Hex the painted look is multiplied by; white or unset = as painted. */
  tint?: string;
  onChangeColor: (hex: string) => void;
  onApplyBrushSettings?: (settings: Partial<BrushSettings>) => void;
  onApplyToModel?: (material: THREE.Material) => void;
}

/**
 * Owner 2026-11-20: 'if you pick glass or a transparent material it should automatically adapt the required transparency'.
 * See-through looks (by name or category) draw see-through; every other look is solid.
 */
export function lookOpacity(preset: any): number {
  // Lit twins and dichroics are never faded: glass twins are real see-through glass (transmission) instead (2026-11-20).
  if (preset?.type === 'lit' && (['Matcap twins', 'Dichroic'].includes(preset?.finish?.[1]) || String(preset?.finish?.[1]).startsWith('Glaze'))) return 1;
  const text = `${preset?.name ?? ''} ${preset?.category ?? ''}`.toLowerCase();
  if (/frost|frosted|misty|haze/.test(text)) return 0.65;
  if (/glass|crystal|bubble|clear|ice|icy|water|liquid|jelly|ghost|transparent|resin|prism|diamond|soap/.test(text)) return 0.45;
  return 1;
}

/** Applies a look to the brush (or the selected model). A look replaces the whole authored appearance. */
export function applyLook(preset: any, ctx: ApplyContext): void {
  const representative = preset.color || PRESET_REPRESENTATIVE_COLORS[preset.name] || '#00f7ff';
  const previewUrl = lookPreviewUrl(preset);
  const brush = ctx.target === 'brush';
  const base = { opacity: lookOpacity(preset), patternType: 'none' as const, activeLookName: preset.name, roughness: 0.35, metalness: 0, lookTint: undefined, litFinish: undefined as string | undefined };

  if (preset.type === 'lit') {
    const params = litPhysicalParams(preset.finish, new THREE.Color(preset.color), THREE);
    if (brush) {
      ctx.onChangeColor(preset.color);
      ctx.onApplyBrushSettings?.({ ...base, materialType: 'shaded', litFinish: preset.finish[0], shaderEffect: undefined, customShader: undefined,
        matcapUrl: undefined, previewUrl: lookPreviewUrl(preset), matcapTexture: undefined, color: preset.color, solidColor: preset.color,
        roughness: params.roughness ?? 0.35, metalness: params.metalness ?? 0, emissiveIntensity: 0 });
    } else {
      ctx.onApplyToModel?.(new THREE.MeshPhysicalMaterial(params));
    }
    return;
  }

  if (preset.type === 'effect') {
    if (!brush) return;
    ctx.onChangeColor(representative);
    ctx.onApplyBrushSettings?.({ ...base, materialType: 'animated_fx', shaderEffect: preset.effect, customShader: undefined,
      matcapUrl: previewUrl, previewUrl, matcapTexture: undefined, color: representative, solidColor: representative, emissiveIntensity: 1.5 });
    return;
  }
  if (preset.type === 'shader') {
    if (brush) {
      ctx.onChangeColor(representative);
      ctx.onApplyBrushSettings?.({ ...base, materialType: 'animated_fx', shaderEffect: 'anime_cel',
        customShader: { id: preset.id, name: preset.name, vertexShader: preset.vertexShader, fragmentShader: preset.fragmentShader },
        color: representative, solidColor: representative, emissiveIntensity: 1, matcapUrl: previewUrl, previewUrl, matcapTexture: undefined });
    } else {
      ctx.onApplyToModel?.(new THREE.ShaderMaterial({
        vertexShader: preset.vertexShader || DEFAULT_VERTEX_SHADER,
        fragmentShader: preset.fragmentShader,
        uniforms: {
          u_time: { value: 0 }, time: { value: 0 }, iTime: { value: 0 }, uTime: { value: 0 },
          u_resolution: { value: new THREE.Vector2(512, 512) }, resolution: { value: new THREE.Vector2(512, 512) },
          iResolution: { value: new THREE.Vector3(512, 512, 1) },
          u_mouse: { value: new THREE.Vector2(0, 0) }, iMouse: { value: new THREE.Vector4(0, 0, 0, 0) },
          uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
        },
        transparent: true,
        side: THREE.DoubleSide,
      }));
    }
    return;
  }

  const useMatcap = (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, url?: string) => {
    const texture = new THREE.CanvasTexture(canvas);
    // Ordinary sRGB picture: shows the same colours as the menu picture.
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    let authored = representative;
    try {
      const px = context.getImageData(256, 256, 1, 1).data;
      if (px[3] > 0 && (px[0] > 0 || px[1] > 0 || px[2] > 0)) authored = rgbToHex(px[0], px[1], px[2]);
    } catch { /* tainted canvas: keep the representative colour */ }
    if (brush) {
      ctx.onChangeColor(authored);
      ctx.onApplyBrushSettings?.({ ...base, materialType: 'matcap', matcapUrl: url, previewUrl: url, matcapTexture: texture,
        customShader: undefined, shaderEffect: undefined, color: authored, solidColor: authored, roughness: 0.5, lookTint: ctx.tint,
        emissiveIntensity: preset.name?.toLowerCase().includes('glow') || preset.category === 'Bright Colors' ? 1.0 : 0 });
    } else {
      ctx.onApplyToModel?.(new THREE.MeshMatcapMaterial({ matcap: texture, color: new THREE.Color(ctx.tint || '#ffffff'), toneMapped: false }));
    }
  };
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const context = canvas.getContext('2d');
  if (!context) return;
  if (typeof preset.generate === 'function') {
    preset.generate(context, 512, 512);
    useMatcap(canvas, context, canvas.toDataURL('image/png'));
  } else if (preset.url) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => { context.drawImage(image, 0, 0, 512, 512); useMatcap(canvas, context, preset.url); };
    image.src = preset.url;
  }
}

/** The Lit finishes shown under Shaded on the Colour tab. */
export const LIT_LOOKS: any[] = ALL_LOOKS.filter((look) => look.type === 'lit');

/** Owner 2026-11-14: the Material tab has two tabs only. Matcap = the matcaps and moving shaders worth keeping; Lit = the Lit finishes without metals. */
const CROSSED_LOOKS = ['liquid wobble', 'golden swarm', 'quantum gyroid', 'liquid metal', 'neon plasma', 'bioluminescent tentacles', 'vortex flow', 'electric arc', 'psychedelic plasma',
  'prismatic dichroic', 'diamond facet', 'arcane caustics', 'prismatic instanced', 'anime beach', 'magic glitter', 'hologram scan', 'x-ray'];
const METAL_NAME = /chrome|gold|silver|copper|brass|bronze|steel|iron|aluminium|aluminum|nickel|platinum|titanium|zinc|metal|pure |tin|lead|cobalt|mercury|rhodium/i;
const PLAIN_FAMILY = /MatCaps: (Blue|Green|Obsidian|Red|Orange|Purple|Clay|Pearl)/;
function spreadOf(category: string, n: number): any[] {
  const list = ALL_LOOKS.filter((l) => l.type === 'matcap' && String(l.category).includes(category));
  const hex = (l: any) => parseInt((String(l.name).match(/#([0-9A-F]{6})/i) || [, '000000'])[1], 16);
  list.sort((a, b) => hex(a) - hex(b));
  return Array.from({ length: Math.min(n, list.length) }, (_, k) => list[Math.round(k * (list.length - 1) / Math.max(1, n - 1))]);
}
/** The 125 grey metals and 19 golds are near-identical colour steps, so only a spread from dark to bright stays. */
export function lookKindList(kind: string): any[] {
  const notCrossed = (l: any) => !CROSSED_LOOKS.includes(String(l.name).toLowerCase()) && !CROSSED_LOOKS.includes(lookLabel(l.name).toLowerCase());
  // Matcap twins and Dichroic looks (owner 2026-11-20) always show, chrome and gold twins included.
  if (kind === 'lit') return ALL_LOOKS.filter((l) => l.type === 'lit' && (l.finish?.[1] === 'Matcap twins' || l.finish?.[1] === 'Dichroic' || String(l.finish?.[1]).startsWith('Glaze') || (l.finish?.[2] !== 'metal' && !METAL_NAME.test(String(l.name)) && !['Fur & grass', 'Reference fuzz', 'Sponge & bobble'].includes(l.finish?.[1]))));
  const metals = new Set([...spreadOf('Metals & Chrome', 14), ...spreadOf('Gold & Amber', 6)]);
  return ALL_LOOKS.filter((l) => l.type !== 'lit' && notCrossed(l) && !REMOVED_MATCAPS.has(l.id) && (l.type !== 'matcap'
    || (!PLAIN_FAMILY.test(String(l.category)) && (!/Metals & Chrome|Gold & Amber/.test(String(l.category)) || metals.has(l)))));
}

/**
 * Owner 2026-11-20 (Material menu concept C): Painted and Lit each have their own groups, and the grid shows one group.
 * Painted (matcaps and moving looks): glass, bright, metal, matte (toon too), moving.
 * Lit (real light): glass (real see-through glass twins, Glaze gels), dichroic, neon (Glaze neon and shimmer),
 * paint (Glaze paint finishes and the other Lit finishes), twins (the matcap twins).
 */
export const PAINTED_GROUPS = ['glass', 'bright', 'metal', 'matte', 'moving'] as const; // toon looks sit in Matte (a row holds 5 buttons)
export const LIT_GROUPS = ['glass', 'dichroic', 'neon', 'paint', 'twins'] as const;
const GLASS_TWIN_MATCAPS = new Set((LIT_TWINS_JSON as any[]).filter((t) => t.glass).map((t) => t.matcapId));
const GLASS_TWIN_NAMES = new Set((LIT_TWINS_JSON as any[]).filter((t) => t.glass).map((t) => t.name));
export function lookGroup(look: any): string {
  if (!look) return '';
  if (look.type === 'lit') {
    const group = String(look.finish?.[1] ?? '');
    if (GLASS_TWIN_NAMES.has(look.finish?.[0]) || group === 'Glaze · See-through gel') return 'glass';
    if (group === 'Dichroic') return 'dichroic';
    if (group === 'Glaze · Neon & shimmer') return 'neon';
    if (group === 'Matcap twins') return 'twins';
    return 'paint';
  }
  if (look.type === 'shader' || look.type === 'effect') return 'moving';
  const cat = String(look.category ?? '');
  if (look.id === 'glass_milk_opal') return 'bright';
  if (GLASS_TWIN_MATCAPS.has(look.id) || /Glass & Crystal/.test(cat)) return 'glass';
  if (/Metals & Chrome|Gold & Amber|Metal/.test(cat)) return 'metal';
  if (/Toon/.test(cat)) return 'matte';
  if (/Clay|Matte|Gems|Organic/.test(cat)) return 'matte';
  if (/Animated/.test(cat)) return 'moving';
  return 'bright';
}
