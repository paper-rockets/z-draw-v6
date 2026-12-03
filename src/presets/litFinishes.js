// Lit finishes for the Material tab (the Squishy Shake finishes: metals, paints, rubber, ceramic, glows). They are real lit materials:
// they react to the scene lights and shadows, unlike the painted MatCap pictures. Taken from the Squishy Shake finish list on 2026-11-14
// (E:Z Current ProjectsSquishy Shake Cleansandboxshakeeditor-finishes.js) with the same removals (no see-through, fur, sponge, pure-metal groups).
// Entry: [name, group, kind, colour, roughness, extras]. extras: i iridescence, s sheen, c clearcoat, g glow, ior, raw (exact values).
import LIT_TWINS from './litTwins.json';
import GLAZE_PAINTS from './glazePaints.json';
import { litGradientHooks } from './litGradient.js';
import { transmissionLookHooks } from './transmissionLook.js';
import { matcapLitHooks, loadMatcapTexture, MATCAP_LIT_DEFAULTS } from './matcapLit.js';
import { ALL_MATERIAL_PRESETS } from './materialPresets.js';
const ALL_FINISHES = [
    ['Studio Glass', 'Material families', 'glass', '', 0, {}],
    ['Studio Frosted', 'Material families', 'frosted', '', .42, {}],
    ['Studio Glitter', 'Material families', 'glitter', '', .12, {}],
    ['Studio Liquid', 'Material families', 'liquid', '', 0, {}],
    ['Studio Metal', 'Material families', 'metal', '#f5f6f6', .22, {}],
    ['Studio Ceramic', 'Material families', 'ceramic', '#e8e2d9', .62, {}],
    ['Studio Plastic', 'Material families', 'plastic', '#cf5b52', .24, {}],
    ['Skewer Glass', 'Skewer', 'glass', '', 0, { ior: 1.45 }],
    ['Assembly · Pale Blue', 'Assembly', 'glass', '#a6cbee', 0, { ior: 1.5 }],
    ['Assembly · Cobalt', 'Assembly', 'glass', '#4d7be6', 0, { ior: 1.5 }],
    ['Assembly · Violet', 'Assembly', 'glass', '#8b6cf0', 0, { ior: 1.5 }],
    ['Assembly · Periwinkle', 'Assembly', 'glass', '#6f95f0', 0, { ior: 1.5 }],
    ['Assembly · Orange', 'Assembly', 'glass', '#e9683c', 0, { ior: 1.5 }],
    ['Staircase · Tread 1', 'Staircase', 'glass', '', 0, { ior: 1.47 }],
    ['Slime · Lime', 'Slimes', 'liquid', '#8ede3c', 0, { i: .26, ior: 1.38 }],
    ['Slime · Pink', 'Slimes', 'liquid', '#f04fae', 0, { i: .26, ior: 1.38 }],
    ['Slime · Cyan', 'Slimes', 'liquid', '#3fd2e6', 0, { i: .26, ior: 1.38 }],
    ['Slime · Orange', 'Slimes', 'liquid', '#ff9130', 0, { i: .26, ior: 1.38 }],
    ['Slime · Violet', 'Slimes', 'liquid', '#9a5ff0', 0, { i: .26, ior: 1.38 }],
    ['Slime · Yellow', 'Slimes', 'liquid', '#f5d63c', 0, { i: .26, ior: 1.38 }],
    ['Slime · Coral', 'Slimes', 'liquid', '#ff5f7a', 0, { i: .26, ior: 1.38 }],
    ['Reactions · Density', 'Reactions', 'glass', '', 0, { ior: 1.45 }],
    ['Reactions · Ior', 'Reactions', 'glass', '', 0, { ior: 1.03 }],
    ['Reactions · Dispersion', 'Reactions', 'glass', '', 0, { ior: 1.45 }],
    ['Reactions · Lens', 'Reactions', 'glass', '', 0, { ior: 1.45 }],
    ['Reactions · Rim', 'Reactions', 'glass', '', 0, { ior: 1.45 }],
    ['Reactions · Specular', 'Reactions', 'glass', '', 0, { ior: 1.45 }],
    ['Reactions · Saturation', 'Reactions', 'glass', '', 0, { ior: 1.45 }],
    ['Reactions · Emission', 'Reactions', 'glass', '', 0, { ior: 1.45, g: .3 }],
    ['Reactions · Ripple', 'Reactions', 'liquid', '', 0, { ior: 1.33 }],
    ['Reactions · Iridescence', 'Reactions', 'glass', '', 0, { ior: 1.45, i: .6 }],
    ['Reactions · Film (Nm)', 'Reactions', 'glass', '', 0, { ior: 1.45, i: .85 }],
    ['Prism · Prism', 'Prism', 'glass', '#eef1f6', 0, { ior: 1.645 }],
    ['Knot · Knot', 'Knot', 'glass', '#eef1f6', 0, { ior: 1.5, i: .75 }],
    ['Aperture · Jade Outer Lens', 'Aperture', 'glass', '#5dafa0', 0, { ior: 1.46 }],
    ['Aperture · Opal Middle Lens', 'Aperture', 'glass', '#c4e6df', 0, { ior: 1.46, i: .12 }],
    ['Aperture · Amber Inner Lens', 'Aperture', 'glass', '#e8b974', 0, { ior: 1.46 }],
    ['Aperture · Brass Core', 'Aperture', 'metal', '#e0ba78', .32, {}],
    ['Studio Silver', 'Metals', 'metal', '#fefdfb', .22, {}],
    ['Studio Aluminium', 'Metals', 'metal', '#f5f6f6', .22, {}],
    ['Studio Gold', 'Metals', 'metal', '#ffdb98', .22, {}],
    ['Studio Copper', 'Metals', 'metal', '#ffd3c0', .22, {}],
    ['Studio Chromium', 'Metals', 'metal', '#c4c5c4', .22, {}],
    ['Studio Iron', 'Metals', 'metal', '#f3f1e9', .22, {}],
    ['Studio Nickel', 'Metals', 'metal', '#dad1c5', .22, {}],
    ['Studio Platinum', 'Metals', 'metal', '#faf7ea', .22, {}],
    ['Studio Titanium', 'Metals', 'metal', '#b2a9a2', .22, {}],
    ['Studio Zinc', 'Metals', 'metal', '#f1f0ee', .22, {}],
    ['Fur Three.js · Soft fuzz', 'Fur & grass', 'fur', '#89b848', .85, { t: '#b9ee71' }],
    ['WebGL Fur · Dense coat', 'Fur & grass', 'fur', '#b77f46', .85, { t: '#e5bc82' }],
    ['Fur Shader · Grass blades', 'Fur & grass', 'fur', '#3f8a23', .9, { t: '#a7d85b' }],
    ['Soft Fuzz · Lime', 'Reference fuzz', 'fur', '#b8ed59', 1, { t: '#d8f58a' }],
    ['Soft Fuzz · Peach', 'Reference fuzz', 'fur', '#f4cdb5', 1, { t: '#edf4ff' }],
    ['Soft Fuzz · Mint', 'Reference fuzz', 'fur', '#a7dda3', 1, { t: '#d1efb7' }],
    ['Soft Fuzz · Blue', 'Reference fuzz', 'fur', '#6e88e8', 1, { t: '#a9b9ff' }],
    ['Sponge · Orange', 'Sponge & bobble', 'fur', '#f5893a', .95, { t: '#ffc08a', f: 'porous' }],
    ['Sponge · Pink', 'Sponge & bobble', 'fur', '#f2a6c8', .95, { t: '#ffe0ee', f: 'porous' }],
    ['Sponge · Blue', 'Sponge & bobble', 'fur', '#7a9cf0', .95, { t: '#c4d4ff', f: 'porous' }],
    ['Sponge · Lime', 'Sponge & bobble', 'fur', '#b6e84a', .95, { t: '#e4fa9a', f: 'porous' }],
    ['Sponge · Yellow', 'Sponge & bobble', 'fur', '#f2e24a', .95, { t: '#fff6a0', f: 'porous' }],
    ['Bobble pile · Lime', 'Sponge & bobble', 'fur', '#c8ec3c', 1, { t: '#eaff8a', f: 'felt' }],
    ['Bobble pile · Blue', 'Sponge & bobble', 'fur', '#7088ea', 1, { t: '#b6c4ff', f: 'felt' }],
    ['Bobble pile · Coral', 'Sponge & bobble', 'fur', '#f59a8a', 1, { t: '#ffd8cc', f: 'felt' }],
    ['Shake · Woven', 'Shake box', 'plastic', '#c9a27a', .85, { f: 'woven' }],
    ['Shake · Porous', 'Shake box', 'ceramic', '#ec8b7c', .9, { f: 'porous' }],
    ['Shake · Felt', 'Shake box', 'ceramic', '#e0137f', 1, { s: 1, f: 'felt' }],
    ['Shake · Yarn', 'Shake box', 'ceramic', '#7fa7e0', .6, { s: .6, f: 'yarn' }],
    ['Shake · Ribbed', 'Shake box', 'plastic', '#e8743f', .45, { f: 'ribbed' }],
    ['Shake · Speckle', 'Shake box', 'ceramic', '#f3e6cf', .75, { f: 'speckle' }],
    ['Shake · Ceramic', 'Shake box', 'plastic', '#d9d6cc', .28, { c: 1, f: 'ceramic' }],
    ['Shake · Metal', 'Shake box', 'metal', '#e0b24a', .24, { f: 'metal' }],
    ['Shake · Pearl', 'Shake box', 'plastic', '#f2dce8', .22, { i: .6, c: 1, f: 'pearl' }],
    ['Shake · Jelly', 'Shake box', 'plastic', '#ff6fa8', .12, { c: 1, g: .55, f: 'jelly' }],
    ['Shake · Glossy', 'Shake box', 'plastic', '#ff7aa8', .14, { c: 1 }],
    ['Shake · Chrome', 'Shake box', 'metal', '#d8dbe0', .24, {}],
    ['Shake · Pearl sheen', 'Shake box', 'plastic', '#f4e4ee', .28, { i: 1, c: 1 }],
    ['Shake · Satin gel', 'Shake box', 'plastic', '#8fd3c7', .2, { s: 1, c: 1, g: .14 }],
    ['Shake · Glass', 'Shake box', 'glass', '#f59ac0', 0, {}],
    // Owner 2026-11-06: "also need chrome, glass, dichroic". Drawn by studio-material.js (glass = solid crystal look, not see-through).
    ['Vivid · Chrome', 'Vivid', 'metal', '#f2f4f8', .05, {}],
    ['Vivid · Oil-slick chrome', 'Vivid', 'metal', '#6a5a4a', .08, {}],
    ['Vivid · Candy red paint', 'Vivid', 'plastic', '#c0102a', .3, { c: 1 }],
    ['Vivid · Navy paint', 'Vivid', 'plastic', '#1a2a8a', .3, { c: 1 }],
    ['Vivid · Pearl white paint', 'Vivid', 'plastic', '#f0ece6', .3, { c: 1 }],
    ['Vivid · Blue glass', 'Vivid', 'plastic', '#3f66f2', 0, { c: 1 }],
    ['Vivid · Violet glass', 'Vivid', 'plastic', '#9a46f2', 0, { c: 1 }],
    ['Vivid · Ruby glass', 'Vivid', 'plastic', '#ee2a3c', 0, { c: 1 }],
    ['Vivid · Clear glass', 'Vivid', 'plastic', '#e6ecf6', 0, { c: 1 }],
    ['Vivid · Dichroic', 'Vivid', 'plastic', '#2a5bff', .02, { c: 1 }],
    ['Vivid · Dichroic sunset', 'Vivid', 'plastic', '#ff2aa0', .02, { c: 1 }],
    ['Vivid · Dichroic ice', 'Vivid', 'plastic', '#10d8e8', .02, { c: 1 }],
    ['Vivid · Dichroic hot', 'Vivid', 'plastic', '#ff3d8a', .02, { c: 1 }],
    ['Vivid · Dichroic cold', 'Vivid', 'plastic', '#1f8fff', .02, { c: 1 }],
    ['Ref · Iridescent lamp', 'Reference looks', 'plastic', '#d8c7a4', .12, { raw: (T) => ({ iridescence: 1, iridescenceIOR: 1.3, iridescenceThicknessRange: [100, 400], metalness: .55, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: 1.5 }) }],
    ['Ref · Iridescent pearl', 'Reference looks', 'plastic', '#f1ece8', .18, { raw: (T) => ({ iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [250, 700], clearcoat: 1, clearcoatRoughness: .08, envMapIntensity: 1.3 }) }],
    ['Ref · Sheen chair (blue)', 'Reference looks', 'plastic', '#2d5f8e', .85, { raw: (T, c) => ({ sheen: 1, sheenRoughness: .3, sheenColor: c.clone().lerp(new T.Color('#ffffff'), .6), metalness: 0 }) }],
    ['Ref · Sheen velvet (wine)', 'Reference looks', 'plastic', '#8a1f3d', .9, { raw: (T, c) => ({ sheen: 1, sheenRoughness: .22, sheenColor: new T.Color('#ff9bb8'), metalness: 0 }) }],
    ['Ref · HDR refractive glass', 'Reference looks', 'plastic', '#dfe8f2', .0, { raw: (T) => ({ transmission: 1, thickness: 1.4, ior: 1.5, dispersion: 0, roughness: 0, clearcoat: 1, clearcoatRoughness: .03, attenuationColor: new T.Color('#dfe8f2'), attenuationDistance: 3, color: new T.Color('#ffffff'), metalness: 0 }) }],
    ['Ref · Glass flower pink', 'Reference looks', 'plastic', '#ff8fb8', .02, { raw: (T) => ({ transmission: 1, thickness: 2, ior: 1.45, dispersion: 9, roughness: 0.02, clearcoat: 1, clearcoatRoughness: .03, attenuationColor: new T.Color('#ff7aa8'), attenuationDistance: 1.5, color: new T.Color('#ffffff'), metalness: 0 }) }],
    ['Ref · Glass flower aqua', 'Reference looks', 'plastic', '#7fe0e8', .02, { raw: (T) => ({ transmission: 1, thickness: 2, ior: 1.45, dispersion: 9, roughness: 0.02, clearcoat: 1, clearcoatRoughness: .03, attenuationColor: new T.Color('#5fd6e0'), attenuationDistance: 1.5, color: new T.Color('#ffffff'), metalness: 0 }) }],
    ['Ref · Glass + alpha (faded)', 'Reference looks', 'plastic', '#bfe3ff', .04, { raw: (T) => ({ transmission: 1, thickness: 1.2, ior: 1.5, roughness: 0.04, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: .03, attenuationColor: new T.Color('#9fd0ff'), attenuationDistance: 2, color: new T.Color('#ffffff'), metalness: 0, depthWrite: false }) }],
    ['Ref · Glass + alpha (ghost)', 'Reference looks', 'plastic', '#ffc2d8', .04, { raw: (T) => ({ transmission: 1, thickness: 1.2, ior: 1.5, roughness: 0.04, transparent: true, opacity: 0.28, clearcoat: 1, clearcoatRoughness: .03, attenuationColor: new T.Color('#ff9fc4'), attenuationDistance: 2, color: new T.Color('#ffffff'), metalness: 0, depthWrite: false }) }],
    ['Metal · Chrome', 'Real metals', 'metal', '#f4f6fa', .03, {}],
    ['Metal · Gold', 'Real metals', 'metal', '#ffc23d', .1, {}],
    ['Metal · Brushed gold', 'Real metals', 'metal', '#f2b84a', .38, {}],
    ['Metal · Bronze', 'Real metals', 'metal', '#c4803c', .22, {}],
    ['Metal · Brushed steel', 'Real metals', 'metal', '#c9ccd1', .4, {}],
    ['Pure · Aluminum', 'Pure metals', 'metal', '#f5f6f6', .25, {}],
    ['Pure · Aluminum (Anodized Red)', 'Pure metals', 'metal', '#cb0000', .25, {}],
    ['Pure · Beryllium', 'Pure metals', 'metal', '#c2c1c1', .25, {}],
    ['Pure · Brass', 'Pure metals', 'metal', '#f5e4ae', .25, {}],
    ['Pure · Bronze', 'Pure metals', 'metal', '#e1bb82', .25, {}],
    ['Pure · Cesium', 'Pure metals', 'metal', '#dcc486', .25, {}],
    ['Pure · Chromium', 'Pure metals', 'metal', '#d3d8da', .25, {}],
    ['Pure · Cobalt', 'Pure metals', 'metal', '#dadad6', .25, {}],
    ['Pure · Copper', 'Pure metals', 'metal', '#f7cfbf', .25, {}],
    ['Pure · Germanium', 'Pure metals', 'metal', '#bcbeb6', .25, {}],
    ['Pure · Gold', 'Pure metals', 'metal', '#ffe496', .25, {}],
    ['Pure · Gold (Rose)', 'Pure metals', 'metal', '#ffddce', .25, {}],
    ['Pure · Gold (White)', 'Pure metals', 'metal', '#f9f7f1', .25, {}],
    ['Pure · Iridium', 'Pure metals', 'metal', '#e0deda', .25, {}],
    ['Pure · Iron', 'Pure metals', 'metal', '#c0bebb', .25, {}],
    ['Pure · Lead', 'Pure metals', 'metal', '#cfd1d9', .25, {}],
    ['Pure · Lithium', 'Pure metals', 'metal', '#f5f2e8', .25, {}],
    ['Pure · Magnesium', 'Pure metals', 'metal', '#fafaf9', .25, {}],
    ['Pure · Manganese', 'Pure metals', 'metal', '#cccac7', .25, {}],
    ['Pure · Mercury', 'Pure metals', 'metal', '#e5e5e4', .25, {}],
    ['Pure · Molybdenum', 'Pure metals', 'metal', '#cacdcb', .25, {}],
    ['Pure · Nickel', 'Pure metals', 'metal', '#d9d1c6', .25, {}],
    ['Pure · Palladium', 'Pure metals', 'metal', '#dedad5', .25, {}],
    ['Pure · Platinum', 'Pure metals', 'metal', '#e3ded7', .25, {}],
    ['Pure · Potassium', 'Pure metals', 'metal', '#fdfaf4', .25, {}],
    ['Pure · Rhodium', 'Pure metals', 'metal', '#ebeced', .25, {}],
    ['Pure · Rubidium', 'Pure metals', 'metal', '#f6eee0', .25, {}],
    ['Pure · Silicon', 'Pure metals', 'metal', '#9fa4af', .25, {}],
    ['Pure · Silver', 'Pure metals', 'metal', '#fefdfc', .25, {}],
    ['Pure · Sodium', 'Pure metals', 'metal', '#fcfbf8', .25, {}],
    ['Pure · Stainless Steel', 'Pure metals', 'metal', '#d6d1cb', .25, {}],
    ['Pure · Tin', 'Pure metals', 'metal', '#e5e5e5', .25, {}],
    ['Pure · Titanium', 'Pure metals', 'metal', '#b1aaa2', .25, {}],
    ['Pure · Tungsten', 'Pure metals', 'metal', '#c2c1bf', .25, {}],
    ['Pure · Vanadium', 'Pure metals', 'metal', '#c1c0c3', .25, {}],
    ['Pure · Zinc', 'Pure metals', 'metal', '#e8edef', .25, {}],
    ['Live · Chrome', 'Live reflections', 'metal', '#f4f6fa', .02, {}],
    ['Live · Gold', 'Live reflections', 'metal', '#ffe496', .02, {}],
    ['Live · Copper', 'Live reflections', 'metal', '#f2a07f', .02, {}],
    ['Live · Rose gold', 'Live reflections', 'metal', '#ffddce', .02, {}],
    ['Live · Glass', 'Live reflections', 'plastic', '#eef4ff', .02, {}],
    ['Live · Blue glass', 'Live reflections', 'plastic', '#8fb8ff', .02, {}],
    ['Live · Pink glass', 'Live reflections', 'plastic', '#ffa0cc', .02, {}],
    ['Glow · Yellow', 'Glow through', 'plastic', '#ffb830', .4, {}],
    ['Glow · Pink', 'Glow through', 'plastic', '#ff7a9a', .4, {}],
    ['Glow · Green', 'Glow through', 'plastic', '#7ae070', .4, {}],
    ['Glow · Blue', 'Glow through', 'plastic', '#5aa8ff', .4, {}],
    ['Glow · Skin', 'Glow through', 'plastic', '#f0a58c', .4, {}],
    ['Rubber · Black', 'Rubber', 'plastic', '#2b2b2e', .85, {}],
    ['Rubber · Red', 'Rubber', 'plastic', '#d8352b', .85, {}],
];
const DELETED = ['Shake · Woven', 'Shake · Ribbed', 'Studio Titanium',
    // owner 2026-11-07: marked Drop in the viewer
    'Vivid · Oil-slick chrome', 'Vivid · Blue glass', 'Vivid · Violet glass', 'Vivid · Ruby glass', 'Vivid · Clear glass', 'Studio Metal', 'Aperture · Brass Core', 'Studio Silver', 'Studio Aluminium', 'Studio Gold', 'Studio Copper', 'Studio Chromium', 'Studio Iron', 'Studio Nickel', 'Studio Platinum', 'Studio Zinc', 'Shake · Yarn', 'Shake · Speckle', 'Shake · Metal', 'Shake · Chrome', 'Ref · Glass + alpha (faded)', 'Ref · Glass + alpha (ghost)', 'Metal · Chrome', 'Metal · Gold', 'Metal · Brushed gold', 'Metal · Bronze', 'Metal · Brushed steel', 'Pure · Aluminum'];
