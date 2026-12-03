import * as THREE from 'three';
import { stretchScale, uniformScale, planeAxes, validatePose, accumulateAngle } from './gizmoMath.mjs';

/** Mounts UI only. It owns no renderer, scene, model, or engine connection. */
export function mountSpatialGizmo(container, options = {}) {
  const T = THREE;
  const host = window.document.createElement('div');
  container.append(host);
  const root = window.document.documentElement;
  const syncTheme = () => host.classList.toggle('light', root.classList.contains('light'));
  syncTheme();
  const themeWatch = new MutationObserver(syncTheme);
  themeWatch.observe(root, {attributes:true, attributeFilter:['class']});
  const document = host.attachShadow({mode:'open'});
  document.innerHTML = '<style>' + "\n  :host {\n    --bg: #17191c;\n    --card-bg: #1d2024; --disc: #222427; --disc-active: #363a40; --ink: #ffffff; --ink-rgb: 255,255,255; --disc-hi:#2b2e32; --disc-lo:#1c1e21; --disc-edge:rgba(255,255,255,0.1); --puck-hi:#565b62; --puck-mid:#33363b; --puck-lo:#1e2023; --puck-edge:rgba(255,255,255,0.22); --pill-hi:#34383d; --pill-lo:#24272a; --pill-edge:rgba(255,255,255,0.2); --arc:#41454b; --arc-hover:#6a7078; --arc-shadow:rgba(0,0,0,0.5); --edge:rgba(255,255,255,0.5); --hover: rgba(255,255,255,0.1);\n    --card-border: rgba(255, 255, 255, 0.12);\n    --hud-bg: rgba(18, 22, 30, 0.92);\n    --text: #e8ebee;\n    --muted: #9aa4ab;\n    --accent: #45c4e2;\n    --x-col: #dd7285; /* Coral / Red */\n    --y-col: #57ad83; /* Lavender / Blue-Purple */\n    --z-col: #8a80dd; /* Mint / Emerald */\n    --ease: cubic-bezier(0.16, 1, 0.3, 1);\n  }\n  :host(.light) { --card-bg:#f4f5f7; --card-border:rgba(0,0,0,0.12); --text:#25282d; --muted:#5b636b; --disc:#e9eaed; --disc-active:#d9dbe0; --ink:#25282d; --ink-rgb:37,40,45; --disc-hi:#f2f3f5; --disc-lo:#d8dade; --disc-edge:rgba(0,0,0,0.14); --puck-hi:#ffffff; --puck-mid:#ece9e3; --puck-lo:#c9c5bd; --puck-edge:rgba(0,0,0,0.18); --pill-hi:#f4f4f6; --pill-lo:#d4d6da; --pill-edge:rgba(0,0,0,0.16); --arc:#c7c9ce; --arc-hover:#a2a7ae; --arc-shadow:rgba(0,0,0,0.25); --edge:rgba(0,0,0,0.3); --hover:rgba(0,0,0,0.07); --x-col:#d9566e; --y-col:#3f9a6e; --z-col:#7468d6; }\n  * { box-sizing: border-box; margin: 0; padding: 0; }\n  :host { display:block; position:absolute; inset:0; pointer-events:none; color:var(--text); font-family:Geist,system-ui,sans-serif; user-select:none; }\n  \n  /* 3D Viewport */\n  #viewport {\n    position: absolute;\n    inset: 0;\n    touch-action: none;\n  }\n  #glCanvas {\n    width: 100%;\n    height: 100%;\n    display: block;\n  }\n\n  /* Floating Live Delta HUD */\n  #deltaHud {\n    position: absolute;\n    bottom: 330px;\n    right: 70px;\n    padding: 8px 14px;\n    border-radius: 999px;\n    background: #ffffff;\n    color: #17191c;\n    font-family: 'Geist Mono', monospace;\n    font-size: 12px;\n    font-weight: 600;\n    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);\n    display: none;\n    align-items: center;\n    gap: 8px;\n    z-index: 40;\n    pointer-events: none;\n    transition: opacity .2s var(--ease), transform .2s var(--ease);\n  }\n  #deltaHud.show { display: flex; animation: popHud .2s var(--ease); }\n  @keyframes popHud {\n    from { opacity: 0; transform: translateY(6px) scale(0.95); }\n    to { opacity: 1; transform: translateY(0) scale(1); }\n  }\n\n  /* 4-Way Direction Snap Overlay HUD */\n  #dirSnapHud {\n    position: absolute;\n    width: 48px;\n    height: 48px;\n    border-radius: 50%;\n    background: rgba(0, 0, 0, 0.75);\n    border: 2px solid #ffffff;\n    display: none;\n    place-items: center;\n    color: #ffffff;\n    z-index: 50;\n    pointer-events: none;\n    transform: translate(-50%, -50%);\n  }\n  #dirSnapHud.show { display: grid; }\n\n  /* Gizmo & Dock Bottom-Right Area */\n  .gizmo-container {\n    position: absolute;\n    bottom: 20px;\n    right: 20px;\n    display: flex;\n    align-items: center;\n    gap: 8px;\n    z-index: 30;\n    touch-action: none;\n  }\n\n  /* Menu button (bottom left of the card) and the one-level menu panel, same look as the Tactile menu */\n  .menu-btn {\n    position: absolute; left: 12px; bottom: 12px; width: 38px; height: 38px; border-radius: 10px;\n    background: var(--card-bg); border: 1px solid var(--card-border); color: var(--text);\n    display: grid; place-items: center; cursor: pointer; z-index: 5;\n    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.35);\n    transition: transform .15s var(--ease), background .15s ease;\n  }\n  .menu-btn:hover { background: var(--disc); }\n  .menu-btn:active { transform: scale(0.92); }\n  .menu-panel {\n    display: none; position: absolute; right: 0; bottom: 0; width: 300px; max-width: calc(100vw - 24px);\n    max-height: calc(100vh - 40px); overflow-y: auto; z-index: 10;\n    background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 16px;\n    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);\n  }\n  .menu-panel.show { display: block; animation: popHud .17s var(--ease); }\n  .menu-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px 12px; border-bottom: 1px solid var(--card-border); }\n  .menu-head h3 { font-size: 17px; font-weight: 600; letter-spacing: -0.005em; color: var(--text); }\n  .menu-close { border: 0; background: transparent; color: var(--muted); font-size: 18px; line-height: 1; padding: 8px; border-radius: 8px; cursor: pointer; }\n  .menu-close:hover { background: var(--hover); color: var(--text); }\n  .menu-body { padding: 4px 0 12px; }\n  .menu-sec { padding: 10px 18px 6px; font-size: 13px; color: var(--muted); }\n  .menu-grid { display: grid; gap: 6px; padding: 0 14px; }\n  .menu-grid.c1 { grid-template-columns: 1fr; }\n  .menu-grid.c2 { grid-template-columns: repeat(2, 1fr); }\n  .menu-grid.c3 { grid-template-columns: repeat(3, 1fr); }\n  .menu-grid.c4 { grid-template-columns: repeat(4, 1fr); }\n  .chip {\n    min-height: 44px; padding: 6px 4px; font-size: 13px; font-weight: 500; line-height: 1.15; text-align: center;\n    border-radius: 10px; border: 1px solid var(--card-border); background: var(--hover); color: var(--text); cursor: pointer;\n    transition: transform .14s var(--ease), border-color .14s var(--ease);\n  }\n  .chip:hover { border-color: var(--muted); }\n  .chip:active { transform: scale(0.97); }\n  .chip:disabled { opacity: 0.35; cursor: default; }\n  .chip.danger { color: #ee6b6b; margin-top: 6px; }\n  .chip.danger:hover { background: rgba(238, 107, 107, 0.12); border-color: #ee6b6b; }\n\n  /* The Spatial Gizmo Card */\n  .gizmo-card {\n    position: relative;\n    width: 260px;\n    height: 260px;\n    background: transparent;\n    border: 0;\n    border-radius: 22px;\n    \n    \n    box-shadow: none;\n    overflow: hidden;\n  }\n  #gizmoSvg {\n    width: 100%;\n    height: 100%;\n    display: block;\n    touch-action: none;\n    overflow: visible;\n  }\n\n  /* SVG Styles */\n  .arc-handle {\n    cursor: pointer;\n    transition: stroke-width .15s ease, stroke .15s ease, filter .15s ease;\n  }\n  .arc-handle:hover, .arc-handle.active {\n    stroke: var(--arc-hover) !important;\n    stroke-width: 16px !important;\n    filter: drop-shadow(0 0 6px rgba(255,255,255,0.7));\n  }\n  .axis-cone {\n    cursor: pointer;\n    transition: transform .12s var(--ease), filter .15s ease;\n  }\n  .axis-cone:hover {\n    filter: drop-shadow(0 0 8px rgba(255,255,255,0.85));\n  }\n  .stretch-pill {\n    cursor: pointer;\n    transition: all .15s ease;\n  }\n  .stretch-pill:hover, .stretch-pill.active {\n    filter: drop-shadow(0 0 6px rgba(255,255,255,0.75));\n  }\n  .center-puck {\n    cursor: grab;\n    transition: filter .15s ease;\n  }\n  .center-puck:active { cursor: grabbing; }\n\n  /* Mode Switch Button at Bottom Right */\n  .mode-switch-btn {\n    position: absolute;\n    right: 12px;\n    bottom: 12px;\n    width: 38px;\n    height: 38px;\n    border-radius: 10px;\n    background: var(--card-bg);\n    border: 1px solid var(--card-border);\n    color: var(--text);\n    display: grid;\n    place-items: center;\n    cursor: pointer;\n    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.35);\n    transition: transform .15s var(--ease), background .15s ease;\n    z-index: 5;\n  }\n  .mode-switch-btn:hover { background: var(--disc); }\n  .mode-switch-btn:active { transform: scale(0.92); }\n\n  /* Perfect View Indicator Banner */\n  #pvBanner {\n    position: absolute;\n    top: 10px;\n    left: 50%;\n    transform: translateX(-50%);\n    font-size: 10px;\n    font-weight: 700;\n    letter-spacing: 0.08em;\n    text-transform: uppercase;\n    padding: 2px 8px;\n    border-radius: 999px;\n    background: rgba(var(--ink-rgb), 0.12);\n    color: var(--text);\n    pointer-events: none;\n    display: none;\n  }\n  #pvBanner.show { display: block; }\n\n  button:focus-visible { outline: 2px solid var(--z-col); outline-offset: -3px; }\n  .dock-btn:disabled { opacity: 0.35; cursor: default; }\n  .dock-actions { flex-direction: column; flex-wrap: nowrap; justify-content: center; padding: 6px; gap: 2px; }\n  .dock-btn svg { width: 18px; height: 18px; }\n  #btnDuplicate, #btnDelete { position: relative; margin-top: 9px; }\n  #btnDuplicate::before, #btnDelete::before { content: ''; position: absolute; top: -6px; left: 8px; right: 8px; height: 1px; background: var(--card-border); }\n  @media (prefers-reduced-motion: reduce) {\n    *, *::before, *::after { animation: none !important; transition: none !important; }\n  }\n  /* Responsive Mobile Tweaks */\n  @media (max-width: 900px) {\n    .gizmo-container {\n      bottom: 12px;\n      right: 12px;\n      gap: 8px;\n      flex-direction: column;\n      align-items: flex-end;\n    }\n    .action-dock {\n      flex-direction: row;\n      border-radius: 12px;\n    }\n    .dock-btn { width: 32px; height: 32px; }\n    .dock-actions { flex-direction: row; flex-wrap: wrap; }\n    #btnDuplicate, #btnDelete { margin-top: 0; margin-left: 9px; }\n    #btnDuplicate::before, #btnDelete::before { top: 8px; bottom: 8px; left: -6px; right: auto; width: 1px; height: auto; }\n    .gizmo-card { width: 230px; height: 230px; border-radius: 18px; }\n    #deltaHud { bottom: 260px; right: 70px; }\n  }\n\n.gizmo-container { pointer-events:auto; }\n#deltaHud,#dirSnapHud { pointer-events:none; }\nbutton { font-family:inherit; }\n" + '</style>' + "  <div id=\"deltaHud\">ΔX: 0.00m</div>\n  <div id=\"dirSnapHud\">\n    <svg width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M12 2v20M2 12h20M8 5l4-3 4 3M8 19l4 3 4-3M5 8l-3 4 3 4M19 8l3 4-3 4\"/>\n    </svg>\n  </div>\n</div><div class=\"gizmo-container\">\n  \n  <!-- The Spatial Gizmo Card -->\n  <div class=\"gizmo-card\" id=\"gizmoCard\">\n    <div id=\"pvBanner\">Perfect View</div>\n    <svg id=\"gizmoSvg\" viewBox=\"0 0 260 260\"></svg>\n    <!-- Mode Switch Button at Bottom Right -->\n    \n    <button class=\"mode-switch-btn\" id=\"btnModeSwitch\" aria-label=\"Switch 2D / 3D Mode\" title=\"Switch 2D / 3D Mode\">\n      <svg id=\"switchIcon\" width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n        <!-- 3-Way Branching Coordinate Icon -->\n        <path d=\"M12 12L12 3M12 3L9 6M12 3L15 6\"/>\n        <path d=\"M12 12L4 18M4 18L4 14M4 18L8 18\"/>\n        <path d=\"M12 12L20 18M20 18L16 18M20 18L20 14\"/>\n      </svg>\n    </button>\n  </div>\n\n</div>\n\n";
  const typeStyle = window.document.createElement("style");
  typeStyle.textContent = ":host, :host *:not(svg):not(svg *) { font-family:var(--zd-font-ui) !important; font-size:var(--zd-ui-font-size,15px) !important; } #btnLock { left:58px; } #btnLock[hidden] { display:none !important; } #btnLock.locked { color:var(--ink); background:var(--disc-active); box-shadow:0 0 0 2px var(--z-col), inset 0 1px 0 rgba(255,255,255,.35); } @media(max-width:900px) { .gizmo-container { bottom:100px; } }";
  document.appendChild(typeStyle);
  // The real command panel is rendered by React beside this shadow-root control.
  document.getElementById('menuPanel')?.remove();
  const abort = new AbortController();
  const timers = new Set();
  let disposed = false;
  const emit = event => { if (!disposed) options.onEvent?.(structuredClone(event)); };
  const listen = (target, type, handler) => target.addEventListener(type, handler, {signal:abort.signal});
  const later = (callback, ms) => { const id = setTimeout(() => { timers.delete(id); if (!disposed) callback(); }, ms); timers.add(id); };
  const deltaHud = document.getElementById('deltaHud');
  const dirSnapHud = document.getElementById('dirSnapHud');
  const pvBanner = document.getElementById('pvBanner');
  const cam = {yaw:0.65, pitch:0.45, r:6.8};
  let viewportHeight = 720;
  let camera = new T.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(4,3,5); camera.lookAt(0,0.6,0); camera.updateMatrixWorld();
  let selectedObject = null;
  let selectionId = null;
  let before = null;
  let transaction = null;
  let nextTransaction = 0;
  let resetPose = {position:[0,0,0],quaternion:[0,0,0,1],scale:[1,1,1]};
  const pose = () => selectedObject ? ({position:selectedObject.position.toArray(), quaternion:selectedObject.quaternion.toArray(), scale:selectedObject.scale.toArray()}) : null;
  const applyPose = value => { selectedObject.position.fromArray(value.position); selectedObject.quaternion.fromArray(value.quaternion).normalize(); selectedObject.scale.fromArray(value.scale); };
  const begin = action => {
    timers.forEach(clearTimeout); timers.clear();
    before = pose();
    transaction = {transactionId:++nextTransaction, selectionId, action};
    emit({...transaction, type:'transform-start', pose:before});
  };
  const finish = (type, action, value) => {
    const detail = {...transaction, type, action, pose:value,
      changed:JSON.stringify(value)!==JSON.stringify(before)};
    transaction = null;
    activeAction = null;
    emit(detail);
  };
  const setSceneGuideRay = (origin, direction, color) => emit({type:'guide', guide:direction ? {kind:'axis', origin:origin.toArray(), direction:direction.toArray(), color} : null});
  const setSceneRotationRing = (origin, direction, color) => emit({type:'guide', guide:direction ? {kind:'rotation', origin:origin.toArray(), direction:direction.toArray(), color} : null});
  let gizmoMode = '3d'; // '3d' or '2d'
  let transformLocked = false;
  const svg = document.getElementById('gizmoSvg');
  const C = 130; // Center coordinate (260x260)
  const P = (deg, r) => [C + r * Math.cos(deg * Math.PI / 180), C + r * Math.sin(deg * Math.PI / 180)];
  const arcPath = (a0, a1, r) => {
    const [x0, y0] = P(a0, r), [x1, y1] = P(a1, r);
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1}`;
  };

  // State of active pointer action
  let activeAction = null;

  // Toggle Mode button
  const btnModeSwitch = document.getElementById('btnModeSwitch');
  btnModeSwitch.onclick = () => {
    cancelAction();
    gizmoMode = gizmoMode === '3d' ? '2d' : '3d';
    if (gizmoMode === '3d') transformLocked = false;
    syncLockButton();
    renderGizmo();
    emit({type:'mode-change', mode:gizmoMode});
  };
  const btnLock = window.document.createElement('button');
  btnLock.type = 'button';
  btnLock.className = 'menu-btn';
  btnLock.id = 'btnLock';
  btnLock.title = 'Lock transform constraints';
  btnLock.setAttribute('aria-label', 'Lock transform constraints');
  btnLock.setAttribute('aria-pressed', 'false');
  btnLock.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
  document.getElementById('gizmoCard').append(btnLock);
  const syncLockButton = () => {
    btnLock.hidden = gizmoMode !== '2d';
    btnLock.style.setProperty('display', gizmoMode === '2d' ? 'grid' : 'none', 'important');
    btnLock.setAttribute('aria-pressed', String(transformLocked));
    btnLock.classList.toggle('locked', transformLocked);
  };
  syncLockButton();
  listen(btnLock, 'click', () => {
    cancelAction();
    transformLocked = !transformLocked;
    syncLockButton();
    renderGizmo();
  });

  // Check if camera is in a "Perfect View" (near cardinal direction)
  function isPerfectView() {
    const forward = new T.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const axes = [
      new T.Vector3(1, 0, 0), new T.Vector3(-1, 0, 0),
      new T.Vector3(0, 1, 0), new T.Vector3(0, -1, 0),
      new T.Vector3(0, 0, 1), new T.Vector3(0, 0, -1)
    ];
    for (const a of axes) {
      if (Math.abs(forward.dot(a)) > 0.985) return true;
    }
    return false;
  }

  function flyCameraTo(yaw, pitch) { emit({ type:'view-request', yaw, pitch }); }

  /* ─────────────────────────────────────────────────────────────
     5. RENDER GIZMO SVG
     ───────────────────────────────────────────────────────────── */
  function renderGizmo() {
    let s = '';
    const inPV = isPerfectView();
    pvBanner.classList.toggle('show', inPV);

    // Filter definitions (drop shadows)
    s += `<defs>
      <filter id="fShadow" x="-20%" y="-20%" width="150%" height="150%">
        <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#000000" flood-opacity="0.28"/>
      </filter>
      <filter id="fGlow" x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="#ffffff" flood-opacity="0.8"/>
      </filter>
      <filter id="fSoft" x="-15%" y="-15%" width="130%" height="135%">
        <feDropShadow dx="0" dy="5" stdDeviation="7" flood-color="#000000" flood-opacity="0.22"/>
      </filter>
      <radialGradient id="gDisc" cx="0.35" cy="0.28" r="0.95">
        <stop offset="0" style="stop-color:var(--disc-hi)"/><stop offset="0.55" style="stop-color:var(--disc)"/><stop offset="1" style="stop-color:var(--disc-lo)"/>
      </radialGradient>
      <radialGradient id="gPuck" cx="0.35" cy="0.28" r="0.85">
        <stop offset="0" style="stop-color:var(--puck-hi)"/><stop offset="0.55" style="stop-color:var(--puck-mid)"/><stop offset="1" style="stop-color:var(--puck-lo)"/>
      </radialGradient>
      <linearGradient id="gPill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style="stop-color:var(--pill-hi)"/><stop offset="1" style="stop-color:var(--pill-lo)"/>
      </linearGradient>
      <linearGradient id="gSheen" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="white" stop-opacity="0.38"/><stop offset="0.6" stop-color="white" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="gGloss" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="white" stop-opacity="0.55"/><stop offset="1" stop-color="white" stop-opacity="0"/>
      </linearGradient>
    </defs>`;

    // Outer Background Base Disc
    s += `<circle cx="${C}" cy="${C}" r="114" fill="url(#gDisc)" stroke="var(--disc-edge)" stroke-width="1" filter="url(#fSoft)" pointer-events="none"/>`;
    s += `<circle cx="${C}" cy="${C}" r="106" fill="none" stroke="rgba(255, 255, 255, 0.08)" stroke-width="1" stroke-dasharray="3 4" pointer-events="none"/>`;

    // ─────────────────────────────────────────────────────────────
    // MODE: 3D JOYSTICK
    // ─────────────────────────────────────────────────────────────
    if (gizmoMode === '3d' && !inPV) {
      // 3 Outer Rotation Arcs
      const activeArc = activeAction && activeAction.type === '3d-arc' ? activeAction.arc : null;
      
      // Arc 1: Pitch (Top-Left, 200° to 250°)
      s += `<path d="${arcPath(200, 250, 84)}" fill="none" stroke="var(--arc)" stroke-width="14" stroke-linecap="round" style="filter:drop-shadow(0 1px 1.5px var(--arc-shadow))" class="arc-handle ${activeArc === 'pitch' ? 'active' : ''}" pointer-events="none"/>`;
      s += `<path d="${arcPath(200, 250, 84)}" fill="none" stroke="rgba(0,0,0,0.001)" stroke-width="36" stroke-linecap="round" class="arc-handle" data-action="3d-arc" data-arc="pitch" pointer-events="stroke"/>`;
      
      // Arc 2: Yaw (Top-Right, 290° to 340°)
      s += `<path d="${arcPath(290, 340, 84)}" fill="none" stroke="var(--arc)" stroke-width="14" stroke-linecap="round" style="filter:drop-shadow(0 1px 1.5px var(--arc-shadow))" class="arc-handle ${activeArc === 'yaw' ? 'active' : ''}" pointer-events="none"/>`;
      s += `<path d="${arcPath(290, 340, 84)}" fill="none" stroke="rgba(0,0,0,0.001)" stroke-width="36" stroke-linecap="round" class="arc-handle" data-action="3d-arc" data-arc="yaw" pointer-events="stroke"/>`;

      // Arc 3: Roll (Bottom, 48° to 132°)
      s += `<path d="${arcPath(48, 132, 84)}" fill="none" stroke="var(--arc)" stroke-width="14" stroke-linecap="round" style="filter:drop-shadow(0 1px 1.5px var(--arc-shadow))" class="arc-handle ${activeArc === 'roll' ? 'active' : ''}" pointer-events="none"/>`;
      s += `<path d="${arcPath(48, 132, 84)}" fill="none" stroke="rgba(0,0,0,0.001)" stroke-width="36" stroke-linecap="round" class="arc-handle" data-action="3d-arc" data-arc="roll" pointer-events="stroke"/>`;

      // 15-Degree Radial Snap Ticks (when dragging any arc)
      if (activeArc && transformLocked) {
        for (let i = 0; i < 24; i++) {
          const deg = i * 15;
          const [x0, y0] = P(deg, 96), [x1, y1] = P(deg, 104);
          const isCardinal = deg % 90 === 0;
          s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${isCardinal ? '#ffffff' : 'rgba(255,255,255,0.45)'}" stroke-width="${isCardinal ? 2 : 1.2}" pointer-events="none"/>`;
        }
      }

      // 3 Axis Cones: Y (top, -90°), Z (down-left, 150°), X (down-right, 30°)
      const cones = [
        { axis: 'y', deg: -90, col: 'var(--y-col)', label: 'Y', v: new T.Vector3(0, 1, 0) },
        { axis: 'z', deg: 150, col: 'var(--z-col)', label: 'Z', v: new T.Vector3(0, 0, 1) },
        { axis: 'x', deg: 30,  col: 'var(--x-col)', label: 'X', v: new T.Vector3(1, 0, 0) }
      ];

      cones.forEach(c => {
        const isDragging = activeAction && activeAction.type === '3d-axis' && activeAction.axis === c.axis;
        const rad = isDragging ? 92 : 84;
        const [gx, gy] = P(c.deg, rad);
        s += `<g transform="translate(${gx} ${gy}) rotate(${c.deg + 90})" class="axis-cone" data-action="3d-axis" data-axis="${c.axis}" filter="url(#fShadow)" pointer-events="all">
          <circle cx="0" cy="0" r="22" fill="rgba(0,0,0,0.001)" pointer-events="all"/>
          <polygon points="0,-18 13,10 -13,10" fill="${c.col}" stroke="rgba(255 255 255 / 0.75)" stroke-width="${isDragging ? 2 : 1}" stroke-linejoin="round" pointer-events="all"/>
          <polygon points="0,-18 13,10 -13,10" fill="url(#gSheen)" pointer-events="none"/>
          <text y="4" text-anchor="middle" font-size="10" font-weight="700" fill="white" pointer-events="none" transform="rotate(${-(c.deg + 90)})">${c.label}</text>
        </g>`;
      });

      // Central 3D Trackball Orientation Cube
      // We project a 3D isometric reference cube based on object orientation
      s += `<g transform="translate(${C} ${C})" data-action="3d-trackball" class="center-puck" style="cursor:grab">
        <circle cx="0" cy="0" r="34" fill="url(#gPuck)" stroke="var(--puck-edge)" stroke-width="1" filter="url(#fShadow)"/>
        <ellipse cx="0" cy="-18" rx="21" ry="9" fill="url(#gGloss)" pointer-events="none"/>`;
      
      // Compute 3D Isometric Cube Vertices
      const objQ = selectedObject ? selectedObject.quaternion.clone() : new T.Quaternion();
      const invCamQ = camera.quaternion.clone().invert();
      const relQ = invCamQ.multiply(objQ);

      const size = 15;
      const cubeVerts = [
        new T.Vector3(-size, -size, -size).applyQuaternion(relQ),
        new T.Vector3( size, -size, -size).applyQuaternion(relQ),
        new T.Vector3( size,  size, -size).applyQuaternion(relQ),
        new T.Vector3(-size,  size, -size).applyQuaternion(relQ),
        new T.Vector3(-size, -size,  size).applyQuaternion(relQ),
        new T.Vector3( size, -size,  size).applyQuaternion(relQ),
        new T.Vector3( size,  size,  size).applyQuaternion(relQ),
        new T.Vector3(-size,  size,  size).applyQuaternion(relQ)
      ];

      const faces = [
        { v: [4, 5, 6, 7], col: 'rgba(85, 239, 196, 0.85)', name: '+Z' },
        { v: [1, 2, 6, 5], col: 'rgba(255, 118, 117, 0.85)', name: '+X' },
        { v: [3, 2, 6, 7], col: 'rgba(162, 155, 254, 0.85)', name: '+Y' },
        { v: [0, 1, 2, 3], col: 'rgba(138, 128, 221, 0.45)', name: '-Z' },
        { v: [0, 4, 7, 3], col: 'rgba(221, 114, 133, 0.45)', name: '-X' },
        { v: [0, 1, 5, 4], col: 'rgba(87, 173, 131, 0.45)', name: '-Y' }
      ];

      // Calculate face depth and sort back-to-front
      faces.forEach(f => {
        f.depth = (cubeVerts[f.v[0]].z + cubeVerts[f.v[1]].z + cubeVerts[f.v[2]].z + cubeVerts[f.v[3]].z) / 4;
      });
      faces.sort((a, b) => a.depth - b.depth);

      faces.forEach(f => {
        const pts = f.v.map(idx => `${cubeVerts[idx].x.toFixed(1)},${(-cubeVerts[idx].y).toFixed(1)}`).join(' ');
        s += `<polygon points="${pts}" fill="${f.col}" stroke="var(--edge)" stroke-width="1" stroke-linejoin="round" pointer-events="none"/>`;
      });

      s += `</g>`;
    }

    // ─────────────────────────────────────────────────────────────
    // MODE: 2D JOYSTICK & PERFECT VIEW ADAPTIVE
    // ─────────────────────────────────────────────────────────────
    else {
      // 1. Center Stick / Puck (Pan across camera plane)
      const puckActive = activeAction && activeAction.type === '2d-puck';
      s += `<circle cx="${C}" cy="${C}" r="38" fill="url(#gPuck)" stroke="var(--puck-edge)" stroke-width="${puckActive ? 2 : 1}" class="center-puck" data-action="2d-puck" filter="url(#fShadow)"/>`;
      s += `<circle cx="${C}" cy="${C}" r="26" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="1.5" stroke-dasharray="3 3" pointer-events="none"/>`;
      s += `<circle cx="${C}" cy="${C}" r="5" fill="#ffffff" pointer-events="none"/>`;

      // 2. Right Curved Rotation Handle (Screen Roll)
      const rotActive = activeAction && activeAction.type === '2d-rotate';
      s += `<path d="${arcPath(-40, 40, 88)}" fill="none" stroke="var(--arc)" stroke-width="14" stroke-linecap="round" style="filter:drop-shadow(0 1px 1.5px var(--arc-shadow))" class="arc-handle ${rotActive ? 'active' : ''}" pointer-events="none"/>`;
      s += `<path d="${arcPath(-40, 40, 88)}" fill="none" stroke="rgba(0,0,0,0.001)" stroke-width="38" stroke-linecap="round" class="arc-handle" data-action="2d-rotate" pointer-events="stroke"/>`;
      // Double-arrow rotation icon indicator on right
      const [rx, ry] = P(0, 88);
      s += `<g transform="translate(${rx} ${ry})" pointer-events="none">
        <path d="M-6,-4 L0,-9 L6,-4 M6,4 L0,9 L-6,4" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;

      // 15-Degree Ticks during rotation
      if (rotActive && transformLocked) {
        for (let i = 0; i < 24; i++) {
          const deg = i * 15;
          const [x0, y0] = P(deg, 96), [x1, y1] = P(deg, 104);
          const isCardinal = deg % 90 === 0;
          s += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${isCardinal ? '#ffffff' : 'rgba(255,255,255,0.45)'}" stroke-width="${isCardinal ? 2 : 1.2}" pointer-events="none"/>`;
        }
      }

      // 3. Top-Left Uniform Scale Handle (Corner `┌`)
      const scaleActive = activeAction && activeAction.type === '2d-scale-uniform';
      const [ux, uy] = P(-135, 88);
      s += `<g transform="translate(${ux} ${uy})" class="stretch-pill ${scaleActive ? 'active' : ''}" data-action="2d-scale-uniform" filter="url(#fShadow)" pointer-events="all">
        <circle cx="0" cy="0" r="22" fill="rgba(0,0,0,0.001)" pointer-events="all"/>
        <circle cx="0" cy="0" r="15" fill="${scaleActive ? 'var(--disc-active)' : 'url(#gPill)'}" stroke="var(--pill-edge)" stroke-width="1"/>
        <!-- Corner Angle Bracket Icon -->
        <path d="M-5,4 L-5,-5 L4,-5" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>
        <path d="M-4,-4 L4,4" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" pointer-events="none"/>
      </g>`;

      // 4. Top Horizontal Stretch Handle (Scale X)
      const strHActive = activeAction && activeAction.type === '2d-stretch-h';
      const [hx, hy] = P(-90, 88);
      s += `<g transform="translate(${hx} ${hy})" class="stretch-pill ${strHActive ? 'active' : ''}" data-action="2d-stretch-h" filter="url(#fShadow)" pointer-events="all">
        <rect x="-24" y="-16" width="48" height="32" rx="16" fill="rgba(0,0,0,0.001)" pointer-events="all"/>
        <rect x="-18" y="-9" width="36" height="18" rx="9" fill="${strHActive ? 'var(--disc-active)' : 'url(#gPill)'}" stroke="var(--pill-edge)" stroke-width="1"/>
        <line x1="-8" y1="0" x2="8" y2="0" stroke="#ffffff" stroke-width="2" stroke-linecap="round" pointer-events="none"/>
      </g>`;

      // 5. Left Vertical Stretch Handle (Scale Y)
      const strVActive = activeAction && activeAction.type === '2d-stretch-v';
      const [vx, vy] = P(180, 88);
      s += `<g transform="translate(${vx} ${vy})" class="stretch-pill ${strVActive ? 'active' : ''}" data-action="2d-stretch-v" filter="url(#fShadow)" pointer-events="all">
        <rect x="-16" y="-24" width="32" height="48" rx="16" fill="rgba(0,0,0,0.001)" pointer-events="all"/>
        <rect x="-9" y="-18" width="18" height="36" rx="9" fill="${strVActive ? 'var(--disc-active)' : 'url(#gPill)'}" stroke="var(--pill-edge)" stroke-width="1"/>
        <line x1="0" y1="-8" x2="0" y2="8" stroke="#ffffff" stroke-width="2" stroke-linecap="round" pointer-events="none"/>
      </g>`;

      // 6. Bottom-Left Reset / Center Button
      const [cx, cy] = P(135, 88);
      s += `<g transform="translate(${cx} ${cy})" class="stretch-pill" data-action="reset-center" filter="url(#fShadow)" style="cursor:pointer" pointer-events="all">
        <circle cx="0" cy="0" r="20" fill="rgba(0,0,0,0.001)" pointer-events="all"/>
        <circle cx="0" cy="0" r="14" fill="url(#gPill)" stroke="var(--pill-edge)" stroke-width="1"/>
        <circle cx="0" cy="0" r="7" fill="none" stroke="#ffffff" stroke-width="1.5" pointer-events="none"/>
        <circle cx="0" cy="0" r="2.5" fill="#ffffff" pointer-events="none"/>
      </g>`;

      // If in Perfect View, also overlay the in-plane cardinal move arrows!
      if (inPV) {
        // Front/Back: X & Y; Top/Bottom: X & Z; Side: Z & Y
        const screenAxes = planeAxes(
          new T.Vector3(1,0,0).applyQuaternion(camera.quaternion).toArray(),
          new T.Vector3(0,1,0).applyQuaternion(camera.quaternion).toArray()
        );
        const conesPV = [
          { axis: screenAxes.vertical, deg: -90, col: 'var(--y-col)', label: 'Y' },
          { axis: screenAxes.horizontal, deg: 180, col: 'var(--x-col)', label: 'X' }
        ];
        conesPV.forEach(c => {
          const [px, py] = P(c.deg, 114);
          s += `<g transform="translate(${px} ${py}) rotate(${c.deg + 90})" class="axis-cone" data-action="3d-axis" data-axis="${c.axis}">
            <polygon points="0,-14 9,8 -9,8" fill="${c.col}" stroke="rgba(255 255 255 / 0.75)" stroke-width="1" stroke-linejoin="round"/>
          </g>`;
        });
      }
    }

    s = s.split('#ffffff').join('var(--ink)').split('#222427').join('var(--disc)').split('#363a40').join('var(--disc-active)').split('rgba(255,255,255,').join('rgba(var(--ink-rgb),').split('rgba(255, 255, 255, ').join('rgba(var(--ink-rgb), ');
    svg.innerHTML = s;
  }


  const toSvgCoords = (e) => {
    const pt = new DOMPoint(e.clientX, e.clientY);
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  };

  const getScreenUnitsPerPixel = () => camera.isOrthographicCamera
    ? (camera.top-camera.bottom) / camera.zoom / viewportHeight
    : (2 * Math.tan(camera.fov * Math.PI / 360) * cam.r) / camera.zoom / viewportHeight;

  function showHud(text) {
    deltaHud.textContent = text;
    deltaHud.classList.add('show');
  }
  function hideHud() {
    deltaHud.classList.remove('show');
    dirSnapHud.classList.remove('show');
  }

  listen(svg, 'pointerdown', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target || !selectedObject || activeAction || e.button !== 0) return;
    const action = target.dataset.action;
    const pt = toSvgCoords(e);

    // Reset button action
    if (action === 'reset-center') {
      if (selectedObject) {
        activeAction = {type:'reset', id:e.pointerId};
        begin('reset');
        if (!activeAction || disposed) return;
        applyPose(resetPose);
        finish('transform-end', 'reset', pose());
        renderGizmo();
        showHud('Reset to Center');
        later(hideHud, 800);
      }
      return;
    }

    activeAction = {
      id: e.pointerId,
      type: action,
      axis: target.dataset.axis,
      arc: target.dataset.arc,
      sx: e.clientX,
      sy: e.clientY,
      lx: e.clientX,
      ly: e.clientY,
      pt0: pt,
      origPos: selectedObject ? selectedObject.position.clone() : new T.Vector3(),
      origQuat: selectedObject ? selectedObject.quaternion.clone() : new T.Quaternion(),
      origScale: selectedObject ? selectedObject.scale.clone() : new T.Vector3(1, 1, 1),
      camYaw: cam.yaw,
      camPitch: cam.pitch,
      startAngle: Math.atan2(pt.y - C, pt.x - C),
      dirSnapLocked: null,
      emittedDx: 0,
      emittedDy: 0,
      emittedValue: 0,
      emittedFactor: 1
    };

    begin(action);
    if (!activeAction || disposed) return;
    try { svg.setPointerCapture(e.pointerId); } catch (_) {}

    // Visual guide line initialization
    if (selectedObject) {
      if (action === '3d-axis') {
        const axisVec = activeAction.axis === 'x' ? new T.Vector3(1, 0, 0) : activeAction.axis === 'y' ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1);
        const col = activeAction.axis === 'x' ? 0xff7675 : activeAction.axis === 'y' ? 0xa29bfe : 0x55efc4;
        setSceneGuideRay(selectedObject.position, axisVec, col);
      } else if (action === '3d-arc') {
        const norm = activeAction.arc === 'pitch' ? new T.Vector3(1, 0, 0) : activeAction.arc === 'yaw' ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1);
        setSceneRotationRing(selectedObject.position, norm, 0xffffff);
      }
    }

    renderGizmo();
    e.preventDefault();
  });

  const moveAction = (e) => {
    if (!activeAction || e.pointerId !== activeAction.id || !selectedObject) return;

    const dx = e.clientX - activeAction.sx;
    const dy = e.clientY - activeAction.sy;
    if (Math.hypot(dx, dy) < 5 && !activeAction.moved) return;
    activeAction.moved = true;
    const k = getScreenUnitsPerPixel();
    const right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    let gesture = null;

    // ── 1. 3D AXIS DRAG ──
    if (activeAction.type === '3d-axis') {
      const axisVec = activeAction.axis === 'x' ? new T.Vector3(1, 0, 0) : activeAction.axis === 'y' ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1);
      
      // Project 3D axis onto screen
      const screenDir = axisVec.clone().applyQuaternion(camera.quaternion.clone().invert());
      const projLen = Math.hypot(screenDir.x, screenDir.y);
      const ux = projLen > 0.1 ? screenDir.x / projLen : 1;
      const uy = projLen > 0.1 ? -screenDir.y / projLen : 0;

      const along = dx * ux + dy * uy;
      const dist = along * k * 1.2;
      selectedObject.position.copy(activeAction.origPos).addScaledVector(axisVec, dist);
      gesture = {kind:'move-axis', axis:activeAction.axis, distance:dist-activeAction.emittedValue};
      activeAction.emittedValue = dist;
      
      showHud(`Δ${activeAction.axis.toUpperCase()}: ${dist >= 0 ? '+' : ''}${dist.toFixed(2)}m`);
    }

    // ── 2. 3D ROTATION ARCS (Pitch, Yaw, Roll with 15° Snaps) ──
    else if (activeAction.type === '3d-arc') {
      const pt = toSvgCoords(e);
      const angle = Math.atan2(pt.y - C, pt.x - C);
      const angleDiff = accumulateAngle(activeAction.lastAngle ?? activeAction.startAngle, activeAction.angleTotal ?? 0, angle);
      activeAction.lastAngle = angle;
      activeAction.angleTotal = angleDiff;

      const deg = -angleDiff * 180 / Math.PI;

      const rotAxis = activeAction.arc === 'pitch' ? new T.Vector3(1, 0, 0) : activeAction.arc === 'yaw' ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1);
      const q = new T.Quaternion().setFromAxisAngle(rotAxis, deg * Math.PI / 180);
      selectedObject.quaternion.copy(activeAction.origQuat).premultiply(q);
      const totalRadians = deg * Math.PI / 180;
      const axis = activeAction.arc === 'pitch' ? 'x' : activeAction.arc === 'yaw' ? 'y' : 'z';
      gesture = {kind:'rotate-axis', axis, radians:totalRadians-activeAction.emittedValue};
      activeAction.emittedValue = totalRadians;

      showHud(`${activeAction.arc.toUpperCase()}: ${deg >= 0 ? '+' : ''}${Math.round(deg)}°`);
    }

    // ── 3. 3D TRACKBALL (Free Rotate Center Cube) ──
    else if (activeAction.type === '3d-trackball') {
      const rotSpeed = 0.008;
      const qY = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -dx * rotSpeed);
      const qX = new T.Quaternion().setFromAxisAngle(right, -dy * rotSpeed);
      selectedObject.quaternion.copy(activeAction.origQuat).premultiply(qY).premultiply(qX);
      const frameDx = e.clientX - activeAction.lx;
      const frameDy = e.clientY - activeAction.ly;
      activeAction.lx = e.clientX;
      activeAction.ly = e.clientY;
      gesture = {kind:'trackball', dx:frameDx, dy:frameDy};

      showHud(`Free 3D Rotate`);
    }

    // ── 4. 2D PUCKS (Screen Pan with 4-Way Direction Snap) ──
    else if (activeAction.type === '2d-puck') {
      const totalDist = Math.hypot(dx, dy);
      let finalDx = dx, finalDy = dy;

      // Paper Rockets Lock is strict: choose one cardinal axis for the whole drag.
      if (transformLocked && totalDist > 5) {
        if (!activeAction.dirSnapLocked) activeAction.dirSnapLocked = Math.abs(dx) >= Math.abs(dy) ? 'H' : 'V';
        if (activeAction.dirSnapLocked === 'H') finalDy = 0;
        else finalDx = 0;
        dirSnapHud.style.left = `${e.clientX}px`;
        dirSnapHud.style.top = `${e.clientY}px`;
        dirSnapHud.classList.add('show');
      } else {
        dirSnapHud.classList.remove('show');
      }

      selectedObject.position.copy(activeAction.origPos)
        .addScaledVector(right, finalDx * k)
        .addScaledVector(up, -finalDy * k);
      gesture = {kind:'move-2d', dx:finalDx-activeAction.emittedDx, dy:finalDy-activeAction.emittedDy, locked:transformLocked};
      activeAction.emittedDx = finalDx;
      activeAction.emittedDy = finalDy;

      showHud(`Screen Move: ΔX ${(finalDx * k).toFixed(2)}m  ΔY ${(-finalDy * k).toFixed(2)}m`);
    }

    // ── 5. 2D ROTATION (Screen Roll) ──
    else if (activeAction.type === '2d-rotate') {
      const pt = toSvgCoords(e);
      const angle = Math.atan2(pt.y - C, pt.x - C);
      const angleDiff = accumulateAngle(activeAction.lastAngle ?? activeAction.startAngle, activeAction.angleTotal ?? 0, angle);
      activeAction.lastAngle = angle;
      activeAction.angleTotal = angleDiff;

      let deg = -angleDiff * 180 / Math.PI;
      if (transformLocked) deg = Math.round(deg / 15) * 15;

      const viewNormal = new T.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
      const q = new T.Quaternion().setFromAxisAngle(viewNormal, deg * Math.PI / 180);
      selectedObject.quaternion.copy(activeAction.origQuat).premultiply(q);
      const totalRadians = deg * Math.PI / 180;
      gesture = {kind:'rotate-2d', radians:totalRadians-activeAction.emittedValue, locked:transformLocked};
      activeAction.emittedValue = totalRadians;

      showHud(`Screen Roll: ${deg >= 0 ? '+' : ''}${Math.round(deg)}°`);
    }

    // ── 6. 2D UNIFORM SCALE (Corner Handle) ──
    else if (activeAction.type === '2d-scale-uniform') {
      const result = uniformScale(activeAction.origScale.toArray(), (-dx - dy) * 0.005);
      const clamped = result[0] / activeAction.origScale.x;
      selectedObject.scale.fromArray(result);
      gesture = {kind:'scale-2d', axis:'uniform', factor:clamped/activeAction.emittedFactor, locked:transformLocked};
      activeAction.emittedFactor = clamped;

      showHud(`Scale Uniform: ${clamped.toFixed(2)}×`);
    }

    // ── 7. 2D HORIZONTAL STRETCH ──
    else if (activeAction.type === '2d-stretch-h') {
      selectedObject.scale.x = stretchScale(activeAction.origScale.x, dx * 0.006);
      const factor = selectedObject.scale.x / activeAction.origScale.x;
      gesture = {kind:'scale-2d', axis:'width', factor:factor/activeAction.emittedFactor, locked:transformLocked};
      activeAction.emittedFactor = factor;

      showHud(`Stretch Width: ${selectedObject.scale.x.toFixed(2)}×`);
    }

    // ── 8. 2D VERTICAL STRETCH ──
    else if (activeAction.type === '2d-stretch-v') {
      selectedObject.scale.y = stretchScale(activeAction.origScale.y, -dy * 0.006);
      const factor = selectedObject.scale.y / activeAction.origScale.y;
      gesture = {kind:'scale-2d', axis:'height', factor:factor/activeAction.emittedFactor, locked:transformLocked};
      activeAction.emittedFactor = factor;

      showHud(`Stretch Height: ${selectedObject.scale.y.toFixed(2)}×`);
    }

    if (gesture) emit({...transaction, type:'transform-update', pose:pose(), gesture});
    renderGizmo();
  };
  listen(window, 'pointermove', moveAction);

  const endAction = (e) => {
    if (!activeAction || e.pointerId !== activeAction.id) return;
    moveAction(e);
    if (!activeAction) return;
    const action = activeAction;
    const totalDist = Math.hypot(e.clientX - action.sx, e.clientY - action.sy);
    let view = null;
    
    // Tap on axis cone: smooth snap camera to look down that axis
    if (!action.moved && totalDist < 5 && action.type === '3d-axis') {
      if (action.axis === 'y') view = [cam.yaw, Math.PI / 2 - 0.02];
      else if (action.axis === 'x') view = [Math.PI / 2, 0];
      else if (action.axis === 'z') view = [0, 0];
    }

    finish('transform-end', action.type, pose());
    setSceneGuideRay(null);
    setSceneRotationRing(null);
    later(hideHud, 700);
    renderGizmo();
    if (view) flyCameraTo(...view);
  };

  listen(window, 'pointerup', endAction);
  listen(window, 'pointercancel', e => { if (activeAction?.id === e.pointerId) cancelAction(); });


  function cancelAction() {
    if (!activeAction) return;
    const pointerId = activeAction.id;
    const action = activeAction.type;
    if (before && selectedObject) applyPose(before);
    finish('transform-cancel', action, pose());
    if (svg.hasPointerCapture(pointerId)) svg.releasePointerCapture(pointerId);
    emit({type:'guide', guide:null});
    hideHud(); renderGizmo();
  }
  listen(window, 'keydown', e => { if (e.key === 'Escape') cancelAction(); });
  listen(window, 'blur', cancelAction);
  listen(svg, 'lostpointercapture', e => { if (activeAction?.id === e.pointerId) cancelAction(); });
  function setState(state = {}) {
    if (disposed) throw new Error('Spatial gizmo is disposed');
    if (state.selection) validatePose(state.selection.pose);
    if (state.selection && (typeof state.selection.id !== 'string' || !state.selection.id)) throw new TypeError('Selection requires a nonempty string ID');
    if (state.resetPose) validatePose(state.resetPose);
    for (const key of ['distance','viewportHeight','yaw','pitch']) {
      if (state[key] !== undefined && !Number.isFinite(state[key])) throw new TypeError(key+' must be finite');
    }
    if (state.mode !== undefined && !['2d','3d'].includes(state.mode)) throw new TypeError('Invalid gizmo mode');
    if (state.camera && (!(state.camera.isPerspectiveCamera || state.camera.isOrthographicCamera) ||
      !Number.isFinite(state.camera.zoom) || state.camera.zoom <= 0 ||
      ![...state.camera.position.toArray(),...state.camera.quaternion.toArray()].every(Number.isFinite) ||
      Math.hypot(...state.camera.quaternion.toArray()) < 1e-12 ||
      (state.camera.isOrthographicCamera && (![state.camera.left,state.camera.right,state.camera.top,state.camera.bottom].every(Number.isFinite) || state.camera.right <= state.camera.left || state.camera.top <= state.camera.bottom)) ||
      (state.camera.isPerspectiveCamera && (!Number.isFinite(state.camera.fov) || state.camera.fov <= 0 || state.camera.fov >= 180)))) {
      throw new TypeError('Expected a perspective or orthographic camera with valid zoom and field of view');
    }
    if (state.mode && state.mode !== gizmoMode) cancelAction();
    if ('selection' in state) {
      const nextId = state.selection?.id ?? null;
      if (nextId !== selectionId) cancelAction();
      selectionId = nextId;
      if (!activeAction) {
        selectedObject = state.selection ? new T.Object3D() : null;
        if (selectedObject) applyPose(state.selection.pose);
      }
    }
    if (!activeAction) {
      if (state.camera) { camera = state.camera.clone(); camera.updateMatrixWorld(); }
      if (state.distance !== undefined) cam.r = Math.max(0.001, state.distance);
      if (state.viewportHeight !== undefined) viewportHeight = Math.max(1, state.viewportHeight);
      if (state.yaw !== undefined) cam.yaw = state.yaw;
      if (state.pitch !== undefined) cam.pitch = state.pitch;
    }
    if (state.mode) {
      gizmoMode = state.mode;
      if (gizmoMode === '3d') transformLocked = false;
      syncLockButton();
    }
    if (state.resetPose) resetPose = structuredClone(state.resetPose);
    renderGizmo();
  }
  try { setState(options.initialState); }
  catch(error) { abort.abort(); host.remove(); throw error; }
  return {setState, cancel:cancelAction, dispose() {
    if (disposed) return;
    cancelAction(); disposed = true; abort.abort(); themeWatch.disconnect();
    timers.forEach(clearTimeout); timers.clear(); host.remove();
  }};
}
