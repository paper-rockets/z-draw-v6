// ============================================================================
// WebGPUClayEngine.ts — High-Performance Tile-Culled Clay Engine (WebGPU)
// ============================================================================

import { CLAY_WGSL_SHADER } from './clay.wgsl';

export class WebGPUClayEngine {
  public canvas: HTMLCanvasElement;
  public wgslSource: string;
  public maxCapsules: number;
  public tileSize: number;
  public tileStride: number;

  // 12 floats (48 bytes) per capsule
  public capsuleData: Float32Array;
  public capsuleCount: number;

  // Global scene bounding sphere [cx, cy, cz, radius]
  public boundingSphere: Float32Array;

  // Engine parameters
  public smoothK: number;
  public groundY: number;
  public debugTiles: boolean;

  // Orbit camera state
  public camYaw: number;
  public camPitch: number;
  public camDist: number;
  public camTarget: [number, number, number];
  public camPos: [number, number, number];

  // Uniform staging buffers (256 bytes = 64 floats / u32s)
  public uniformBufferCPU: ArrayBuffer;
  public uniformFloats: Float32Array;
  public uniformInts: Uint32Array;

  public device!: GPUDevice;
  public context!: GPUCanvasContext;
  public format!: GPUTextureFormat;
  public uniformBuffer!: GPUBuffer;
  public capsuleBuffer!: GPUBuffer;
  public tileListBuffer!: GPUBuffer;
  public bindGroupLayout!: GPUBindGroupLayout;
  public bindGroup!: GPUBindGroup;
  public cullPipeline!: GPUComputePipeline;
  public renderPipeline!: GPURenderPipeline;

  public width: number = 0;
  public height: number = 0;
  public tilesX: number = 0;
  public tilesY: number = 0;

  constructor(canvas: HTMLCanvasElement, wgslSource: string = CLAY_WGSL_SHADER, maxCapsules: number = 512) {
    this.canvas = canvas;
    this.wgslSource = wgslSource;
    this.maxCapsules = maxCapsules;
    this.tileSize = 16;
    this.tileStride = 128; // u32 elements per tile (slot 0 = count, 1..127 = indices)

    // 12 floats (48 bytes) per capsule
    this.capsuleData = new Float32Array(this.maxCapsules * 12);
    this.capsuleCount = 0;

    // Global scene bounding sphere [cx, cy, cz, radius]
    this.boundingSphere = new Float32Array([0.0, 0.0, 0.0, 0.001]);

    // Engine parameters
    this.smoothK = 0.18;
    this.groundY = -1.25;
    this.debugTiles = false;

    // Orbit camera state
    this.camYaw = 0.45;
    this.camPitch = 0.3;
    this.camDist = 3.8;
    this.camTarget = [0.0, 0.0, 0.0];
    this.camPos = [0.0, 0.0, 3.8];

    // Uniform staging buffers (256 bytes = 64 floats / u32s)
    this.uniformBufferCPU = new ArrayBuffer(256);
    this.uniformFloats = new Float32Array(this.uniformBufferCPU);
    this.uniformInts = new Uint32Array(this.uniformBufferCPU);
  }