const DELETED_GROUPS = ['Fur & grass', 'Reference fuzz', 'Sponge & bobble', 'Pure metals'];   
const SEE = { glass: 1, frosted: 1, glitter: 1, liquid: 1 };

// Owner 2026-11-14: keep about 120. Only the see-through kinds are left out (they need see-through drawing); the viewer Drop marks were never applied.
// Owner 2026-11-20: Lit twins of the kept matcaps (docs/lit-twins: made by an outside AI from the measured matcap colours).
// Each twin's exact MeshPhysicalMaterial values are in litTwins.json; colours are turned into THREE.Color here.
const TWIN_COLOUR_KEYS = ['color', 'sheenColor', 'specularColor', 'emissive', 'attenuationColor'];
const physicalFrom = (t, T) => ({ ...Object.fromEntries(Object.entries(t.params).map(([k, v]) => [k, TWIN_COLOUR_KEYS.includes(k) ? new T.Color(v) : v])), ...litGradientHooks(t.gradient, T, t.dichroic, t.flake) });
// Owner 2026-11-20 ('a lot dont match'): a twin now takes its COLOUR from its matcap picture (matcapLit.js) and the scene
// light adds shine, shading and shadows; only the twin's shine values (roughness, clear-coat) are kept from litTwins.json.
const matcapUrl = (id) => ALL_MATERIAL_PRESETS.find((p) => p.id === id)?.url;
for (const t of LIT_TWINS) {
  // Owner 2026-11-20 ('why is glass not see through'): glass and crystal twins are REAL glass (light passes through,
  // bends and is tinted deeper where thicker: transmission + attenuation), not matcap-coloured. Costs speed: the scene
  // behind is drawn once more while one shows.
  if (t.glass) { ALL_FINISHES.push([t.name, 'Matcap twins', 'plastic', t.glass.params.color, t.glass.params.roughness, { raw: (T) => physicalFrom(t.glass, T) }]); }
  else ALL_FINISHES.push([t.name, 'Matcap twins', 'plastic', t.params.color, t.params.roughness ?? 0.3, {
    raw: (T) => ({
      ...MATCAP_LIT_DEFAULTS, color: new T.Color('#ffffff'),
      roughness: Math.max(0.2, t.params.roughness ?? 0.35),
      clearcoat: Math.min(0.25, t.params.clearcoat ?? 0), clearcoatRoughness: t.params.clearcoatRoughness ?? 0.1,
      ...matcapLitHooks(loadMatcapTexture(T, matcapUrl(t.matcapId)), { light: 0.45 }),
    }),
  }]);
  // The real dichroic versions (metal under a patchy thin-film coating, litGradient.js) stay as their own looks.
  if (t.dichroic) ALL_FINISHES.push([t.name.replace(/^Twin · /, 'Dichroic · '), 'Dichroic', 'plastic', t.params.color, t.params.roughness ?? 0.3, { raw: (T) => physicalFrom(t, T) }]);
}
// Owner 2026-11-20 ('sure add them'): the 103 paints of Glaze (the paint-mixing app), one Lit group per Glaze paint family
// ('Glaze · Neon & glow' ...). Made by scripts/make-glaze-paints.mjs from Glaze's pigment data (glazePaints.json).
// brushColour finishes (Wet gloss, Oil satin) keep the brush colour: their params have no colour (sampleColour is for pictures).
for (const g of GLAZE_PAINTS) ALL_FINISHES.push([g.name, `Glaze · ${g.family}`, 'plastic', g.brushColour ? g.sampleColour : g.params.color, g.params.roughness,
  { raw: (T, colour) => (g.brushColour ? { ...physicalFrom(g, T), sheenColor: colour.clone().lerp(new T.Color('#ffffff'), 0.4) } : physicalFrom(g, T)) }]);
