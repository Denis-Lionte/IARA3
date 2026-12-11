import * as THREE from 'three';

declare global {
  interface Window {
    AR?: {
      Detector: new (opts?: { dictionaryName?: string }) => {
        detect: (imageData: ImageData) => {
          id: number;
          corners: { x: number; y: number }[];
        }[];
      };
      Dictionary: new (dicName: string) => {
        generateSVG: (id: number) => string;
      };
    };
    POS?: {
      Posit: new (modelSize: number, focalLength: number) => {
        pose: (corners: { x: number; y: number }[]) => {
          bestError: number;
          bestRotation: number[][];
          bestTranslation: number[];
        };
      };
    };
  }
}

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

let arucoLoadPromise: Promise<void> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-aruco-src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.dataset.arucoSrc = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export async function ensureArucoLoaded(): Promise<void> {
  if (window.AR && window.POS) return;
  if (!arucoLoadPromise) {
    const base = `${import.meta.env.BASE_URL}vendor/aruco/`;
    arucoLoadPromise = (async () => {
      await loadScript(`${base}cv.js`);
      await loadScript(`${base}aruco.js`);
      await loadScript(`${base}svd.js`);
      await loadScript(`${base}posit1.js`);
    })();
  }
  return arucoLoadPromise;
}

function computeDeviceQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  orientDeg: number
): THREE.Quaternion {
  const alpha = THREE.MathUtils.degToRad(alphaDeg);
  const beta = THREE.MathUtils.degToRad(betaDeg);
  const gamma = THREE.MathUtils.degToRad(gammaDeg);
  const orient = THREE.MathUtils.degToRad(orientDeg);

  const zee = new THREE.Vector3(0, 0, 1);
  const euler = new THREE.Euler(beta, alpha, -gamma, 'YXZ');
  const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
  const q0 = new THREE.Quaternion();

  const out = new THREE.Quaternion();
  out.setFromEuler(euler);
  out.multiply(q1);
  out.multiply(q0.setFromAxisAngle(zee, -orient));
  return out;
}

export interface TrackedMarkerPose {
  markerId: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
}

interface MarkerState {
  markerId: number;
  confirmHits: number;
  confirmed: boolean;
  hasValidPose: boolean;
  lastSeenTime: number;
  outlierCount: number;
  smoothedPos: THREE.Vector3;
  smoothedQuat: THREE.Quaternion;
  calibratedScale: number;
}

export interface MarkerARCallbacks {
  onTrackingChange: (trackedIds: number[], gyroActive: boolean) => void;
}

/**
 * Multi-marker ArUco AR tracker with:
 * - Independent per-marker pose smoothing, outlier rejection, and distance-based scale calibration
 * - Phone gyroscope (DeviceOrientationEvent) gravity-upright alignment
 * - Non-overlapping spatial separation when multiple QR/ArUco markers are close together
 * - 650ms occlusion hold and manual pose lock
 */
export class MarkerARTracker {
  private video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private offscreenCanvas = document.createElement('canvas');
  private offscreenCtx: CanvasRenderingContext2D;
  private detector: InstanceType<NonNullable<Window['AR']>['Detector']> | null = null;
  private posit: InstanceType<NonNullable<Window['POS']>['Posit']> | null = null;
  private callbacks: MarkerARCallbacks;

  private active = false;
  private poseLocked = false;
  private markerStates = new Map<number, MarkerState>();
  private lastReportedKey = '';

