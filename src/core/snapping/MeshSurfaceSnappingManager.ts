import * as THREE from 'three';
import {
  computeBoundsTree,
  disposeBoundsTree,
  acceleratedRaycast,
  MeshBVH,
  SAH,
  SplitStrategy,
} from 'three-mesh-bvh';

// ============================================================================
// 1. THREE.JS PROTOTYPE EXTENSION
// ============================================================================

if (!('computeBoundsTree' in THREE.BufferGeometry.prototype)) {
  (THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;
  (THREE.BufferGeometry.prototype as any).disposeBoundsTree = disposeBoundsTree;
  (THREE.Mesh.prototype as any).raycast = acceleratedRaycast;
}

// ============================================================================
// 2. PUBLIC INTERFACES & CONFIGURATION TYPES
// ============================================================================

export type SnapMagnetMode = 'none' | 'vertex' | 'edge' | 'vertex_and_edge';

export interface SurfaceProjectionResult {
  /** True if the ray intersected the target mesh surface */
  hit: boolean;
  /** World-space position offset along the surface normal by epsilon */
  point: THREE.Vector3;
  /** Raw world-space intersection point prior to normal offset */
  rawPoint: THREE.Vector3;
  /** World-space interpolated and crease-smoothed surface normal */
  normal: THREE.Vector3;
  /** Interpolated texture coordinate at the hit/snapped location */
  uv: THREE.Vector2;
  /** Ray distance from camera origin to the hit point */
  distance: number;
  /** Index of the intersected triangle face in the geometry (-1 if no hit) */
  faceIndex: number;
  /** Indicates which topological feature captured the point */
  snappedTo: 'none' | 'surface' | 'vertex' | 'edge';
}

export interface SnappingManagerConfig {
  /** Master toggle for "Draw on Mesh" surface projection (default: true) */
  enabled: boolean;
  /** Base normal offset (meters/units) to prevent Z-fighting (default: 0.002) */
  surfaceOffset: number;
  /** Optional depth-proportional offset factor for large scenes (default: 0.0) */
  distanceOffsetFactor: number;
  /** Use barycentric interpolation of vertex normals instead of flat face normals (default: true) */
  interpolateNormals: boolean;
  /** Smoothly blend normals across sharp mesh creases during an active stroke (default: true) */
  smoothCreaseNormals: boolean;
  /** Crease smoothing factor in [0, 1]. Higher = tighter adherence, Lower = softer wrap (default: 0.35) */
  creaseSmoothingAlpha: number;
  /** Cosine angle threshold below which crease damping activates (default: cos(25 deg) ≈ 0.906) */
  creaseAngleCosineThreshold: number;
  /** Topological magnet snapping mode (default: 'none') */
  magnetMode: SnapMagnetMode;
  /** World-space capture radius for vertex/edge magnet snapping (default: 0.05) */
  magnetRadius: number;
  /** Only return the closest initial hit in the BVH traversal (default: true) */
  firstHitOnly: boolean;
  /** BVH tree construction strategy (default: SAH for optimal ray query speed) */
  bvhStrategy: SplitStrategy;
  /** Maximum triangles per BVH leaf node (default: 5) */
  bvhMaxLeafTris: number;
  /** Maximum BVH tree depth (default: 40) */
  bvhMaxDepth: number;
}

const DEFAULT_CONFIG: SnappingManagerConfig = {
  enabled: true,
  surfaceOffset: 0.002,
  distanceOffsetFactor: 0.0,
  interpolateNormals: true,
  smoothCreaseNormals: true,
  creaseSmoothingAlpha: 0.35,
  creaseAngleCosineThreshold: Math.cos(THREE.MathUtils.degToRad(25)),
  magnetMode: 'none',
  magnetRadius: 0.05,
  firstHitOnly: true,
  bvhStrategy: SAH,
  bvhMaxLeafTris: 5,
  bvhMaxDepth: 40,
};

// ============================================================================
// 3. ZERO-ALLOCATION SCRATCH REGISTERS (PREVENT GC STUTTER AT 120Hz-240Hz)
// ============================================================================

const _ndc = new THREE.Vector2();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _nA = new THREE.Vector3();
const _nB = new THREE.Vector3();
const _nC = new THREE.Vector3();
const _uvA = new THREE.Vector2();
const _uvB = new THREE.Vector2();
const _uvC = new THREE.Vector2();

const _barycoord = new THREE.Vector3();
const _localPoint = new THREE.Vector3();
const _worldPoint = new THREE.Vector3();
const _worldNormal = new THREE.Vector3();
const _interpolatedUV = new THREE.Vector2();

const _invWorldMatrix = new THREE.Matrix4();
const _normalMatrix = new THREE.Matrix3();
const _lineSegment = new THREE.Line3();
const _closestEdgePt = new THREE.Vector3();
const _bestEdgePt = new THREE.Vector3();

const _qFrom = new THREE.Quaternion();
const _qTo = new THREE.Quaternion();
const _upRef = new THREE.Vector3(0, 1, 0);

// ============================================================================
// 4. MESH SURFACE SNAPPING MANAGER IMPLEMENTATION
// ============================================================================

export class MeshSurfaceSnappingManager {
  private scene: THREE.Scene;
  private camera: THREE.Camera;
  private raycaster: THREE.Raycaster;
  private config: SnappingManagerConfig;

  /** Active meshes registered for surface snapping */
  private targetMeshes: THREE.Mesh[] = [];
  /** Set of geometries whose BVH was constructed by this manager */
  private managedGeometries = new Set<THREE.BufferGeometry>();
  /** Pre-allocated intersection array to avoid per-frame array allocations */
  private intersections: THREE.Intersection[] = [];

  /** Optional viewport dimensions for automatic pixel-to-NDC conversion */
  private viewportWidth: number | null = null;
  private viewportHeight: number | null = null;

  /** Temporal state for continuous crease normal smoothing across a stroke */
  private isStrokeActive = false;
  private hasPreviousNormal = false;
  private previousSmoothedNormal = new THREE.Vector3();
  private previousHitPoint = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    config: Partial<SnappingManagerConfig> = {}
  ) {
    this.scene = scene;
    this.camera = camera;
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.raycaster = new THREE.Raycaster();
    // Instruct three-mesh-bvh to terminate traversal as soon as the closest hit is found
    this.raycaster.firstHitOnly = this.config.firstHitOnly;
  }

  // --------------------------------------------------------------------------
  // TARGET MESH & BVH LIFECYCLE
  // --------------------------------------------------------------------------

  /**
   * Registers a target mesh (or hierarchy containing meshes) for surface drawing
   * and builds its BVH acceleration tree if one does not already exist.
   */
  public setTargetMesh(target: THREE.Object3D | THREE.Mesh | THREE.Mesh[] | null): void {
    this.targetMeshes.length = 0;
    this.resetStrokeSmoothing();

    if (!target) return;

    const collectMesh = (obj: THREE.Object3D) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const geometry = mesh.geometry;

        if (geometry && geometry.isBufferGeometry) {
          // Ensure vertex normals exist for accurate barycentric shading interpolation
          if (!geometry.attributes.position) return;
          if (!geometry.attributes.normal) {
            geometry.computeVertexNormals();
          }

          // Generate BVH acceleration structure if not already present
          if (!geometry.boundsTree) {
            geometry.computeBoundsTree({
              strategy: this.config.bvhStrategy,
              maxLeafTris: this.config.bvhMaxLeafTris,
              maxDepth: this.config.bvhMaxDepth,
              setBoundingBox: true,
            });
            this.managedGeometries.add(geometry);
          }

          this.targetMeshes.push(mesh);
        }
      }
    };

    if (Array.isArray(target)) {
      for (let i = 0; i < target.length; i++) {
        target[i].traverse(collectMesh);
      }
    } else {
      target.traverse(collectMesh);
    }
  }

  /**
   * Sets viewport pixel dimensions so projectPoint() can accept either raw
   * pointer pixel coordinates [0..width, 0..height] or NDC [-1..1].
   */
  public setViewportSize(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
  }

  // --------------------------------------------------------------------------
  // CONFIGURATION & STROKE STATE CONTROLS
  // --------------------------------------------------------------------------

  /** Toggle "Draw on Mesh" mode on or off */
  public setDrawOnMeshEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    if (!enabled) this.resetStrokeSmoothing();
  }

  public isDrawOnMeshEnabled(): boolean {
    return this.config.enabled;
  }

  /** Set topological snapping mode ('none' | 'vertex' | 'edge' | 'vertex_and_edge') */
  public setMagnetMode(mode: SnapMagnetMode, radius?: number): void {
    this.config.magnetMode = mode;
    if (radius !== undefined) {
      this.config.magnetRadius = Math.max(0, radius);
    }
  }

  /** Call on pointerdown to initialize continuous crease smoothing for a new stroke */
  public beginStroke(): void {
    this.isStrokeActive = true;
    this.hasPreviousNormal = false;
  }

  /** Call on pointerup to clear temporal stroke smoothing state */
  public endStroke(): void {
    this.isStrokeActive = false;
    this.hasPreviousNormal = false;
  }

  public resetStrokeSmoothing(): void {
    this.hasPreviousNormal = false;
  }

  public updateConfig(partial: Partial<SnappingManagerConfig>): void {
    Object.assign(this.config, partial);
    this.raycaster.firstHitOnly = this.config.firstHitOnly;
  }

  // --------------------------------------------------------------------------
  // HIGH-SPEED SURFACE PROJECTION (CORE HOT PATH)
  // --------------------------------------------------------------------------

  /**
   * Projects a 2D screen coordinate onto the target 3D mesh surface.
   *
   * @param screenX Normalized Device Coordinate [-1, 1] OR pixel X if viewport size is set or provided.
   * @param screenY Normalized Device Coordinate [-1, 1] OR pixel Y if viewport size is set or provided.
   * @param clientWidth Optional viewport width in pixels for on-the-fly pixel normalization.
   * @param clientHeight Optional viewport height in pixels for on-the-fly pixel normalization.
   */
  public projectPoint(
    screenX: number,
    screenY: number,
    clientWidth?: number,
    clientHeight?: number
  ): SurfaceProjectionResult {
    // Fast exit if surface snapping is disabled or no target mesh is loaded
    if (!this.config.enabled || this.targetMeshes.length === 0) {
      return this.createMissResult();
    }

    // 1. Normalize screen coordinates into NDC [-1, 1]
    this.normalizeCoordinates(screenX, screenY, clientWidth, clientHeight, _ndc);

    // 2. Configure ray from camera through NDC coordinates
    this.raycaster.setFromCamera(_ndc, this.camera);

    // 3. Perform accelerated BVH raycast
    this.intersections.length = 0;
    this.raycaster.intersectObjects(this.targetMeshes, false, this.intersections);

    if (this.intersections.length === 0) {
      return this.createMissResult();
    }

    const hit = this.intersections[0];
    const mesh = hit.object as THREE.Mesh;
    const geometry = mesh.geometry;
    const face = hit.face;
    const faceIndex = hit.faceIndex ?? -1;

    // Copy initial world hit point
    _worldPoint.copy(hit.point);

    // Prepare normal transformation matrix (inverse transpose of upper 3x3 world matrix)
    _normalMatrix.getNormalMatrix(mesh.matrixWorld);

    // Default fallback values from Three.js intersection
    if (face) {
      _worldNormal.copy(face.normal).applyMatrix3(_normalMatrix).normalize();
    } else {
      _worldNormal.set(0, 1, 0);
    }

    if (hit.uv) {
      _interpolatedUV.copy(hit.uv);
    } else {
      _interpolatedUV.set(0, 0);
    }

    let snappedTo: 'surface' | 'vertex' | 'edge' = 'surface';

    // 4. Barycentric Normal Interpolation & Topological Magnet Snapping
    if (face && geometry.attributes.position) {
      const posAttr = geometry.attributes.position;
      const normAttr = geometry.attributes.normal;
      const uvAttr = geometry.attributes.uv as THREE.BufferAttribute | undefined;

      const iA = face.a;
      const iB = face.b;
      const iC = face.c;

      // Extract local-space triangle vertices
      _vA.fromBufferAttribute(posAttr, iA);
      _vB.fromBufferAttribute(posAttr, iB);
      _vC.fromBufferAttribute(posAttr, iC);

      // Extract local-space vertex normals
      if (normAttr) {
        _nA.fromBufferAttribute(normAttr, iA);
        _nB.fromBufferAttribute(normAttr, iB);
        _nC.fromBufferAttribute(normAttr, iC);
      } else {
        _nA.copy(face.normal);
        _nB.copy(face.normal);
        _nC.copy(face.normal);
      }

      // Extract vertex UVs if present
      if (uvAttr) {
        _uvA.fromBufferAttribute(uvAttr as THREE.BufferAttribute, iA);
        _uvB.fromBufferAttribute(uvAttr as THREE.BufferAttribute, iB);
        _uvC.fromBufferAttribute(uvAttr as THREE.BufferAttribute, iC);
      }

      // Transform world hit point into local mesh space to compute exact barycentric coordinates
      _invWorldMatrix.copy(mesh.matrixWorld).invert();
      _localPoint.copy(_worldPoint).applyMatrix4(_invWorldMatrix);

      // Handle Vertex / Edge Magnet Mode if enabled
      if (this.config.magnetMode !== 'none') {
        snappedTo = this.applyTopologicalMagnet(
          mesh,
          Boolean(uvAttr),
          _worldPoint,
          _worldNormal,
          _interpolatedUV
        );
      }

      // If not snapped to a vertex or edge, compute smooth barycentric surface attributes
      if (snappedTo === 'surface' && this.config.interpolateNormals && normAttr) {
        THREE.Triangle.getBarycoord(_localPoint, _vA, _vB, _vC, _barycoord);

        // Clamp barycentric weights for numerical stability on degenerate sliver triangles
        const u = Math.max(0, _barycoord.x);
        const v = Math.max(0, _barycoord.y);
        const w = Math.max(0, _barycoord.z);

        // Interpolate local normal: N_local = u * N_A + v * N_B + w * N_C
        _worldNormal
          .set(0, 0, 0)
          .addScaledVector(_nA, u)
          .addScaledVector(_nB, v)
          .addScaledVector(_nC, w)
          .applyMatrix3(_normalMatrix)
          .normalize();

        if (uvAttr) {
          _interpolatedUV
            .set(0, 0)
            .addScaledVector(_uvA, u)
            .addScaledVector(_uvB, v)
            .addScaledVector(_uvC, w);
        }
      }
    }

    // 5. Ensure Normal Faces the Camera (Prevents Inverted Extrusion on DoubleSide Meshes)
    if (_worldNormal.dot(this.raycaster.ray.direction) > 0) {
      _worldNormal.negate();
    }

    // 6. Crease Normal Smoothing (Prevents Ribbon Folding Across Sharp Dihedral Edges)
    if (this.config.smoothCreaseNormals) {
      this.applyCreaseSmoothing(_worldPoint, _worldNormal);
    }

    // 7. Apply Micro-Epsilon Offset Along Surface Normal to Prevent Z-Fighting
    const effectiveEpsilon =
      this.config.surfaceOffset + hit.distance * this.config.distanceOffsetFactor;

    const rawPoint = _worldPoint.clone();
    const offsetPoint = _worldPoint.clone().addScaledVector(_worldNormal, effectiveEpsilon);

    return {
      hit: true,
      point: offsetPoint,
      rawPoint,
      normal: _worldNormal.clone(),
      uv: _interpolatedUV.clone(),
      distance: hit.distance,
      faceIndex,
      snappedTo,
    };
  }

  // --------------------------------------------------------------------------
  // INTERNAL GEOMETRY HELPERS: MAGNET SNAPPING & SLERP CREASE FILTERING
  // --------------------------------------------------------------------------

  /**
   * Evaluates world-space proximity to the hit triangle's vertices and edges.
   * Modifies worldPoint, worldNormal, and uv in-place if within magnetRadius.
   */
  private applyTopologicalMagnet(
    mesh: THREE.Mesh,
    hasUV: boolean,
    worldPoint: THREE.Vector3,
    worldNormal: THREE.Vector3,
    uv: THREE.Vector2
  ): 'surface' | 'vertex' | 'edge' {
    const mode = this.config.magnetMode;
    const radiusSq = this.config.magnetRadius * this.config.magnetRadius;

    // Transform local vertices to world space for accurate metric distance checks
    const wA = _vA.clone().applyMatrix4(mesh.matrixWorld);
    const wB = _vB.clone().applyMatrix4(mesh.matrixWorld);
    const wC = _vC.clone().applyMatrix4(mesh.matrixWorld);

    // 1. Check Vertex Snapping first (Vertices have higher topological priority than edges)
    if (mode === 'vertex' || mode === 'vertex_and_edge') {
      const dA = worldPoint.distanceToSquared(wA);
      const dB = worldPoint.distanceToSquared(wB);
      const dC = worldPoint.distanceToSquared(wC);

      let minDistSq = dA;
      let bestIdx = 0;

      if (dB < minDistSq) {
        minDistSq = dB;
        bestIdx = 1;
      }
      if (dC < minDistSq) {
        minDistSq = dC;
        bestIdx = 2;
      }

      if (minDistSq <= radiusSq) {
        if (bestIdx === 0) {
          worldPoint.copy(wA);
          worldNormal.copy(_nA).applyMatrix3(_normalMatrix).normalize();
          if (hasUV) uv.copy(_uvA);
        } else if (bestIdx === 1) {
          worldPoint.copy(wB);
          worldNormal.copy(_nB).applyMatrix3(_normalMatrix).normalize();
          if (hasUV) uv.copy(_uvB);
        } else {
          worldPoint.copy(wC);
          worldNormal.copy(_nC).applyMatrix3(_normalMatrix).normalize();
          if (hasUV) uv.copy(_uvC);
        }
        return 'vertex';
      }
    }

    // 2. Check Edge Snapping (Project point onto segments AB, BC, CA)
    if (mode === 'edge' || mode === 'vertex_and_edge') {
      let bestEdgeDistSq = Infinity;
      let bestEdgeIndex = -1;
      let bestEdgeParam = 0;

      const edges: [THREE.Vector3, THREE.Vector3, number][] = [
        [wA, wB, 0],
        [wB, wC, 1],
        [wC, wA, 2],
      ];

      for (let i = 0; i < 3; i++) {
        const [p0, p1, edgeIdx] = edges[i];
        _lineSegment.set(p0, p1);
        const t = _lineSegment.closestPointToPointParameter(worldPoint, true);
        _lineSegment.at(t, _closestEdgePt);

        const distSq = worldPoint.distanceToSquared(_closestEdgePt);
        if (distSq < bestEdgeDistSq) {
          bestEdgeDistSq = distSq;
          bestEdgeIndex = edgeIdx;
          bestEdgeParam = t;
          _bestEdgePt.copy(_closestEdgePt);
        }
      }

      if (bestEdgeDistSq <= radiusSq && bestEdgeIndex !== -1) {
        worldPoint.copy(_bestEdgePt);

        // Linearly interpolate normal and UV along the snapped edge parameter t
        if (bestEdgeIndex === 0) {
          worldNormal.lerpVectors(_nA, _nB, bestEdgeParam).applyMatrix3(_normalMatrix).normalize();
          if (hasUV) uv.lerpVectors(_uvA, _uvB, bestEdgeParam);
        } else if (bestEdgeIndex === 1) {
          worldNormal.lerpVectors(_nB, _nC, bestEdgeParam).applyMatrix3(_normalMatrix).normalize();
          if (hasUV) uv.lerpVectors(_uvB, _uvC, bestEdgeParam);
        } else {
          worldNormal.lerpVectors(_nC, _nA, bestEdgeParam).applyMatrix3(_normalMatrix).normalize();
          if (hasUV) uv.lerpVectors(_uvC, _uvA, bestEdgeParam);
        }
        return 'edge';
      }
    }

    return 'surface';
  }

  /**
   * Smooths rapid surface normal transitions across sharp geometric creases using
   * Spherical Linear Interpolation (SLERP) so extruded stroke ribbons do not fold.
   */
  private applyCreaseSmoothing(currentPoint: THREE.Vector3, currentNormal: THREE.Vector3): void {
    if (!this.hasPreviousNormal) {
      this.previousSmoothedNormal.copy(currentNormal);
      this.previousHitPoint.copy(currentPoint);
      this.hasPreviousNormal = true;
      return;
    }

    const dot = THREE.MathUtils.clamp(this.previousSmoothedNormal.dot(currentNormal), -1.0, 1.0);

    // If the angular jump exceeds the crease threshold (dot < threshold), apply SLERP damping
    if (dot < this.config.creaseAngleCosineThreshold) {
      const alpha = this.config.creaseSmoothingAlpha;

      // Construct minimal arc rotation from previous smoothed normal to current normal
      _qFrom.setFromUnitVectors(_upRef, this.previousSmoothedNormal);
      _qTo.setFromUnitVectors(_upRef, currentNormal);
      _qFrom.slerp(_qTo, alpha);

      currentNormal.copy(_upRef).applyQuaternion(_qFrom).normalize();
    }

    this.previousSmoothedNormal.copy(currentNormal);
    this.previousHitPoint.copy(currentPoint);
  }

  /**
   * Converts input coordinates to Normalized Device Coordinates [-1, 1].
   * Automatically handles pixel coordinates if viewport dimensions are provided.
   */
  private normalizeCoordinates(
    x: number,
    y: number,
    clientWidth: number | undefined,
    clientHeight: number | undefined,
    outNDC: THREE.Vector2
  ): void {
    const w = clientWidth ?? this.viewportWidth;
    const h = clientHeight ?? this.viewportHeight;

    // If explicit viewport dimensions are known and inputs look like pixel coordinates (or exceed [-1, 1])
    if (w !== null && h !== null && (clientWidth !== undefined || Math.abs(x) > 1.0 || Math.abs(y) > 1.0)) {
      outNDC.x = (x / w) * 2 - 1;
      outNDC.y = -(y / h) * 2 + 1;
    } else {
      // Assume coordinates are already in Normalized Device Coordinates [-1, 1]
      outNDC.set(x, y);
    }
  }

  private createMissResult(): SurfaceProjectionResult {
    return {
      hit: false,
      point: new THREE.Vector3(),
      rawPoint: new THREE.Vector3(),
      normal: new THREE.Vector3(0, 1, 0),
      uv: new THREE.Vector2(),
      distance: Infinity,
      faceIndex: -1,
      snappedTo: 'none',
    };
  }

  // --------------------------------------------------------------------------
  // MEMORY CLEANUP
  // --------------------------------------------------------------------------

  /**
   * Disposes all BVH spatial acceleration structures created by this manager
   * and releases mesh references.
   */
  public dispose(): void {
    this.managedGeometries.forEach((geometry) => {
      if (geometry.boundsTree) {
        geometry.disposeBoundsTree();
      }
    });

    this.managedGeometries.clear();
    this.targetMeshes.length = 0;
    this.intersections.length = 0;
    this.resetStrokeSmoothing();
  }
}
