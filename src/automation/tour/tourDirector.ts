import * as THREE from 'three';
import { StudioEngine } from '../../core/studioEngine';
import { BrushSettings, Layer, SymmetryMode, ToolType } from '../../types';
import { PointerVisualState } from '../types';
import { easeInOutCubic, generateHumanStrokePath } from '../humanMotion';
import { closeSheet } from '../../components/studio/panelStore';

/** Thrown out of every wait when the owner presses Stop; the tour then puts the drawing back. */
export class TourStopped extends Error {
  constructor() {
    super('tour stopped');
  }
}

export interface TourCaption {
  title: string;
  text: string;
}

export interface TourDirectorOptions {
  engine: StudioEngine;
  setTool: (tool: ToolType) => void;
  getBrushSettings: () => BrushSettings;
  getActiveLayer: () => Layer;
  getSymmetry: () => SymmetryMode;
  setBrushSettings?: (fn: (prev: BrushSettings) => BrushSettings) => void;
  setSymmetry?: (mode: SymmetryMode) => void;
  onPointer: (state: PointerVisualState) => void;
  onSpot: (el: Element | null) => void;
  onCaption: (caption: TourCaption | null) => void;
}

/** A shape point in tour units: (0,0) is the middle of the drawing area, 1 is about a quarter of the short side. */
export type TourPoint = [number, number];

/** First copy of a button that is actually on screen (phone and tablet layouts can both be in the page). */
const q = (testId: string) =>
  Array.from(document.querySelectorAll(`[data-testid="${testId}"]`)).find((el) => isShown(el)) ?? null;

export function isShown(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05;
}

/**
 * Drives the real app for the guided tour: it presses the real buttons, draws real lines and
 * turns the real view, and moves a visible pointer so the watcher can follow along.
 * Skip fast-forwards the current step (its actions still happen, instantly), Stop ends the tour.
 */
export class TourDirector {
  private stopped = false;
  private skipping = false;
  private pointer: PointerVisualState = {
    visible: true,
    x: 0,
    y: 0,
    isDown: false,
    isDragging: false,
    pointerType: 'mouse',
    ripple: false,
    rippleKey: 0,
    secondaryTouch: null,
    callout: null,
  };

  constructor(private o: TourDirectorOptions) {
    this.pointer.x = window.innerWidth * 0.5;
    this.pointer.y = window.innerHeight * 0.75;
    this.pointer.pointerType = window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse';
  }

  get engine() {
    return this.o.engine;
  }

  stop() {
    this.stopped = true;
  }

  skip() {
    this.skipping = true;
  }

  /** Called at the start of every step. */
  beginStep() {
    this.check();
    this.skipping = false;
  }

  hidePointer() {
    this.pointer = { ...this.pointer, visible: false, isDown: false, isDragging: false, secondaryTouch: null };
    this.o.onPointer({ ...this.pointer });
  }

  private check() {
    if (this.stopped) throw new TourStopped();
  }

  private push() {
    this.o.onPointer({ ...this.pointer });
  }

