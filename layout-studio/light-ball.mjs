// The lit ball of the Studio light window (owner 2026-11-17, picked option C on
// audit-feedback/owner-choices/studio-light-choices.html). Shared by the app (src/components/useStudioLightControls.tsx)
// and the layout editor (menu-book-render.mjs), so both draw exactly the same ball. Styles: menu-kit.css (.m-light-ball).
//
// A "view" direction is where the light comes from as seen on screen: x to the right, y up, z towards the person
// looking, length 1. A pointer point is a spot on the ball: x right, y up, -1..1 across the ball; going past the edge
// (up to 1 + BEHIND_REACH) moves the light round behind the drawing.

export const BEHIND_REACH = 0.45;

/** Spot on the ball (or past its edge) -> view direction. */
export function viewFromPointer(x, y) {
 const l = Math.hypot(x, y);
 if (l < 1e-6) return {x: 0, y: 0, z: 1};
 if (l <= 1) return {x, y, z: Math.sqrt(Math.max(0, 1 - l * l))};
 const t = Math.min(1, (l - 1) / BEHIND_REACH), angle = Math.PI / 2 + t * Math.PI / 2, s = Math.sin(angle);
 return {x: x / l * s, y: y / l * s, z: Math.cos(angle)};
}

/** View direction -> spot on the ball (the inverse of viewFromPointer). */
export function pointerFromView(v) {
 const flat = Math.hypot(v.x, v.y);
 if (v.z >= 0) return {x: v.x, y: v.y};
 if (flat < 1e-6) return {x: 0, y: 1 + BEHIND_REACH};
 const angle = Math.acos(Math.max(-1, Math.min(1, v.z)));
 const l = 1 + (angle - Math.PI / 2) / (Math.PI / 2) * BEHIND_REACH;
 return {x: v.x / flat * l, y: v.y / flat * l};
}

/** How the ball and its floor shadow look for a view direction. */
export function lightBallLook(v) {
 const flat = Math.hypot(v.x, v.y);
 const ux = flat > 1e-6 ? v.x / flat : 0, uy = flat > 1e-6 ? v.y / flat : 1;
 // In front: the bright spot sits where the light hits. Behind: only the rim catches the light.
 const reach = v.z >= 0 ? flat * 34 : 34 + Math.min(1, -v.z) * 14;
 const hx = (50 + ux * reach).toFixed(1), hy = (50 - uy * reach).toFixed(1);
 const front = Math.max(0, v.z * 0.5 + 0.5);
 const ball = v.z >= 0
  ? `radial-gradient(circle at ${hx}% ${hy}%, #fffaf0 0, #f0ebe4 ${(10 + front * 8).toFixed(1)}%, #b8b5b1 ${(48 + front * 12).toFixed(1)}%, #6b6966 92%, #555350 100%)`
  : `radial-gradient(circle at ${hx}% ${hy}%, #fffaf0 0, #d9d4ce 9%, #8a8885 26%, #5e5c59 60%, #4c4a48 100%)`;
 // The shadow on the floor falls away from the light and stretches when the light is low.
 const shadow = `translateX(${(-v.x * 22).toFixed(1)}px) scaleX(${(1 + (1 - Math.max(0, v.y)) * 0.4).toFixed(2)})`;
 return {ball, shadow};
}
