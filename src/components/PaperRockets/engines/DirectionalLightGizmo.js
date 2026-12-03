/**
 * DirectionalLightGizmo.js
 * PaperRockets 3D Directional Sun / Light Orientation Mini-Orb
 * 
 * Features:
 * - Canvas 2D shaded grey sphere with real-time diffuse illumination
 * - White ring with a center dot on the lit spot (the shared ring look, gizmoLook.js)
 * - Dashed crosshair with "Latitude" and "Longitude" labels during drag
 * - Live degree readout ("90° 30°")
 * - 15° magnetic angular snapping ticks
 */

import * as THREE from 'three';
import { INK, FONT, labelStyle } from './gizmoLook.js';

export class DirectionalLightGizmo {
  constructor(container, options = {}) {
    this.container = container || document.body;
    this.size = options.size || 128;
    this.azimuth = options.initialAzimuth ?? 90;
    this.elevation = options.initialElevation ?? 30;

    this.onDirectionChange = null;
    this.onSetAsViewDirection = null;

    this._createDOM();
    this._bindEvents();
    this.render();
  }

  _createDOM() {
    this.wrapper = document.createElement('div');
    this.wrapper.style.cssText = `
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      user-select: none;
    `;

    this.canvasContainer = document.createElement('div');
    this.canvasContainer.style.cssText = `
      position: relative;
      width: ${this.size}px;
      height: ${this.size}px;
    `;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.canvas.style.cssText = `
      cursor: grab;
      touch-action: none;
      border-radius: 50%;
    `;
    this.ctx = this.canvas.getContext('2d');

    this.hud = document.createElement('div');
    this.hud.style.cssText = `
      position: absolute;
      inset: 0;
      pointer-events: none;
      display: none;
      align-items: center;
      justify-content: center;
    `;

    this.hud.innerHTML = `
      <div style="position: absolute; width: 100%; height: 1px; border-top: 1px dashed rgba(242,239,232,0.75);"></div>
      <div style="position: absolute; height: 100%; width: 1px; border-left: 1px dashed rgba(242,239,232,0.75);"></div>
      <div style="position: absolute; top: -26px; ${labelStyle()} font-size: 11px; padding: 2px 7px;">Latitude</div>
      <div style="position: absolute; right: -70px; ${labelStyle()} font-size: 11px; padding: 2px 7px;">Longitude</div>
    `;

    this.readout = document.createElement('div');
    this.readout.style.cssText = `
      margin-top: 8px;
      ${labelStyle()}
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    `;

    this.viewBtn = document.createElement('button');
    this.viewBtn.textContent = 'Set as view direction';
    this.viewBtn.style.cssText = `
      margin-top: 6px;
      ${labelStyle()}
      font-family: ${FONT};
      font-size: 12px;
      padding: 6px 12px;
      cursor: pointer;
    `;
    this.viewBtn.addEventListener('click', () => {
      if (this.onSetAsViewDirection) this.onSetAsViewDirection();
    });

    this.canvasContainer.appendChild(this.canvas);
    this.canvasContainer.appendChild(this.hud);
    this.wrapper.appendChild(this.canvasContainer);
    this.wrapper.appendChild(this.readout);
    this.wrapper.appendChild(this.viewBtn);
    this.container.appendChild(this.wrapper);
  }

  _bindEvents() {
    let isDragging = false;
    let startX = 0, startY = 0;
    let startAz = this.azimuth, startEl = this.elevation;

    this.canvas.addEventListener('pointerdown', (e) => {
      e.target.setPointerCapture(e.pointerId);
      isDragging = true;
      this.canvas.style.cursor = 'grabbing';
      this.hud.style.display = 'flex';
      startX = e.clientX;
      startY = e.clientY;
      startAz = this.azimuth;
      startEl = this.elevation;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      let newAz = (startAz + dx * 1.0) % 360;
      if (newAz < 0) newAz += 360;

      let newEl = Math.max(-85, Math.min(85, startEl - dy * 1.0));

      const snap = 4.0;
      const snapAz = Math.round(newAz / 15) * 15;
      if (Math.abs(newAz - snapAz) < snap) newAz = snapAz % 360;

      const snapEl = Math.round(newEl / 15) * 15;
      if (Math.abs(newEl - snapEl) < snap) newEl = snapEl;

      this.azimuth = Math.round(newAz);
      this.elevation = Math.round(newEl);
      this.render();

      if (this.onDirectionChange) {
        this.onDirectionChange(this.azimuth, this.elevation, this.getDirectionVector());
      }
    });

    const stop = () => {
      if (!isDragging) return;
      isDragging = false;
      this.canvas.style.cursor = 'grab';
      this.hud.style.display = 'none';
    };

    this.canvas.addEventListener('pointerup', stop);
    this.canvas.addEventListener('pointercancel', stop);
  }

  getDirectionVector() {
    const azRad = (this.azimuth * Math.PI) / 180.0;
    const elRad = (this.elevation * Math.PI) / 180.0;
    const x = Math.cos(elRad) * Math.sin(azRad);
    const y = Math.sin(elRad);
    const z = Math.cos(elRad) * Math.cos(azRad);
    return new THREE.Vector3(x, y, z).normalize();
  }

  render() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const r = (w / 2) * 0.88;
    const cx = w / 2;
    const cy = h / 2;

    this.ctx.clearRect(0, 0, w, h);

    const azRad = (this.azimuth * Math.PI) / 180.0;
    const elRad = (this.elevation * Math.PI) / 180.0;
    const lightX = Math.cos(elRad) * Math.sin(azRad);
    const lightY = Math.sin(elRad);

    const hx = cx + lightX * r * 0.65;
    const hy = cy - lightY * r * 0.65;

    const grad = this.ctx.createRadialGradient(hx, hy, r * 0.05, cx, cy, r);
    grad.addColorStop(0, '#f4f2ee');
    grad.addColorStop(0.35, '#c9c6bf');
    grad.addColorStop(0.75, '#6e6c67');
    grad.addColorStop(1, '#2c2b29');

    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.arc(cx, cy, r, 0, Math.PI * 2);
    this.ctx.fillStyle = grad;
    this.ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    this.ctx.shadowBlur = 12;
    this.ctx.shadowOffsetY = 4;
    this.ctx.fill();

    this.ctx.strokeStyle = 'rgba(242, 239, 232, 0.35)';
    this.ctx.lineWidth = 1.5;
    this.ctx.stroke();
    this.ctx.restore();

    // White ring with a center dot on the lit spot (dark edge so it reads on the bright highlight)
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.arc(hx, hy, 10, 0, Math.PI * 2);
    this.ctx.fillStyle = 'rgba(20, 20, 18, 0.18)';
    this.ctx.fill();
    this.ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    this.ctx.lineWidth = 5;
    this.ctx.stroke();
    this.ctx.strokeStyle = INK;
    this.ctx.lineWidth = 3;
    this.ctx.stroke();
    this.ctx.beginPath();
    this.ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
    this.ctx.fillStyle = INK;
    this.ctx.fill();
    this.ctx.restore();

    this.readout.textContent = `${this.azimuth}° ${this.elevation}°`;
  }

  destroy() {
    if (this.wrapper && this.wrapper.parentNode) {
      this.wrapper.parentNode.removeChild(this.wrapper);
    }
  }
}