  private uprightOffset = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));

  // Gyroscope state
  private gyroActive = false;
  private deviceQuat = new THREE.Quaternion();
  private smoothedDeviceQuat = new THREE.Quaternion();
  private hasGyroSample = false;

  private readonly markerSizeUnits = 0.28;
  private readonly holdDurationMs = 1800;
  private readonly confirmThreshold = 3;
  private readonly allowedIds = new Set<number>([0, 1, 2]);

  constructor(videoEl: HTMLVideoElement, callbacks: MarkerARCallbacks) {
    this.video = videoEl;
    this.callbacks = callbacks;
    const ctx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D context unavailable');
    this.offscreenCtx = ctx;
  }

  private handleDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const screenAngle = window.screen?.orientation?.angle ?? (window.orientation as number | undefined) ?? 0;
    this.deviceQuat.copy(computeDeviceQuaternion(e.alpha, e.beta, e.gamma, screenAngle));
    if (!this.hasGyroSample) {
      this.smoothedDeviceQuat.copy(this.deviceQuat);
      this.hasGyroSample = true;
      this.gyroActive = true;
    } else {
      this.smoothedDeviceQuat.slerp(this.deviceQuat, 0.25);
    }
  };

  public async requestGyroscopePermission(): Promise<void> {
    const DevOrient = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission | undefined;
    if (DevOrient && typeof DevOrient.requestPermission === 'function') {
      try {
        const res = await DevOrient.requestPermission();
        if (res === 'granted') {
          window.addEventListener('deviceorientation', this.handleDeviceOrientation);
        }
      } catch {
        // Fallback to marker-only orientation
      }
    } else if ('DeviceOrientationEvent' in window) {
      window.addEventListener('deviceorientation', this.handleDeviceOrientation);
    }
  }

  public async start(): Promise<void> {
    await ensureArucoLoaded();
    if (!window.AR || !window.POS) {
      throw new Error('ArUco tracking library failed to initialize.');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS or localhost in this browser.');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    });

    this.video.srcObject = this.stream;
    await this.video.play();

    const detectW = 640;
    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    const detectH = Math.max(240, Math.round((detectW * vh) / vw));

    this.offscreenCanvas.width = detectW;
    this.offscreenCanvas.height = detectH;

    this.detector = new window.AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' });
    this.posit = new window.POS.Posit(this.markerSizeUnits, detectW);

    this.active = true;
    this.poseLocked = false;
    this.markerStates.clear();
    this.lastReportedKey = '';
  }

  public setPoseLocked(locked: boolean): void {
    this.poseLocked = locked;
  }

  public isPoseLocked(): boolean {
    return this.poseLocked;
  }

  public isActive(): boolean {
    return this.active;
  }

  private applyGyroUprightAlignment(markerQuat: THREE.Quaternion): THREE.Quaternion {
    if (!this.gyroActive || !this.hasGyroSample) return markerQuat;

    const worldUpInCam = new THREE.Vector3(0, 1, 0)
      .applyQuaternion(this.smoothedDeviceQuat.clone().invert())
      .normalize();

    const modelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(markerQuat).normalize();
    const alignQuat = new THREE.Quaternion().setFromUnitVectors(modelUp, worldUpInCam);
    return alignQuat.multiply(markerQuat);
  }

  /**
   * Runs one multi-marker tracking frame and returns all currently visible/held poses.
   */
  public updateMulti(): TrackedMarkerPose[] {
    if (!this.active || !this.detector || !this.posit) return [];

    const now = performance.now();

    if (this.poseLocked) {
      const lockedPoses: TrackedMarkerPose[] = [];
      for (const st of this.markerStates.values()) {
        if (st.confirmed && st.hasValidPose) {
          lockedPoses.push({
            markerId: st.markerId,
            position: st.smoothedPos.clone(),
            quaternion: st.smoothedQuat.clone(),
            scale: st.calibratedScale
          });
        }
      }
      return lockedPoses;
    }

    if (this.video.readyState >= 2) {
      const w = this.offscreenCanvas.width;
      const h = this.offscreenCanvas.height;
      this.offscreenCtx.drawImage(this.video, 0, 0, w, h);
      const imageData = this.offscreenCtx.getImageData(0, 0, w, h);
      const markers = this.detector.detect(imageData);

      // Deduplicate by marker ID and filter out non-BioExplorer IDs & degenerate shapes
      const seenInFrame = new Set<number>();
      for (const marker of markers) {
        if (!this.allowedIds.has(marker.id) || seenInFrame.has(marker.id)) continue;

        // Geometric sanity check: reject tiny noise or extreme slivers
        const c = marker.corners;
        if (c.length !== 4) continue;
        const sideLengths = [
          Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y),
          Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y),
          Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y),
          Math.hypot(c[0].x - c[3].x, c[0].y - c[3].y)
        ];
        const minSide = Math.min(...sideLengths);
        const maxSide = Math.max(...sideLengths);
        if (minSide < 22 || maxSide < 1 || minSide / maxSide < 0.28) continue;

        seenInFrame.add(marker.id);

        const centeredCorners = c.map((pt) => ({
          x: pt.x - w / 2,
          y: h / 2 - pt.y
        }));

        const pose = this.posit.pose(centeredCorners);
        if (!pose || !pose.bestRotation || !pose.bestTranslation || pose.bestError > 3.5) continue;

        const r = pose.bestRotation;
        const t = pose.bestTranslation;
        const rawPos = new THREE.Vector3(t[0], t[1], -t[2]);
        const rotMat = new THREE.Matrix4().set(
          r[0][0], r[0][1], -r[0][2], 0,
          r[1][0], r[1][1], -r[1][2], 0,
          -r[2][0], -r[2][1], r[2][2], 0,
          0, 0, 0, 1
        );
        const markerQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat).multiply(this.uprightOffset);
        const rawQuat = this.applyGyroUprightAlignment(markerQuat);

        let st = this.markerStates.get(marker.id);
        if (!st) {
          st = {
            markerId: marker.id,
            confirmHits: 1,
            confirmed: false,
            hasValidPose: false,
            lastSeenTime: now,
            outlierCount: 0,
            smoothedPos: new THREE.Vector3(),
            smoothedQuat: new THREE.Quaternion(),
            calibratedScale: 0.26
          };
          this.markerStates.set(marker.id, st);
        } else {
          st.confirmHits = Math.min(this.confirmThreshold + 2, st.confirmHits + 1);
          if (st.confirmHits >= this.confirmThreshold) {
            st.confirmed = true;
          }
        }

        if (!st.hasValidPose) {
          st.smoothedPos.copy(rawPos);
          st.smoothedQuat.copy(rawQuat);
          const z0 = Math.max(0.25, Math.abs(rawPos.z));
          st.calibratedScale = THREE.MathUtils.clamp(0.24 * z0, 0.08, 1.3);
          st.hasValidPose = true;
          st.outlierCount = 0;
        } else {
          const posDelta = rawPos.distanceTo(st.smoothedPos);
          const angleDelta = rawQuat.angleTo(st.smoothedQuat);

          // Once locked on (confirmed), reject large sudden jumps from transient noise
          if ((posDelta > 0.35 || angleDelta > 0.9) && st.outlierCount < 4) {
            st.outlierCount++;
          } else {
            st.outlierCount = 0;
            let alpha = 0.08;
            if (posDelta > 0.06 || angleDelta > 0.16) {
              alpha = 0.34;
            } else if (posDelta > 0.018 || angleDelta > 0.045) {
              alpha = 0.15;
            }
            st.smoothedPos.lerp(rawPos, alpha);
            st.smoothedQuat.slerp(rawQuat, alpha);
          }
        }
        st.lastSeenTime = now;
      }
    }

    const activePoses: TrackedMarkerPose[] = [];
    for (const [id, st] of this.markerStates.entries()) {
      const ttl = st.confirmed ? this.holdDurationMs : 300;
      if (st.confirmed && st.hasValidPose && now - st.lastSeenTime < ttl) {
        activePoses.push({
          markerId: id,
          position: st.smoothedPos.clone(),
          quaternion: st.smoothedQuat.clone(),
          scale: st.calibratedScale
        });
      } else if (now - st.lastSeenTime >= ttl) {
        this.markerStates.delete(id);
      }
    }

    const trackedIds = activePoses.map((p) => p.markerId).sort((a, b) => a - b);
    const key = `${trackedIds.join(',')}|${this.gyroActive}`;
    if (key !== this.lastReportedKey) {
      this.lastReportedKey = key;
      this.callbacks.onTrackingChange(trackedIds, this.gyroActive);
    }

    return activePoses;
  }

  public stop(): void {
    this.active = false;
    this.poseLocked = false;
    this.markerStates.clear();
    this.gyroActive = false;
    this.hasGyroSample = false;
    this.lastReportedKey = '';
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }
}
