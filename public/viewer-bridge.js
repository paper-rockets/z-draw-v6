// viewer-bridge.js - lets any gizmo page drive the Gizmo Viewer's one shared scene (sandbox/viewer.html).
// Only does something when the page runs inside the viewer (?bare=1 in an iframe). Alone, the page is unchanged.
//
// Use (one call, after the page has built its scene):
//   ViewerBridge.track({
//     object: () => theSelectedObject3D,   // the thing the gizmo moves (position / quaternion / scale)
//     camera: theCamera,                   // a THREE camera (or () => camera)
//     target: () => orbitTarget,           // what the camera looks at ({x,y,z}); optional, default 0,0,0
//     hide: [canvasElement, ...],          // the page's own 3D view(s): hidden, the viewer draws the shared scene
//     gizmo: [gizmoElement, ...],          // the control(s) to show; the viewer crops to them
//     onMode: (mode) => {},                // optional: viewer's Camera/Move/Turn/Size ('camera'|'translate'|'rotate'|'scale')
//   });
// The page keeps its own maths; the bridge reads the object and camera every frame and sends changes.
(function () {
  var q = new URLSearchParams(location.search);
  var active = q.has('bare') && window.parent !== window;
  var B = { active: active, track: function () {} };
  window.ViewerBridge = B;
  if (!active) return;

  var post = function (m) { try { window.parent.postMessage(m, '*'); } catch (e) { /* ignore */ } };
  var css = document.createElement('style');
  css.textContent = ':root{color-scheme:dark!important}html,body{background:transparent!important}';
  (document.head || document.documentElement).appendChild(css);

  var fnOr = function (v) { return typeof v === 'function' ? v() : v; };
  var els = function (v) { v = fnOr(v); if (!v) return []; return Array.isArray(v) ? v : [v]; };

  B.track = function (o) {
    var start = null, startR = 0, lastObj = '', lastCam = '';
    var hideAll = function () { els(o.hide).forEach(function (el) { if (el && el.style) el.style.visibility = 'hidden'; }); };
    hideAll();

    var box = function () {
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      els(o.gizmo).forEach(function (el) {
        if (!el || !el.getBoundingClientRect) return;
        var r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
        x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
      });
      if (x0 === Infinity) return;
      var pad = 6;
      x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(innerWidth, x1 + pad); y1 = Math.min(innerHeight, y1 + pad);
      post({ type: 'GIZMO_BOX', x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    };
    var down = false;
    addEventListener('pointerdown', function () { down = true; }, true);
    addEventListener('pointerup', function () { down = false; setTimeout(box, 80); }, true);
    addEventListener('resize', function () { setTimeout(box, 80); });
    setTimeout(box, 200); setTimeout(box, 900); setTimeout(box, 2000);

    addEventListener('message', function (e) {
      var d = e.data;
      if (d && d.type === 'GIZMO_ACTION_MODE') {
        if (o.onMode) { try { o.onMode(d.mode); } catch (err) { /* page decides */ } }
        post({ type: 'GIZMO_ACTION_MODE_ACK', mode: d.mode });
      }
    });

    var tick = function () {
      requestAnimationFrame(tick);
      hideAll();
      var ob = fnOr(o.object);
      if (ob && ob.position) {
        if (!start || start.ref !== ob) start = { ref: ob, x: ob.position.x, y: ob.position.y, z: ob.position.z };
        // the shared shape starts at 0,1,0: send how far the page's object has moved from where it started
        var pos = [ob.position.x - start.x, 1 + ob.position.y - start.y, ob.position.z - start.z];
        var qt = ob.quaternion ? [ob.quaternion.x, ob.quaternion.y, ob.quaternion.z, ob.quaternion.w] : null;
        var sc = ob.scale ? [ob.scale.x, ob.scale.y, ob.scale.z] : null;
        var s = JSON.stringify([pos, qt, sc].map(function (a) { return a && a.map(function (v) { return +v.toFixed(4); }); }));
        if (s !== lastObj) { lastObj = s; post({ type: 'FEATHER_SYNC_OBJECT', pos: pos, quat: qt, scale: sc }); }
      }
      var cam = fnOr(o.camera);
      if (cam && cam.position) {
        var t = fnOr(o.target) || { x: 0, y: 0, z: 0 };
        var dx = cam.position.x - t.x, dy = cam.position.y - t.y, dz = cam.position.z - t.z;
        var r = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        var theta = Math.atan2(dx, dz), phi = Math.acos(Math.max(-1, Math.min(1, dy / r)));
        // page scenes have their own size: send the zoom as a share of where it started (shared scene starts at 8)
        if (!startR) startR = r;
        var c = [theta, phi, 8 * r / startR].map(function (v) { return +v.toFixed(4); });
        var cs = JSON.stringify(c);
        if (cs !== lastCam) { lastCam = cs; post({ type: 'FEATHER_SYNC_CAMERA', theta: c[0], phi: c[1], radius: c[2] }); }
      }
    };
    requestAnimationFrame(tick);
  };
})();
