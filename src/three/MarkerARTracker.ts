import * as THREE from 'three';
import jsQR from 'jsqr';

declare global {
  interface Window {
    POS?: {
      Posit: new (modelSize: number, focalLength: number) => {
        pose: (corners: { x: number; y: number }[]) => {
          bestError: number;
          bestRotation: number[][];
          bestTranslation: number[];
        };
      };
    };
    BarcodeDetector?: new (opts: { formats: string[] }) => {
      detect: (source: CanvasImageSource) => Promise<{
        rawValue: string;
        cornerPoints: { x: number; y: number }[];
      }[]>;
    };
  }
}

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

let positLoadPromise: Promise<void> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-posit-src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.dataset.positSrc = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export async function ensurePositLoaded(): Promise<void> {
  if (window.POS) return;
  if (!positLoadPromise) {
    const base = `${import.meta.env.BASE_URL}vendor/aruco/`;
    positLoadPromise = (async () => {
      await loadScript(`${base}svd.js`);
      await loadScript(`${base}posit1.js`);
    })();
  }
  return positLoadPromise;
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

interface DetectedQR {
  id: number;
  corners: { x: number; y: number }[];
}

interface MarkerState {
  markerId: number;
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
 * Zero-false-positive QR Code AR tracker:
 * - Uses native hardware/ML `BarcodeDetector` (Android Chrome / Redmi Note 12 Pro) with `jsQR` fallback
 * - Only accepts `IARA3:0`, `IARA3:1`, `IARA3:2` payloads
 * - Uses `POS.Posit` for 3D pose + `DeviceOrientationEvent` gyroscope for upright alignment
 */
export class MarkerARTracker {
  private video: HTMLVideoElement;
  private debugCanvas: HTMLCanvasElement | null;
  private debugCtx: CanvasRenderingContext2D | null = null;
  private debugEnabled = false;

  private stream: MediaStream | null = null;
  private offscreenCanvas = document.createElement('canvas');
  private offscreenCtx: CanvasRenderingContext2D;
  private posit: InstanceType<NonNullable<Window['POS']>['Posit']> | null = null;
  private barcodeDetector: InstanceType<NonNullable<Window['BarcodeDetector']>> | null = null;
  private detectInFlight = false;
  private latestDetections: DetectedQR[] = [];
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
  private readonly holdDurationMs = 450;

  constructor(
    videoEl: HTMLVideoElement,
    debugCanvas: HTMLCanvasElement | null,
    callbacks: MarkerARCallbacks
  ) {
    this.video = videoEl;
    this.debugCanvas = debugCanvas;
    this.debugCtx = debugCanvas ? debugCanvas.getContext('2d') : null;
    this.callbacks = callbacks;
    const ctx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D context unavailable');
    this.offscreenCtx = ctx;
  }

  public setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    if (!enabled && this.debugCtx && this.debugCanvas) {
      this.debugCtx.clearRect(0, 0, this.debugCanvas.width, this.debugCanvas.height);
    }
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
      this.smoothedDeviceQuat.slerp(this.deviceQuat, 0.28);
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
    await ensurePositLoaded();
    if (!window.POS) {
      throw new Error('3D Pose library failed to initialize.');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS or localhost in this browser.');
    }

    if (window.BarcodeDetector) {
      try {
        this.barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        this.barcodeDetector = null;
      }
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

    this.posit = new window.POS.Posit(this.markerSizeUnits, detectW);

    this.active = true;
    this.poseLocked = false;
    this.markerStates.clear();
    this.latestDetections = [];
    this.detectInFlight = false;
    this.lastReportedKey = '';
  }

  public setPoseLocked(locked: boolean): void {
    this.poseLocked = locked;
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

  private parseIaraQRId(raw: string): number | null {
    if (raw === 'IARA3:0') return 0;
    if (raw === 'IARA3:1') return 1;
    if (raw === 'IARA3:2') return 2;
    return null;
  }

  private triggerAsyncBarcodeDetect(w: number, h: number): void {
    if (!this.barcodeDetector || this.detectInFlight) return;
    this.detectInFlight = true;
    this.barcodeDetector
      .detect(this.offscreenCanvas)
      .then((codes) => {
        const parsed: DetectedQR[] = [];
        for (const code of codes) {
          const id = this.parseIaraQRId(code.rawValue);
          if (id !== null && code.cornerPoints?.length === 4) {
            parsed.push({ id, corners: code.cornerPoints });
          }
        }
        this.latestDetections = parsed;
      })
      .catch(() => {
        // Fallback to jsQR if BarcodeDetector fails on a frame
        const img = this.offscreenCtx.getImageData(0, 0, w, h);
        this.latestDetections = this.detectWithJsQR(img, w, h);
      })
      .finally(() => {
        this.detectInFlight = false;
      });
  }

  private detectWithJsQR(imageData: ImageData, w: number, h: number): DetectedQR[] {
    const code = jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' });
    if (!code) return [];
    const id = this.parseIaraQRId(code.data);
    if (id === null) return [];
    const loc = code.location;
    return [
      {
        id,
        corners: [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner]
      }
    ];
  }

  private drawDebugQuad(
    corners: { x: number; y: number }[],
    detectW: number,
    detectH: number,
    color: string,
    label: string
  ): void {
    if (!this.debugEnabled || !this.debugCtx || !this.debugCanvas || corners.length !== 4) return;
    const cw = this.debugCanvas.clientWidth;
    const ch = this.debugCanvas.clientHeight;
    if (!cw || !ch) return;

    if (this.debugCanvas.width !== cw || this.debugCanvas.height !== ch) {
      this.debugCanvas.width = cw;
      this.debugCanvas.height = ch;
    }

    const scale = Math.max(cw / detectW, ch / detectH);
    const offsetX = (cw - detectW * scale) * 0.5;
    const offsetY = (ch - detectH * scale) * 0.5;

    const ctx = this.debugCtx;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    corners.forEach((pt, idx) => {
      const sx = pt.x * scale + offsetX;
      const sy = pt.y * scale + offsetY;
      if (idx === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.stroke();

    const lx = corners[0].x * scale + offsetX;
    const ly = corners[0].y * scale + offsetY - 8;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.fillRect(lx - 2, ly - 13, ctx.measureText(label).width + 10, 16);
    ctx.fillStyle = color;
    ctx.font = 'bold 11px monospace';
    ctx.fillText(label, lx + 3, ly - 1);
  }

  public updateMulti(): TrackedMarkerPose[] {
    if (!this.active || !this.posit) return [];

    const now = performance.now();
    const w = this.offscreenCanvas.width;
    const h = this.offscreenCanvas.height;

    if (this.debugEnabled && this.debugCtx && this.debugCanvas) {
      this.debugCtx.clearRect(0, 0, this.debugCanvas.width, this.debugCanvas.height);
    }

    if (this.poseLocked) {
      const lockedPoses: TrackedMarkerPose[] = [];
      for (const st of this.markerStates.values()) {
        if (st.hasValidPose) {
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
      this.offscreenCtx.drawImage(this.video, 0, 0, w, h);

      if (this.barcodeDetector) {
        this.triggerAsyncBarcodeDetect(w, h);
      } else {
        const imageData = this.offscreenCtx.getImageData(0, 0, w, h);
        this.latestDetections = this.detectWithJsQR(imageData, w, h);
      }

      for (const marker of this.latestDetections) {
        const c = marker.corners;
        const centeredCorners = c.map((pt) => ({
          x: pt.x - w / 2,
          y: h / 2 - pt.y
        }));

        const pose = this.posit.pose(centeredCorners);
        if (!pose || !pose.bestRotation || !pose.bestTranslation) continue;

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
            hasValidPose: false,
            lastSeenTime: now,
            outlierCount: 0,
            smoothedPos: new THREE.Vector3(),
            smoothedQuat: new THREE.Quaternion(),
            calibratedScale: 0.26
          };
          this.markerStates.set(marker.id, st);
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
        this.drawDebugQuad(c, w, h, '#22c55e', `IARA3:${marker.id} (err ${pose.bestError.toFixed(2)})`);
      }
    }

    const activePoses: TrackedMarkerPose[] = [];
    for (const [id, st] of this.markerStates.entries()) {
      if (st.hasValidPose && now - st.lastSeenTime < this.holdDurationMs) {
        activePoses.push({
          markerId: id,
          position: st.smoothedPos.clone(),
          quaternion: st.smoothedQuat.clone(),
          scale: st.calibratedScale
        });
      } else if (now - st.lastSeenTime >= this.holdDurationMs) {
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
    this.latestDetections = [];
    this.detectInFlight = false;
    this.gyroActive = false;
    this.hasGyroSample = false;
    this.lastReportedKey = '';
    if (this.debugCtx && this.debugCanvas) {
      this.debugCtx.clearRect(0, 0, this.debugCanvas.width, this.debugCanvas.height);
    }
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }
}
