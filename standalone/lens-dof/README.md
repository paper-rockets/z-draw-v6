# LensDOF - depth of field for any three.js app

Two files, only needs `three` (WebGL renderer). Copy the folder (`LensDOF.js` + `lens-dof-glsl.js`) into the other app.

```js
import { LensDOF } from './LensDOF.js';
const dof = new LensDOF(renderer);       // once
dof.setSize(width, height);              // on every resize (CSS pixels)
dof.render(scene, camera);               // instead of renderer.render(scene, camera)
dof.settings.autofocus = false;
dof.settings.focusDistance = 4;          // scene units
dof.applyPreset('photographic', camera); // or 'dreamy portrait', 'deep focus', 'ultramock'
dof.applyLens('Canon 85mm f/1.2', camera);  // a real lens: blur + the camera's field of view (see LENS_PRESETS)
dof.dispose();
```

Settings (all on `dof.settings`): enabled, autofocus, focusDistance, range, blur, thinLens, focalLength (mm),
fNumber, samples (4-64), maxRadius, bokehGain, bokehThreshold, bokehPower.

- Two models: artistic (`blur`, `range`) or real lens maths (`thinLens: true` with `focalLength` and `fNumber`, scene units read as metres).
- Bright spots get extra weight, so they become bokeh discs. The blur is one pass over a disc of samples (not the separable two-pass type, which cannot make round bokeh).
- Tone mapping and colour space come from your renderer, as if you drew straight to the screen. Pass an `outputTarget` as the third argument to draw into your own target instead.
- Needs a perspective camera. Costs one extra full-size picture plus `samples` reads per pixel: lower `samples` on phones.
- Real lenses: `LENS_PRESETS` has Canon 24/35/50/85/100/135/200 mm and more (full-frame, 24 mm tall sensor, scene units = metres). Blur size and field of view are physically right; lens character (cat-eye corners, swirl, colour fringes, glow wide open) is not simulated.
- Demo: the original Savanna DOF demo is in `/standalone/savanna-dof/index.html` (run Z Draw's dev server).

Z Draw uses the very same shader (`lens-dof-glsl.js`), so a fix there reaches both.
