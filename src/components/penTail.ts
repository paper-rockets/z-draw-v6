/**
 * Pen prediction tail.
 *
 * The 3D line trails a little behind the pen: it is smoothed, and it is rebuilt on the next
 * frame. This draws a short flat line, straight on top of the canvas, from where the 3D line
 * ends to the pen tip and a little further along the browser's own guess of where the pen is
 * going (PointerEvent.getPredictedEvents). It is redrawn on every pen move and wiped when the
 * pen lifts or stops, so it never stays on the drawing.
 *
 * Owner switch: Preferences > "Line keeps up with the pen" (localStorage remix3d_pen_prediction).
 */

export const PEN_PREDICTION_KEY = 'remix3d_pen_prediction';
export const PEN_PREDICTION_EVENT = 'remix3d:pen-prediction';

export function readPenPrediction(): boolean {
  try {
    return localStorage.getItem(PEN_PREDICTION_KEY) !== 'off';
  } catch (_) {
    return true;
  }
}

export function writePenPrediction(on: boolean): void {
  try {
    localStorage.setItem(PEN_PREDICTION_KEY, on ? 'on' : 'off');
  } catch (_) {}
  window.dispatchEvent(new Event(PEN_PREDICTION_EVENT));
}

/** A tail longer than this is not lag but a gap (for example the pen is off the sheet): skip it. */
const MAX_GAP_PX = 110;
/** Wipe the tail when no pen move has arrived for this long; the 3D line has caught up by then. */
const IDLE_CLEAR_MS = 90;

export interface TailPoint {
  x: number;
  y: number;
}

export class PenTail {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private drawn = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  attach(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
  }

  /** tip = end of the 3D line, pen = where the pen is now, ahead = predicted points (all canvas pixels). */
  draw(tip: TailPoint, pen: TailPoint, ahead: TailPoint[], color: string, alpha: number, widthPx: number) {
    const cv = this.canvas;
    const ctx = this.ctx;
    if (!cv || !ctx) return;
    if (Math.hypot(pen.x - tip.x, pen.y - tip.y) > MAX_GAP_PX) {
      this.clear();
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(cv.clientWidth * dpr);
    const h = Math.round(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.clientWidth, cv.clientHeight);
    ctx.globalAlpha = Math.max(0.15, Math.min(1, alpha));
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(pen.x, pen.y);
    for (const p of ahead) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    this.drawn = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.clear(), IDLE_CLEAR_MS);
  }

  clear() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (!this.drawn || !this.canvas || !this.ctx) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawn = false;
  }
}
