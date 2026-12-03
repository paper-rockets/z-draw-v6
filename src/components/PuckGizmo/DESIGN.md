# Puck transform control

Approved visual: owner attachment codex-clipboard-b4ba5532-db7e-436c-aa88-1396a7c92b0c.png on 30 October 2026. Latest explicit build selection supersedes the earlier integrated-sector concept.

Circular 196px charcoal body, 152px move pad, diagonal 55x38px capsule resize grip, 36px Screen/3D button and 232px temporary hold strip. Colour roles: body #333432, pad #292a28, ink #f1eee7, line #777873; active XYZ letters coral/sage/blue. Uses app Geist font, one consistent Lucide icon family, quiet offset shadows and CSS surfaces. No raster UI assets.

Centre drag moves. A stationary 420ms hold reveals Rotate/Resize/Axis; slide into a tool and continue dragging. One gesture is one history entry. Sideways rotation avoids tracing a ring. Options share existing exact-value and Stamp controls; selection bar stays by the selection. Width/height stretch uses the camera basis; XYZ uses global axes.

Keyboard, touch-action:none, pointer capture, Escape/blur/cancel and target guards are intentional. Sheet dimensions are managed by Sheet controls, never faked by a changing scale label. Screen clamping keeps pad/strip/options reachable.

Runtime verification: scripts/check-puck.cjs and scripts/check-puck-touch.cjs; run against the dev app (default https://localhost:5252). New-context fixtures do not load the owner's saved drawing. Main web build and TypeScript checked. Physical device acceptance/APK deployment are separate.
