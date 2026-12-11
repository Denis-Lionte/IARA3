import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Hotspot, SceneMode, SpeciesEntry, ViewMode } from '../types/species';
import { createInternalAnatomyGroup } from './internalAnatomy';
import { createCellularCrossSection } from './cellularModels';
import { MarkerARTracker } from './MarkerARTracker';

export interface ProjectedHotspot {
  id: string;
  x: number;
  y: number;
  inFront: boolean;
  occluded: boolean;
}

export interface ViewerCallbacks {
  onHotspotsProjected: (pins: ProjectedHotspot[]) => void;
  onLoadingChange: (loading: boolean) => void;
  onError: (msg: string | null) => void;
  onARStateChange: (active: boolean, message?: string) => void;
  onARTrackingChange?: (trackedIds: number[], gyroActive: boolean) => void;
  onModelTapped?: (speciesId: string, meshId: string | null) => void;
}

interface SpecimenAssembly {
  species: SpeciesEntry;
  root: THREE.Group;
  outerShell: THREE.Group;
  internalAnatomy: THREE.Group;
  cellGroup: THREE.Group | null;
  outerMaterials: { mat: THREE.MeshStandardMaterial; baseOpacity: number }[];
  localClipPlane: THREE.Plane;
  worldClipPlane: THREE.Plane;
}