  async wait(ms: number) {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      this.check();
      if (this.skipping) return;
      await new Promise((r) => setTimeout(r, Math.min(50, end - performance.now())));
    }
    this.check();
  }

  /** Runs fn(t) every frame for t = 0..1; jumps straight to t = 1 when skipping. */
  private async animate(ms: number, fn: (t: number) => void) {
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        if (this.stopped) return resolve();
        const t = this.skipping ? 1 : Math.min(1, (now - start) / ms);
        fn(t);
        if (t >= 1) resolve();
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    this.check();
  }

  say(title: string, text: string) {
    this.check();
    this.o.onCaption({ title, text });
  }

  /** Lights up a real button (by test id), or nothing. Returns the element when it is on screen. */
  spot(testId: string | null): HTMLElement | null {
    this.check();
    const el = testId ? q(testId) : null;
    const shown = isShown(el) ? el : null;
    this.o.onSpot(shown);
    return shown;
  }

  spotEl(el: Element | null): HTMLElement | null {
    this.check();
    const shown = isShown(el) ? el : null;
    this.o.onSpot(shown);
    return shown;
  }

  /** Right-click / long-press on the canvas: opens the pen quick menu the same way the app does. */
  async canvasHoldMenu(p: TourPoint, holdMs = 700) {
    const { x, y } = this.toScreen(p);
    await this.moveTo(x, y);
    this.pointer.isDown = true;
    this.pointer.ripple = true;
    this.pointer.rippleKey = Date.now();
    this.push();
    await this.wait(holdMs);
    document.querySelector('[data-zd-canvas]')?.dispatchEvent(
      new MouseEvent('contextmenu', { clientX: x, clientY: y, button: 2, bubbles: true, cancelable: true })
    );
    this.pointer.isDown = false;
    this.pointer.ripple = false;
    this.push();
  }

  find(testId: string): HTMLElement | null {
    const el = q(testId);
    return isShown(el) ? el : null;
  }

  async moveTo(x: number, y: number, ms = 450) {
    const fx = this.pointer.x;
    const fy = this.pointer.y;
    this.pointer.visible = true;
    await this.animate(ms, (t) => {
      const e = easeInOutCubic(t);
      this.pointer.x = fx + (x - fx) * e;
      this.pointer.y = fy + (y - fy) * e;
      this.push();
    });
  }

  /** Moves the pointer to a real element, shows a tap, and clicks it for real. */
  async tapEl(el: HTMLElement | null, spotlight = true): Promise<boolean> {
    this.check();
    if (!isShown(el)) return false;
    if (spotlight) this.o.onSpot(el);
    const r = el.getBoundingClientRect();
    await this.moveTo(r.left + r.width / 2, r.top + r.height / 2);
    await this.wait(150);
    this.pointer.isDown = true;
    this.pointer.ripple = true;
    this.pointer.rippleKey = Date.now();
    this.push();
    el.click();
    await this.wait(200);
    this.pointer.isDown = false;
    this.pointer.ripple = false;
    this.push();
    return true;
  }

  tap(testId: string, spotlight = true) {
    return this.tapEl(this.find(testId), spotlight);
  }

  closeMenus() {
    closeSheet();
  }

  /** Sets a slider (or number box) the way a finger would, so the app's own handlers run. */
  async slide(el: HTMLInputElement | null, from: number, to: number, ms = 900) {
    if (!el || !isShown(el)) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const r = el.getBoundingClientRect();
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const xOf = (v: number) => r.left + ((v - min) / (max - min)) * r.width;
    await this.moveTo(xOf(from), r.top + r.height / 2);
    this.pointer.isDown = true;
    this.push();
    let last = NaN;
    await this.animate(ms, (t) => {
      const v = Math.round(from + (to - from) * easeInOutCubic(t));
      this.pointer.x = xOf(v);
      this.push();
      if (v === last) return;
      last = v;
      setter?.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    this.pointer.isDown = false;
    this.push();
  }

  // ---- Drawing -----------------------------------------------------------------------------

  private canvasRect(): DOMRect {
    const el = document.querySelector('[data-zd-canvas]');
    return el ? el.getBoundingClientRect() : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  }

  /** Tour units -> screen pixels. The middle sits a little above centre, clear of the bottom bar. */
  toScreen([u, v]: TourPoint): { x: number; y: number } {
    const r = this.canvasRect();
    const s = Math.min(r.width, r.height) * 0.22;
    return { x: r.left + r.width * 0.5 + u * s, y: r.top + r.height * 0.45 + v * s };
  }

  private toNdc(x: number, y: number) {
    const r = this.canvasRect();
    return { nx: ((x - r.left) / r.width) * 2 - 1, ny: -((y - r.top) / r.height) * 2 + 1 };
  }

  /** Draws (or erases) one line through the given points with a human-looking hand. */
  stroke(points: TourPoint[], ms = 1200, tool: 'brush' | 'eraser' = 'brush') {
    return this.strokeScreenPoints(points.map((p) => this.toScreen(p)), ms, tool);
  }

  /** Screen pixels of a point in the drawing's own 3D space. */
  worldToScreen(p: THREE.Vector3): { x: number; y: number } {
    const r = this.canvasRect();
    const camera = this.o.engine.cameraController.camera;
    camera.updateMatrixWorld(true);
    const world = p.clone().applyMatrix4(this.o.engine.getModelRoot().matrixWorld);
    const ndc = world.project(camera);
    return { x: r.left + ((ndc.x + 1) / 2) * r.width, y: r.top + ((1 - ndc.y) / 2) * r.height };
  }

  /** Draws a line through points in 3D: the pen goes where each point shows on screen, landing on the active sheet. */
  strokeWorld(points: THREE.Vector3[], ms = 1200) {
    // A steadier hand than the tour's own scribbles: these lines are traced from a plan.
    return this.strokeScreenPoints(points.map((p) => this.worldToScreen(p)), ms, 'brush', 0.0005);
  }

  /** Changes the brush the way the app's own menus do. */
  setBrush(change: Partial<BrushSettings>) {
    this.check();
    this.o.setBrushSettings?.((prev) => ({ ...prev, ...change }));
  }

  /** Changes the brush from what it is now (for picking a whole brush preset). */
  setBrushWith(fn: (prev: BrushSettings) => BrushSettings) {
    this.check();
    this.o.setBrushSettings?.(fn);
  }

  setSymmetry(mode: SymmetryMode) {
    this.check();
    this.o.setSymmetry?.(mode);
  }

  /** Sets the point the view turns round, at once (so strokes aimed right after land where expected). */
  lookAt(p: THREE.Vector3) {
    const engine = this.o.engine;
    engine.cameraController.setTargetPosition(p.x, p.y, p.z);
    engine.cameraTarget.copy(p);
  }

  /** Tap on the canvas at a point in 3D (for Select). */
  async tapWorld(p: THREE.Vector3) {
    const { x, y } = this.worldToScreen(p);
    await this.canvasTapScreen(x, y);
  }

  /** Drag on the canvas from a point in 3D by a screen offset in pixels (for moving a selection). */
  async dragWorld(p: THREE.Vector3, dx: number, dy: number, ms = 1100) {
    const a = this.worldToScreen(p);
    await this.canvasDragScreen(a, { x: a.x + dx, y: a.y + dy }, ms);
  }

  /** Glides the view to look from a direction (theta round, phi down from the top), with the pointer shown dragging. */
  async view(theta: number, phi: number, radius?: number, ms = 1600) {
    const engine = this.o.engine;
    const from = engine.getCameraSpherical();
    const r0 = from.radius;
    let dT = theta - from.theta;
    while (dT > Math.PI) dT -= Math.PI * 2;
    while (dT < -Math.PI) dT += Math.PI * 2;
    const t0 = from.theta;
    const p0 = from.phi;
    await this.animate(ms, (t) => {
      const e = easeInOutCubic(t);
      engine.setCameraView(t0 + dT * e, p0 + (phi - p0) * e, radius === undefined ? undefined : r0 + (radius - r0) * e, true);
    });
  }

  async strokeScreenPoints(screen: { x: number; y: number }[], ms: number, tool: 'brush' | 'eraser', tremble = 0.002) {
    this.check();
    const r = this.canvasRect();
    const norm = screen.map((p) => ({ x: (p.x - r.left) / r.width, y: (p.y - r.top) / r.height }));
    const samples = generateHumanStrokePath(norm, ms, { start: 0.35, middle: 0.85, end: 0.3 }, tremble);
    if (samples.length === 0) return;
    await this.moveTo(screen[0].x, screen[0].y, 350);
    const engine = this.o.engine;
    const brush = this.o.getBrushSettings();
    const layer = this.o.getActiveLayer();
    const symmetry = this.o.getSymmetry();
    const first = this.toNdc(screen[0].x, screen[0].y);
    engine.startStroke(first.nx, first.ny, brush, tool, layer, samples[0].pressure, symmetry);
    this.pointer.isDown = true;
    this.pointer.isDragging = true;
    this.push();
    let i = 0;
    try {
      await this.animate(ms, (t) => {
        const until = t * ms;
        while (i < samples.length && (samples[i].timeMs <= until || t >= 1)) {
          const s = samples[i++];
          const x = r.left + s.x * r.width;
          const y = r.top + s.y * r.height;
          const n = this.toNdc(x, y);
          engine.addStrokePoint(n.nx, n.ny, brush, tool, s.pressure, symmetry);
          this.pointer.x = x;
          this.pointer.y = y;
        }
        this.push();
      });
    } finally {
      engine.endStroke(brush, tool, layer.id, symmetry);
      this.pointer.isDown = false;
      this.pointer.isDragging = false;
      this.push();
    }
  }

  /** Real pointer events on the canvas (used for Select: tap a line, then drag it). */
  private fire(type: string, x: number, y: number, buttons: number) {
    const el = document.querySelector('[data-zd-canvas]');
    el?.dispatchEvent(
      new PointerEvent(type, {
        pointerType: 'mouse',
        pointerId: 71,
        isPrimary: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons,
        bubbles: true,
        cancelable: true,
      })
    );
  }

  canvasTap(p: TourPoint) {
    const { x, y } = this.toScreen(p);
    return this.canvasTapScreen(x, y);
  }

  private async canvasTapScreen(x: number, y: number) {
    await this.moveTo(x, y);
    this.pointer.isDown = true;
    this.pointer.ripple = true;
    this.pointer.rippleKey = Date.now();
    this.push();
    this.fire('pointerdown', x, y, 1);
    await this.wait(120);
    this.fire('pointerup', x, y, 0);
    this.pointer.isDown = false;
    this.pointer.ripple = false;
    this.push();
  }

  canvasDrag(from: TourPoint, to: TourPoint, ms = 1100) {
    return this.canvasDragScreen(this.toScreen(from), this.toScreen(to), ms);
  }

  private async canvasDragScreen(a: { x: number; y: number }, b: { x: number; y: number }, ms: number) {
    await this.moveTo(a.x, a.y);
    this.pointer.isDown = true;
    this.pointer.isDragging = true;
    this.push();
    this.fire('pointerdown', a.x, a.y, 1);
    try {
      await this.animate(ms, (t) => {
        const e = easeInOutCubic(t);
        this.pointer.x = a.x + (b.x - a.x) * e;
        this.pointer.y = a.y + (b.y - a.y) * e;
        this.fire('pointermove', this.pointer.x, this.pointer.y, 1);
        this.push();
      });
    } finally {
      this.fire('pointerup', b.x, b.y, 0);
      this.pointer.isDown = false;
      this.pointer.isDragging = false;
      this.push();
    }
  }

  // ---- View --------------------------------------------------------------------------------

  /** Turns the view, with one finger (or the mouse) shown dragging across empty space. */
  async orbit(dTheta: number, dPhi: number, ms = 1800) {
    const r = this.canvasRect();
    const x0 = r.left + r.width * 0.78;
    const y0 = r.top + r.height * 0.3;
    await this.moveTo(x0, y0, 350);
    this.pointer.isDown = true;
    this.pointer.isDragging = true;
    this.push();
    let prev = 0;
    await this.animate(ms, (t) => {
      const e = easeInOutCubic(t);
      this.o.engine.orbitCamera(dTheta * (e - prev), dPhi * (e - prev));
      prev = e;
      this.pointer.x = x0 - dTheta * 120 * e;
      this.pointer.y = y0 + dPhi * 120 * e;
      this.push();
    });
    this.pointer.isDown = false;
    this.pointer.isDragging = false;
    this.push();
  }

  /** Pinch: two finger dots move apart (zoom in) or together (zoom out). */
  async pinch(amount: number, ms = 1300) {
    const r = this.canvasRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.45;
    let prev = 0;
    this.pointer.isDown = true;
    await this.animate(ms, (t) => {
      const e = easeInOutCubic(t);
      this.o.engine.zoom(amount * (e - prev));
      prev = e;
      const gap = 50 + (amount < 0 ? e : 1 - e) * 70;
      this.pointer.x = cx - gap;
      this.pointer.y = cy + gap * 0.4;
      this.pointer.secondaryTouch = { x: cx + gap, y: cy - gap * 0.4 };
      this.push();
    });
    this.pointer.isDown = false;
    this.pointer.secondaryTouch = null;
    this.push();
  }

  setTool(tool: ToolType) {
    this.o.setTool(tool);
  }
}