// Owner 2026-11-20 ('copy their material', bone.niccolofanton.dev): the grainy colour-split glass slab of the Bone N demo,
// their exact settings (drei MeshTransmissionMaterial, transmissionSampler mode; transmissionLook.js). Their thickness
// .06 sat on a mesh scaled 6.328, so about 0.38 here. Owner: 'only in viewer, not app' -> NOT in ALL_FINISHES (the app
// never lists it); only the matcap picker (matcapSandbox.ts, section 'Copied looks') shows these.
export const VIEWER_ONLY_FINISHES = [
  ['Prism · Grain glass', 'Copied looks', 'plastic', '#ffffff', .22, { from: 'copied from bone.niccolofanton.dev', raw: (T) => ({
    color: new T.Color('#ffffff'), transmission: .96, roughness: .22, thickness: .38, ior: 1.17, clearcoat: 0, metalness: 0,
    attenuationDistance: 1, attenuationColor: new T.Color('#ffffff'),
    ...transmissionLookHooks({ samples: 1, chromaticAberration: .6, anisotropicBlur: 0, distortion: 1, distortionScale: 1, temporalDistortion: .035 }),
  }) }],
  // Owner 2026-11-20 ('you don't have to copy the actual thing, I just like how it looks, those speckles of colours are
  // cool'): our own version that shows on plain white: the same grainy glass plus drifting patches of colour speckles.
  ['Prism · Speckle glass', 'Copied looks', 'plastic', '#ffffff', .22, { from: 'our own, inspired by bone.niccolofanton.dev', raw: (T) => ({
    color: new T.Color('#ffffff'), transmission: .96, roughness: .22, thickness: .38, ior: 1.17, clearcoat: 0, metalness: 0,
    attenuationDistance: 1, attenuationColor: new T.Color('#ffffff'),
    ...transmissionLookHooks({ samples: 1, chromaticAberration: .6, anisotropicBlur: 0, distortion: 1, distortionScale: 1, temporalDistortion: .035,
      speckle: { amount: 1, scale: 1.2, speed: 0.15, colours: ['#ff2d8a', '#2ec5e6', '#e8262a', '#2b3aa8'] } }),
  }) }],
];
export const LIT_FINISHES = ALL_FINISHES.filter((e) => !SEE[e[2]]);

