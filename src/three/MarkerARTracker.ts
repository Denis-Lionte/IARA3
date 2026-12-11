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

export interface MarkerARCallbacks {
  onTrackingChange: (tracking: boolean, markerId: number | null) => void;
}

/**
 * Rock-solid ArUco fiducial marker AR tracker with velocity-adaptive pose smoothing,
 * outlier rejection, 650ms occlusion hold, and manual pose lock.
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
  private hasValidPose = false;
  private lastSeenTime = 0;
  private lastMarkerId: number | null = null;
  private outlierCount = 0;

  private smoothedPos = new THREE.Vector3();
  private smoothedQuat = new THREE.Quaternion();
  private uprightOffset = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));

  // Marker physical size in arbitrary scene units (100 = 10cm marker -> 1.0 unit ~ 10cm)
  private readonly markerSizeUnits = 0.28;
  private readonly holdDurationMs = 650;

  constructor(videoEl: HTMLVideoElement, callbacks: MarkerARCallbacks) {
    this.video = videoEl;
    this.callbacks = callbacks;
    const ctx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D context unavailable');
    this.offscreenCtx = ctx;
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
    this.hasValidPose = false;
    this.lastSeenTime = 0;
    this.outlierCount = 0;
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

  /**
   * Runs one tracking frame and updates `targetGroup` transform if active.
   * Returns whether the specimen should currently be visible.
   */
  public update(targetGroup: THREE.Object3D): boolean {
    if (!this.active || !this.detector || !this.posit) return false;

    if (this.poseLocked && this.hasValidPose) {
      targetGroup.position.copy(this.smoothedPos);
      targetGroup.quaternion.copy(this.smoothedQuat);
      return true;
    }

    if (this.video.readyState < 2) {
      return this.hasValidPose && performance.now() - this.lastSeenTime < this.holdDurationMs;
    }

    const w = this.offscreenCanvas.width;
    const h = this.offscreenCanvas.height;
    this.offscreenCtx.drawImage(this.video, 0, 0, w, h);
    const imageData = this.offscreenCtx.getImageData(0, 0, w, h);

    const markers = this.detector.detect(imageData);
    const now = performance.now();

    if (markers.length > 0) {
      // Prefer marker ID 0, otherwise take the first detected marker
      const marker = markers.find((m) => m.id === 0) ?? markers[0];
      const centeredCorners = marker.corners.map((c) => ({
        x: c.x - w / 2,
        y: h / 2 - c.y
      }));

      const pose = this.posit.pose(centeredCorners);
      if (pose && pose.bestRotation && pose.bestTranslation) {
        const r = pose.bestRotation;
        const t = pose.bestTranslation;

        const rawPos = new THREE.Vector3(t[0], t[1], -t[2]);
        const rotMat = new THREE.Matrix4().set(
          r[0][0], r[0][1], r[0][2], 0,
          r[1][0], r[1][1], r[1][2], 0,
          -r[2][0], -r[2][1], -r[2][2], 0,
          0, 0, 0, 1
        );
        const rawQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat).multiply(this.uprightOffset);

        if (!this.hasValidPose) {
          this.smoothedPos.copy(rawPos);
          this.smoothedQuat.copy(rawQuat);
          this.hasValidPose = true;
          this.outlierCount = 0;
        } else {
          const posDelta = rawPos.distanceTo(this.smoothedPos);
          const angleDelta = rawQuat.angleTo(this.smoothedQuat);

          // Outlier rejection: ignore single-frame wild jumps
          if ((posDelta > 0.45 || angleDelta > 1.05) && this.outlierCount < 3) {
            this.outlierCount++;
          } else {
            this.outlierCount = 0;
            // Velocity-adaptive smoothing: rock-solid when still, responsive when moving
            let alpha = 0.08;
            if (posDelta > 0.06 || angleDelta > 0.16) {
              alpha = 0.36;
            } else if (posDelta > 0.018 || angleDelta > 0.045) {
              alpha = 0.16;
            }
            this.smoothedPos.lerp(rawPos, alpha);
            this.smoothedQuat.slerp(rawQuat, alpha);
          }
        }

        this.lastSeenTime = now;
        if (this.lastMarkerId !== marker.id) {
          this.lastMarkerId = marker.id;
          this.callbacks.onTrackingChange(true, marker.id);
        } else {
          this.callbacks.onTrackingChange(true, marker.id);
        }

        targetGroup.position.copy(this.smoothedPos);
        targetGroup.quaternion.copy(this.smoothedQuat);
        return true;
      }
    }

    // Hold last smoothed pose briefly on transient occlusion/blur
    if (this.hasValidPose && now - this.lastSeenTime < this.holdDurationMs) {
      targetGroup.position.copy(this.smoothedPos);
      targetGroup.quaternion.copy(this.smoothedQuat);
      return true;
    }

    if (this.lastMarkerId !== null) {
      this.lastMarkerId = null;
      this.callbacks.onTrackingChange(false, null);
    }
    return false;
  }

  public stop(): void {
    this.active = false;
    this.poseLocked = false;
    this.hasValidPose = false;
    this.lastMarkerId = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }
}