  async init(): Promise<this> {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error("WebGPU is not supported on this browser/device.");
    }
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) {
      throw new Error("Failed to acquire a WebGPU adapter.");
    }
    this.device = await adapter.requestDevice();
    const ctx = this.canvas.getContext("webgpu");
    if (!ctx) {
      throw new Error("Failed to acquire WebGPU canvas context.");
    }
    this.context = ctx;
    this.format = navigator.gpu.getPreferredCanvasFormat();

    this.context.configure({
      device: this.device,
      format: this.format,
      alphaMode: "opaque",
    });

    const shaderModule = this.device.createShaderModule({
      label: "ClayEngineWGSL",
      code: this.wgslSource,
    });

    this.uniformBuffer = this.device.createBuffer({
      label: "UniformBuffer",
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.capsuleBuffer = this.device.createBuffer({
      label: "CapsuleStorageBuffer",
      size: this.maxCapsules * 48,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    this.bindGroupLayout = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT,
          buffer: { type: "read-only-storage" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT,
          buffer: { type: "storage" },
        },
      ],
    });

    const pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [this.bindGroupLayout],
    });

    // Pass 1: Compute Tile Culling Pipeline
    this.cullPipeline = this.device.createComputePipeline({
      label: "TileCullingPipeline",
      layout: pipelineLayout,
      compute: {
        module: shaderModule,
        entryPoint: "cs_cull_tiles",
      },
    });

    // Pass 2: Fullscreen Raymarching Render Pipeline
    this.renderPipeline = this.device.createRenderPipeline({
      label: "ClayShadingPipeline",
      layout: pipelineLayout,
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [{ format: this.format }],
      },
      primitive: {
        topology: "triangle-list",
      },
    });

    this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    return this;
  }

  resize(clientWidth: number, clientHeight: number): void {
    // Clamped DPR at 1.0 for rock-solid 60 FPS on high-DPI tablets and 1440p+ monitors
    const dpr = Math.min(window.devicePixelRatio || 1, 1.0);
    this.width = Math.max(1, Math.floor(clientWidth * dpr));
    this.height = Math.max(1, Math.floor(clientHeight * dpr));
    this.canvas.width = this.width;
    this.canvas.height = this.height;

    this.tilesX = Math.ceil(this.width / this.tileSize);
    this.tilesY = Math.ceil(this.height / this.tileSize);
    const totalTiles = this.tilesX * this.tilesY;

    if (this.tileListBuffer) {
      this.tileListBuffer.destroy();
    }

    this.tileListBuffer = this.device.createBuffer({
      label: "TileListsBuffer",
      size: Math.max(256, totalTiles * this.tileStride * 4),
      usage: GPUBufferUsage.STORAGE,
    });

    this.bindGroup = this.device.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: { buffer: this.capsuleBuffer } },
        { binding: 2, resource: { buffer: this.tileListBuffer } },
      ],
    });
  }

  /**
   * Precomputes ba = b - a and invDotBaBa = 1.0 / max(dot(ba, ba), 1e-6)
   * to eliminate runtime vector subtractions and divisions in WGSL.
   */
  addCapsule(
    a: [number, number, number] | number[],
    b: [number, number, number] | number[],
    radius: number,
    color: [number, number, number] | number[],
    op: number = 0.0
  ): number {
    if (this.capsuleCount >= this.maxCapsules) return -1;
    const idx = this.capsuleCount++;
    this.writeCapsuleAt(idx, a, b, radius, color, op);
    this.recomputeBoundingSphere();
    this.uploadCapsules(idx, 1);
    return idx;
  }

  updateCapsule(
    idx: number,
    a: [number, number, number] | number[],
    b: [number, number, number] | number[],
    radius: number,
    color: [number, number, number] | number[],
    op: number = 0.0
  ): void {
    if (idx < 0 || idx >= this.capsuleCount) return;
    this.writeCapsuleAt(idx, a, b, radius, color, op);
    this.recomputeBoundingSphere();
    this.uploadCapsules(idx, 1);
  }

  writeCapsuleAt(
    idx: number,
    a: [number, number, number] | number[],
    b: [number, number, number] | number[],
    radius: number,
    color: [number, number, number] | number[],
    op: number
  ): void {
    const base = idx * 12;
    const bax = b[0] - a[0];
    const bay = b[1] - a[1];
    const baz = b[2] - a[2];
    const dotBaBa = bax * bax + bay * bay + baz * baz;
    const invDotBaBa = 1.0 / Math.max(dotBaBa, 1e-6);

    // p0_radius: vec4<f32>
    this.capsuleData[base + 0] = a[0];
    this.capsuleData[base + 1] = a[1];
    this.capsuleData[base + 2] = a[2];
    this.capsuleData[base + 3] = radius;

    // p1_ba_inv: vec4<f32>
    this.capsuleData[base + 4] = bax;
    this.capsuleData[base + 5] = bay;
    this.capsuleData[base + 6] = baz;
    this.capsuleData[base + 7] = invDotBaBa;

    // color_op: vec4<f32>
    this.capsuleData[base + 8] = color[0];
    this.capsuleData[base + 9] = color[1];
    this.capsuleData[base + 10] = color[2];
    this.capsuleData[base + 11] = op;
  }

  uploadCapsules(startIdx: number = 0, count: number = this.capsuleCount): void {
    if (count <= 0) return;
    const byteOffset = startIdx * 48;
    const floatOffset = startIdx * 12;
    const floatLength = count * 12;
    this.device.queue.writeBuffer(
      this.capsuleBuffer,
      byteOffset,
      this.capsuleData,
      floatOffset,
      floatLength
    );
  }

  clearCapsules(): void {
    this.capsuleCount = 0;
    this.boundingSphere.set([0, 0, 0, 0.001]);
  }

  /**
   * Computes a tight global bounding sphere enclosing all active clay capsules
   * plus the smooth-blending pad k.
   */
  recomputeBoundingSphere(): void {
    if (this.capsuleCount === 0) {
      this.boundingSphere.set([0, 0, 0, 0.001]);
      return;
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const pad = this.smoothK + 0.15;

    for (let i = 0; i < this.capsuleCount; i++) {
      const base = i * 12;
      // Ignore pure subtractive carves when expanding outer bounds
      if (this.capsuleData[base + 11] > 0.5 && this.capsuleCount > 1) continue;

      const ax = this.capsuleData[base + 0];
      const ay = this.capsuleData[base + 1];
      const az = this.capsuleData[base + 2];
      const r = this.capsuleData[base + 3] + pad;
      const bx = ax + this.capsuleData[base + 4];
      const by = ay + this.capsuleData[base + 5];
      const bz = az + this.capsuleData[base + 6];

      minX = Math.min(minX, ax - r, bx - r);
      minY = Math.min(minY, ay - r, by - r);
      minZ = Math.min(minZ, az - r, bz - r);
      maxX = Math.max(maxX, ax + r, bx + r);
      maxY = Math.max(maxY, ay + r, by + r);
      maxZ = Math.max(maxZ, az + r, bz + r);
    }

    const cx = 0.5 * (minX + maxX);
    const cy = 0.5 * (minY + maxY);
    const cz = 0.5 * (minZ + maxZ);

    let maxRadius = 0.01;
    for (let i = 0; i < this.capsuleCount; i++) {
      const base = i * 12;
      if (this.capsuleData[base + 11] > 0.5 && this.capsuleCount > 1) continue;

      const ax = this.capsuleData[base + 0];
      const ay = this.capsuleData[base + 1];
      const az = this.capsuleData[base + 2];
      const r = this.capsuleData[base + 3] + pad;
      const bx = ax + this.capsuleData[base + 4];
      const by = ay + this.capsuleData[base + 5];
      const bz = az + this.capsuleData[base + 6];

      const dA = Math.hypot(ax - cx, ay - cy, az - cz) + r;
      const dB = Math.hypot(bx - cx, by - cy, bz - cz) + r;
      maxRadius = Math.max(maxRadius, dA, dB);
    }

    this.boundingSphere[0] = cx;
    this.boundingSphere[1] = cy;
    this.boundingSphere[2] = cz;
    this.boundingSphere[3] = maxRadius;
  }

  updateUniforms(timeSeconds: number): void {
    const aspect = this.width / this.height;
    const cp = Math.cos(this.camPitch);
    this.camPos[0] = this.camTarget[0] + this.camDist * Math.sin(this.camYaw) * cp;
    this.camPos[1] = this.camTarget[1] + this.camDist * Math.sin(this.camPitch);
    this.camPos[2] = this.camTarget[2] + this.camDist * Math.cos(this.camYaw) * cp;

    const view = mat4LookAt(this.camPos, this.camTarget, [0, 1, 0]);
    const proj = mat4Perspective(45 * (Math.PI / 180), aspect, 0.1, 100.0);
    const viewProj = mat4Multiply(proj, view);
    const invViewProj = mat4Invert(viewProj);

    this.uniformFloats.set(invViewProj, 0);  // 0..15
    this.uniformFloats.set(viewProj, 16);    // 16..31

    // cam_pos_time (offset 32)
    this.uniformFloats[32] = this.camPos[0];
    this.uniformFloats[33] = this.camPos[1];
    this.uniformFloats[34] = this.camPos[2];
    this.uniformFloats[35] = timeSeconds;

    // bounding_sphere (offset 36)
    this.uniformFloats.set(this.boundingSphere, 36);

    // screen_params (offset 40)
    this.uniformFloats[40] = this.width;
    this.uniformFloats[41] = this.height;
    this.uniformFloats[42] = 1.0 / this.width;
    this.uniformFloats[43] = 1.0 / this.height;

    // clay_params (offset 44)
    const k = Math.max(this.smoothK, 0.005);
    this.uniformFloats[44] = k;
    this.uniformFloats[45] = 1.0 / k;
    this.uniformFloats[46] = this.groundY;
    this.uniformFloats[47] = this.debugTiles ? 1.0 : 0.0;

    // tile_info (offset 48, u32)
    this.uniformInts[48] = this.capsuleCount;
    this.uniformInts[49] = this.tilesX;
    this.uniformInts[50] = this.tilesY;
    this.uniformInts[51] = 0;

    // light_dir_pad (offset 52)
    const lx = 0.55, ly = 0.78, lz = 0.42;
    const lLen = Math.hypot(lx, ly, lz);
    this.uniformFloats[52] = lx / lLen;
    this.uniformFloats[53] = ly / lLen;
    this.uniformFloats[54] = lz / lLen;
    this.uniformFloats[55] = 0.0;

    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformBufferCPU);
  }

  /**
   * Unprojects normalized canvas coordinates [0..1, 0..1] to a 3D ray and intersects
   * the current clay bounding sphere or sculpting plane for interactive drawing.
   */
  screenToWorldStrokePoint(normX: number, normY: number): [number, number, number] {
    const invVP = this.uniformFloats.subarray(0, 16);
    const ndcX = normX * 2.0 - 1.0;
    const ndcY = 1.0 - normY * 2.0;

    const wx = invVP[0] * ndcX + invVP[4] * ndcY + invVP[8] + invVP[12];
    const wy = invVP[1] * ndcX + invVP[5] * ndcY + invVP[9] + invVP[13];
    const wz = invVP[2] * ndcX + invVP[6] * ndcY + invVP[10] + invVP[14];
    const ww = invVP[3] * ndcX + invVP[7] * ndcY + invVP[11] + invVP[15];

    let dx = wx / ww - this.camPos[0];
    let dy = wy / ww - this.camPos[1];
    let dz = wz / ww - this.camPos[2];
    const len = Math.hypot(dx, dy, dz);
    dx /= len; dy /= len; dz /= len;

    // Intersect plane facing the camera through camTarget
    const vx = this.camTarget[0] - this.camPos[0];
    const vy = this.camTarget[1] - this.camPos[1];
    const vz = this.camTarget[2] - this.camPos[2];
    const t = (vx * dx + vy * dy + vz * dz);

    return [
      this.camPos[0] + dx * t,
      this.camPos[1] + dy * t,
      this.camPos[2] + dz * t,
    ];
  }

  render(timeSeconds: number): void {
    this.updateUniforms(timeSeconds);

    const encoder = this.device.createCommandEncoder();

    // PASS 1: 16x16 Tile Culling Compute Pass (@workgroup_size(8, 8, 1))
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(this.cullPipeline);
    computePass.setBindGroup(0, this.bindGroup);
    computePass.dispatchWorkgroups(
      Math.ceil(this.tilesX / 8),
      Math.ceil(this.tilesY / 8),
      1
    );
    computePass.end();

    // PASS 2: Tile-Culled Raymarching Shading Pass
    const textureView = this.context.getCurrentTexture().createView();
    const renderPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: textureView,
          clearValue: { r: 0.08, g: 0.09, b: 0.11, a: 1.0 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    renderPass.setPipeline(this.renderPipeline);
    renderPass.setBindGroup(0, this.bindGroup);
    renderPass.draw(3, 1, 0, 0);
    renderPass.end();

    this.device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    if (this.tileListBuffer) {
      this.tileListBuffer.destroy();
    }
    if (this.capsuleBuffer) {
      this.capsuleBuffer.destroy();
    }
    if (this.uniformBuffer) {
      this.uniformBuffer.destroy();
    }
  }
}

// ============================================================================
// Minimal Column-Major 4x4 Matrix Math Utilities (WebGPU [0, 1] Z-Clip)
// ============================================================================
function mat4Perspective(fovyRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovyRad * 0.5);
  const nf = 1.0 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, far * nf, -1,
    0, 0, near * far * nf, 0,
  ]);
}

function mat4LookAt(
  eye: [number, number, number] | number[],
  target: [number, number, number] | number[],
  up: [number, number, number] | number[]
): Float32Array {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz);
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Invert(m: Float32Array): Float32Array {
  const inv = new Float32Array(16);
  inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
  inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
  inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
  inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
  inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
  inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
  inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
  inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
  inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
  inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
  inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
  inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
  inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
  inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
  inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
  inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];

  const det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
  if (Math.abs(det) < 1e-8) return inv;
  const invDet = 1.0 / det;
  for (let i = 0; i < 16; i++) inv[i] *= invDet;
  return inv;
}