export function litPhysicalParams(e, colour, T) {
    const [, , kind, , rough, x] = e;
    const p = { color: colour.clone(), roughness: rough, metalness: 0, envMapIntensity: .9 };
    if (SEE[kind]) Object.assign(p, {
        // clear body, the colour mostly from the light passing through it (deeper where thick), like the Editor's glass
        color: colour.clone().lerp(new T.Color('#ffffff'), .55), transmission: kind === 'frosted' ? .85 : .96, thickness: 1.2, ior: x.ior || 1.48,
        clearcoat: 1, clearcoatRoughness: kind === 'frosted' ? .4 : .04,
        attenuationColor: colour.clone(), attenuationDistance: 1.5, specularIntensity: 1, roughness: kind === 'frosted' ? .42 : kind === 'glitter' ? .12 : .06,
    });
    if (kind === 'glitter') { p.iridescence = .5; p.iridescenceIOR = 1.6; }
    if (kind === 'liquid') p.roughness = .03;
    if (kind === 'metal') { p.metalness = 1; p.envMapIntensity = 1.4; }
    if (kind === 'fur') { p.sheen = 1; p.sheenRoughness = .35; p.sheenColor = new T.Color(x.t || '#ffffff'); }
    if (x.s) { p.sheen = x.s; p.sheenRoughness = .5; p.sheenColor = colour.clone().lerp(new T.Color('#ffffff'), .5); }
    if (x.c) { p.clearcoat = x.c; p.clearcoatRoughness = .06; }
    if (x.i) { p.iridescence = x.i; p.iridescenceIOR = 1.6; }
    if (x.raw) Object.assign(p, x.raw(T, colour));   // exact MeshPhysicalMaterial values (the owner's three.js reference links)
    // three.js renamed iridescenceThicknessRange to iridescenceThicknessMinimum / Maximum; the old name is silently ignored (2026-11-20).
    if (Array.isArray(p.iridescenceThicknessRange)) { [p.iridescenceThicknessMinimum, p.iridescenceThicknessMaximum] = p.iridescenceThicknessRange; delete p.iridescenceThicknessRange; }
    return p;
}

/** Finds a Lit finish by its original name (for example "Vivid · Chrome"). */
export function getLitFinish(name) {
  return LIT_FINISHES.find((e) => e[0] === name);
}