export class BiodiversityViewer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private loader = new GLTFLoader();
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private pointerDownPos = new THREE.Vector2();

  private stageGroup = new THREE.Group();
  private stageAssembly: SpecimenAssembly | null = null;

  private arMultiGroup = new THREE.Group();
  private arAssemblies = new Map<string, SpecimenAssembly>();
  private speciesCatalog: SpeciesEntry[] = [];

  private groundDisc: THREE.Mesh;
  private currentSpecies: SpeciesEntry | null = null;
  private sceneMode: SceneMode = 'organism';
  private viewMode: ViewMode = 'full';
  private cutawayAmount = 0.55;
  private selectedMeshId: string | null = null;
  private activeHotspots: Hotspot[] = [];
  private callbacks: ViewerCallbacks;

  private xrSession: XRSession | null = null;
  private reticle: THREE.Mesh;
  private hitTestSource: XRHitTestSource | null = null;
  private placedInAR = false;
  private markerTracker: MarkerARTracker | null = null;
  private markerARActive = false;
  private disposed = false;

  constructor(
    container: HTMLElement,
    videoEl: HTMLVideoElement,
    debugCanvas: HTMLCanvasElement | null,
    callbacks: ViewerCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.markerTracker = new MarkerARTracker(videoEl, debugCanvas, {
      onTrackingChange: (trackedIds, gyroActive) => {
        this.callbacks.onARTrackingChange?.(trackedIds, gyroActive);
      }
    });

    this.scene = new THREE.Scene();
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.05, 50);
    this.camera.position.set(1.55, 1.35, 2.25);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.xr.enabled = true;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 0.62, 0);
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 6.5;
    this.controls.maxPolarAngle = Math.PI * 0.52;

    this.setupLighting();

    const discGeo = new THREE.CircleGeometry(1.15, 48);
    const discMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.9,
      metalness: 0.1,
      transparent: true,
      opacity: 0.45
    });
    this.groundDisc = new THREE.Mesh(discGeo, discMat);
    this.groundDisc.rotation.x = -Math.PI / 2;
    this.groundDisc.receiveShadow = true;
    this.scene.add(this.groundDisc);

    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.16, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    this.scene.add(this.reticle);

    this.scene.add(this.stageGroup);
    this.arMultiGroup.visible = false;
    this.scene.add(this.arMultiGroup);

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.renderer.setAnimationLoop((_time, frame) => this.renderLoop(frame));
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.85);
    key.position.set(2.5, 4.2, 3.0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 12;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x93c5fd, 0.85);
    rim.position.set(-2.5, 2.0, -2.5);
    this.scene.add(rim);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos.set(e.clientX, e.clientY);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 8) return; // Ignore orbit drags

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    const targets: THREE.Object3D[] = [];
    if (this.markerARActive) {
      for (const asm of this.arAssemblies.values()) {
        if (asm.root.visible) targets.push(asm.root);
      }
    } else if (this.stageAssembly) {
      targets.push(this.stageAssembly.root);
    }

    if (targets.length === 0) return;
    const hits = this.raycaster.intersectObjects(targets, true);
    const visibleHit = hits.find((h) => {
      let cur: THREE.Object3D | null = h.object;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    });

    if (!visibleHit) return;

    let speciesId = this.currentSpecies?.id ?? '';
    let meshId: string | null = null;
    let cur: THREE.Object3D | null = visibleHit.object;
    while (cur) {
      if (!meshId && typeof cur.userData.meshId === 'string') {
        meshId = cur.userData.meshId;
      }
      if (typeof cur.userData.speciesId === 'string') {
        speciesId = cur.userData.speciesId;
        break;
      }
      cur = cur.parent;
    }

    if (speciesId) {
      this.callbacks.onModelTapped?.(speciesId, meshId);
    }
  };

  private async buildAssembly(species: SpeciesEntry): Promise<SpecimenAssembly> {
    const modelUrl = species.organismModel.url.startsWith('/')
      ? `${import.meta.env.BASE_URL}${species.organismModel.url.slice(1)}`
      : species.organismModel.url;
    const gltf = await this.loader.loadAsync(modelUrl);

    const root = new THREE.Group();
    root.userData.speciesId = species.id;

    const outerShell = gltf.scene;
    this.normalizeModel(outerShell, species);

    const localClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 5);
    const worldClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 5);
    const outerMaterials: { mat: THREE.MeshStandardMaterial; baseOpacity: number }[] = [];

    outerShell.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedMats = mats.map((m) => {
          const std = m instanceof THREE.MeshStandardMaterial
            ? m.clone()
            : new THREE.MeshStandardMaterial({ color: 0xcccccc });
          std.clippingPlanes = [worldClipPlane];
          std.clipShadows = true;
          std.side = THREE.DoubleSide;
          outerMaterials.push({ mat: std, baseOpacity: std.opacity ?? 1 });
          return std;
        });
        obj.material = Array.isArray(obj.material) ? clonedMats : clonedMats[0];
      }
    });

    const internalAnatomy = createInternalAnatomyGroup(species.id);
    root.add(outerShell);
    root.add(internalAnatomy);

    return {
      species,
      root,
      outerShell,
      internalAnatomy,
      cellGroup: null,
      outerMaterials,
      localClipPlane,
      worldClipPlane
    };
  }

  public async loadSpecies(species: SpeciesEntry): Promise<void> {
    this.currentSpecies = species;
    this.sceneMode = 'organism';
    this.selectedMeshId = null;
    this.callbacks.onLoadingChange(true);
    this.callbacks.onError(null);

    this.clearStage();

    try {
      const asm = await this.buildAssembly(species);
      if (this.disposed || this.currentSpecies?.id !== species.id) return;

      this.stageAssembly = asm;
      this.stageGroup.add(asm.root);

      this.applyAllAssembliesState();
      this.updateActiveHotspots();
      if (!this.markerARActive) {
        this.resetView();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load 3D model';
      this.callbacks.onError(msg);
    } finally {
      this.callbacks.onLoadingChange(false);
    }
  }

  private normalizeModel(root: THREE.Group, species: SpeciesEntry): void {
    const [rx, ry, rz] = species.organismModel.rotation;
    root.rotation.set(rx, ry, rz);
    root.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetHeight = species.id === 'common-frog' ? 1.15 : 1.45;
    const scale = (targetHeight / maxDim) * species.organismModel.scale;
    root.scale.setScalar(scale);
    root.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(root);
    const center = scaledBox.getCenter(new THREE.Vector3());
    const [ox, oy, oz] = species.organismModel.offset;
    root.position.set(-center.x + ox, -scaledBox.min.y + oy, -center.z + oz);
    root.updateMatrixWorld(true);
  }

  public setSceneMode(mode: SceneMode): void {
    if (!this.currentSpecies || this.sceneMode === mode) return;
    this.sceneMode = mode;
    this.selectedMeshId = null;
    this.applyAllAssembliesState();
    this.updateActiveHotspots();
    if (!this.markerARActive) {
      this.resetView();
    }
  }

  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    if (this.sceneMode === 'organism') {
      this.applyAllAssembliesState();
      this.updateActiveHotspots();
    }
  }

  public setCutawayAmount(amount: number): void {
    this.cutawayAmount = THREE.MathUtils.clamp(amount, 0, 1);
    if (this.sceneMode === 'organism') {
      this.applyAllAssembliesState();
    }
  }

  public setSelectedMeshId(meshId: string | null): void {
    this.selectedMeshId = meshId;
    this.applyAllAssembliesState();
  }

  public resetView(): void {
    if (this.markerARActive) return;
    const portraitBoost = this.camera.aspect < 0.8 ? 1.48 : 1.0;
    if (this.sceneMode === 'cell') {
      this.camera.position.set(1.25 * portraitBoost, 1.35 * portraitBoost, 1.75 * portraitBoost);
      this.controls.target.set(0, 0.36, 0);
    } else if (this.currentSpecies?.id === 'common-frog') {
      this.camera.position.set(1.05 * portraitBoost, 1.2 * portraitBoost, 1.35 * portraitBoost);
      this.controls.target.set(0, 0.2, 0);
    } else {
      this.camera.position.set(1.45 * portraitBoost, 1.25 * portraitBoost, 2.05 * portraitBoost);
      this.controls.target.set(0, 0.65, 0);
    }
    this.controls.update();
  }

  public setSpeciesCatalog(list: SpeciesEntry[]): void {
    this.speciesCatalog = list;
  }

  private async preloadARSpecimens(): Promise<void> {
    const list = this.speciesCatalog.length > 0
      ? this.speciesCatalog
      : this.currentSpecies
        ? [this.currentSpecies]
        : [];

    await Promise.all(
      list.map(async (sp) => {
        if (this.arAssemblies.has(sp.id)) return;
        const asm = await this.buildAssembly(sp);
        if (this.disposed) return;
        asm.root.visible = false;
        this.arAssemblies.set(sp.id, asm);
        this.arMultiGroup.add(asm.root);
      })
    );
    this.applyAllAssembliesState();
  }

  public setARPoseLocked(locked: boolean): void {
    this.markerTracker?.setPoseLocked(locked);
  }

  public setARDebugEnabled(enabled: boolean): void {
    this.markerTracker?.setDebugEnabled(enabled);
  }

  public clearARAnchors(): void {
    this.markerTracker?.clearAnchors();
  }

  public async toggleAR(): Promise<void> {
    if (this.markerARActive) {
      this.stopMarkerAR();
      return;
    }

    if (this.xrSession) {
      await this.xrSession.end();
      return;
    }

    if (!this.markerTracker) return;

    try {
      await this.markerTracker.requestGyroscopePermission();
      await Promise.all([this.markerTracker.start(), this.preloadARSpecimens()]);
      this.markerARActive = true;
      this.controls.enabled = false;
      this.groundDisc.visible = false;
      this.stageGroup.visible = false;
      this.arMultiGroup.visible = true;

      this.camera.position.set(0, 0, 0);
      this.camera.quaternion.identity();
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();

      this.callbacks.onARStateChange(
        true,
        'Point at Marker Cards. Tap models, toggle Cutaway, or open Cell View right in AR!'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access camera for Marker AR.';
      this.callbacks.onARStateChange(false, msg);
    }
  }

  private stopMarkerAR(): void {
    this.markerTracker?.stop();
    this.markerARActive = false;
    this.controls.enabled = true;
    this.groundDisc.visible = true;
    this.stageGroup.visible = true;
    this.arMultiGroup.visible = false;
    for (const asm of this.arAssemblies.values()) {
      asm.root.visible = false;
    }
    this.stageGroup.position.set(0, 0, 0);
    this.stageGroup.quaternion.identity();
    this.stageGroup.scale.setScalar(1);
    this.camera.fov = 44;
    this.camera.updateProjectionMatrix();
    this.resetView();
    this.callbacks.onARTrackingChange?.([], false);
    this.callbacks.onARStateChange(false);
  }

  private applyAllAssembliesState(): void {
    if (this.stageAssembly) {
      this.applyAssemblyState(this.stageAssembly);
    }
    for (const asm of this.arAssemblies.values()) {
      this.applyAssemblyState(asm);
    }
  }

  private applyAssemblyState(asm: SpecimenAssembly): void {
    const isCell = this.sceneMode === 'cell';
    const isCutaway = this.viewMode === 'cutaway';

    if (isCell) {
      asm.outerShell.visible = false;
      asm.internalAnatomy.visible = false;
      if (!asm.cellGroup) {
        asm.cellGroup = createCellularCrossSection(asm.species.kingdom);
        asm.root.add(asm.cellGroup);
      }
      asm.cellGroup.visible = true;
    } else {
      if (asm.cellGroup) asm.cellGroup.visible = false;
      asm.outerShell.visible = true;
      asm.internalAnatomy.visible = isCutaway;

      const axis = asm.species.organismModel.clipAxis ?? 'z';
      if (axis === 'y') {
        asm.localClipPlane.normal.set(0, -1, 0);
        asm.localClipPlane.constant = isCutaway ? THREE.MathUtils.lerp(0.36, 0.16, this.cutawayAmount) : 5.0;
      } else if (axis === 'x') {
        asm.localClipPlane.normal.set(-1, 0, 0);
        asm.localClipPlane.constant = isCutaway ? THREE.MathUtils.lerp(0.55, -0.05, this.cutawayAmount) : 5.0;
      } else {
        asm.localClipPlane.normal.set(0, 0, -1);
        asm.localClipPlane.constant = isCutaway ? THREE.MathUtils.lerp(0.65, -0.12, this.cutawayAmount) : 5.0;
      }

      const shellOpacity = isCutaway ? THREE.MathUtils.lerp(0.92, 0.45, this.cutawayAmount) : 1.0;
      for (const entry of asm.outerMaterials) {
        entry.mat.transparent = shellOpacity < 0.99 || entry.baseOpacity < 0.99;
        entry.mat.opacity = entry.baseOpacity * shellOpacity;
        entry.mat.depthWrite = shellOpacity > 0.7;
      }
    }

    // Apply mesh highlight
    const targets = [asm.internalAnatomy, asm.cellGroup];
    for (const grp of targets) {
      if (!grp) continue;
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          const isMatch = this.selectedMeshId !== null && obj.userData.meshId === this.selectedMeshId;
          obj.material.emissive.setHex(isMatch ? 0x38bdf8 : (obj.userData.baseEmissive ?? 0x000000));
          obj.material.emissiveIntensity = isMatch ? 0.55 : 0;
        }
      });
    }
  }

  private updateActiveHotspots(): void {
    if (!this.currentSpecies) {
      this.activeHotspots = [];
      return;
    }
    if (this.sceneMode === 'cell') {
      this.activeHotspots = this.currentSpecies.cellModel.hotspots;
    } else {
      this.activeHotspots = this.currentSpecies.hotspots.filter((h) =>
        h.visibleIn.includes(this.viewMode)
      );
    }
  }

  private disposeGroup(group: THREE.Group): void {
    for (const child of [...group.children]) {
      group.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
  }

  private clearStage(): void {
    this.disposeGroup(this.stageGroup);
    this.stageAssembly = null;
  }

  private renderLoop(frame?: XRFrame): void {
    if (this.disposed) return;

    if (this.markerARActive && this.markerTracker) {
      const poses = this.markerTracker.updateMulti();
      for (const asm of this.arAssemblies.values()) {
        asm.root.visible = false;
      }
      const assignedSpecies = new Set<string>();
      for (const pose of poses) {
        const sp = this.speciesCatalog[pose.markerId];
        if (!sp || assignedSpecies.has(sp.id)) continue;
        assignedSpecies.add(sp.id);
        const asm = this.arAssemblies.get(sp.id);
        if (asm) {
          asm.root.visible = true;
          asm.root.position.copy(pose.position);
          asm.root.quaternion.copy(pose.quaternion);
          asm.root.scale.setScalar(pose.scale);
          asm.root.updateMatrixWorld(true);
          asm.worldClipPlane.copy(asm.localClipPlane).applyMatrix4(asm.root.matrixWorld);
        }
      }
    } else if (this.xrSession && frame && this.hitTestSource && !this.placedInAR) {
      const refSpace = this.renderer.xr.getReferenceSpace();
      if (refSpace) {
        const hitResults = frame.getHitTestResults(this.hitTestSource);
        if (hitResults.length > 0) {
          const pose = hitResults[0].getPose(refSpace);
          if (pose) {
            this.reticle.visible = true;
            this.reticle.matrix.fromArray(pose.transform.matrix);
          }
        } else {
          this.reticle.visible = false;
        }
      }
    } else {
      this.controls.update();
      if (this.stageAssembly) {
        this.stageAssembly.root.updateMatrixWorld(true);
        this.stageAssembly.worldClipPlane
          .copy(this.stageAssembly.localClipPlane)
          .applyMatrix4(this.stageAssembly.root.matrixWorld);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.projectHotspots();
  }

  private projectHotspots(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;

    let refMatrix: THREE.Matrix4 | null = null;
    let centerWorld = this.controls.target.clone();

    if (this.markerARActive && this.currentSpecies) {
      const activeAsm = this.arAssemblies.get(this.currentSpecies.id);
      if (!activeAsm || !activeAsm.root.visible) {
        this.callbacks.onHotspotsProjected([]);
        return;
      }
      refMatrix = activeAsm.root.matrixWorld;
      centerWorld = activeAsm.root.position.clone();
    } else if (this.stageAssembly) {
      refMatrix = this.stageAssembly.root.matrixWorld;
    }

    if (!refMatrix) return;

    const camPos = this.camera.position;
    const camToTargetDist = camPos.distanceTo(centerWorld);

    const projected: ProjectedHotspot[] = this.activeHotspots.map((h) => {
      const worldPos = new THREE.Vector3(...h.position).applyMatrix4(refMatrix!);
      const ndc = worldPos.clone().project(this.camera);
      const distToPin = camPos.distanceTo(worldPos);

      return {
        id: h.id,
        x: (ndc.x * 0.5 + 0.5) * width,
        y: (-ndc.y * 0.5 + 0.5) * height,
        inFront: ndc.z < 1,
        occluded: distToPin > camToTargetDist + 0.35
      };
    });

    this.callbacks.onHotspotsProjected(projected);
  }

  public dispose(): void {
    this.disposed = true;
    this.markerTracker?.stop();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.resizeObserver.disconnect();
    this.renderer.setAnimationLoop(null);
    this.controls.dispose();
    this.clearStage();
    this.disposeGroup(this.arMultiGroup);
    this.arAssemblies.clear();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
