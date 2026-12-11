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
  worldPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  calibratedScale: number;
}

export interface MarkerARCallbacks {
  onTrackingChange: (trackedIds: number[], gyroActive: boolean) => void;
}

/**
 * Multi-marker ArUco + Gyroscope World-Anchor AR tracker:
 * - Strict ID whitelist (0, 1, 2) + geometry + reprojection error + 4-frame lock-on
 * - World-space gyroscope anchoring: remembers exact 3D location even if the QR code is removed
 * - Optional Debug Canvas overlay drawing detected/rejected QR squares
 */
export class MarkerARTracker {
  private video: HTMLVideoElement;
  private debugCanvas: HTMLCanvasElement | null;
  private debugCtx: CanvasRenderingContext2D | null = null;
  private debugEnabled = false;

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
  private readonly confirmThreshold = 4;
  private readonly maxPoseError = 2.4;
  private readonly allowedIds = new Set<number>([0, 1, 2]);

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

  public clearAnchors(): void {
    this.markerStates.clear();
    this.lastReportedKey = '';
    this.callbacks.onTrackingChange([], this.gyroActive);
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

  private applyGyroUprightAlignment(markerQuat: THREE.Quaternion): THREE.Quaternion {
    if (!this.gyroActive || !this.hasGyroSample) return markerQuat;

    const worldUpInCam = new THREE.Vector3(0, 1, 0)
      .applyQuaternion(this.smoothedDeviceQuat.clone().invert())
      .normalize();

    const modelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(markerQuat).normalize();
    const alignQuat = new THREE.Quaternion().setFromUnitVectors(modelUp, worldUpInCam);
    return alignQuat.multiply(markerQuat);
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

    // Match object-fit: cover mapping from detectW x detectH to cw x ch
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
    if (!this.active || !this.detector || !this.posit) return [];

    const now = performance.now();
    const w = this.offscreenCanvas.width;
    const h = this.offscreenCanvas.height;

    if (this.debugEnabled && this.debugCtx && this.debugCanvas) {
      this.debugCtx.clearRect(0, 0, this.debugCanvas.width, this.debugCanvas.height);
    }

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

    const seenConfirmedThisFrame = new Set<number>();

    if (this.video.readyState >= 2) {
      this.offscreenCtx.drawImage(this.video, 0, 0, w, h);
      const imageData = this.offscreenCtx.getImageData(0, 0, w, h);
      const markers = this.detector.detect(imageData);

      const seenInFrame = new Set<number>();
      for (const marker of markers) {
        if (!this.allowedIds.has(marker.id)) {
          this.drawDebugQuad(marker.corners, w, h, '#ef4444', `ID ${marker.id} (ignored)`);
          continue;
        }
        if (seenInFrame.has(marker.id)) continue;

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
        if (minSide < 24 || maxSide < 1 || minSide / maxSide < 0.32) {
          this.drawDebugQuad(c, w, h, '#ef4444', `#${marker.id} (size/skew)`);
          continue;
        }

        const centeredCorners = c.map((pt) => ({
          x: pt.x - w / 2,
          y: h / 2 - pt.y
        }));

        const pose = this.posit.pose(centeredCorners);
        if (!pose || !pose.bestRotation || !pose.bestTranslation || pose.bestError > this.maxPoseError) {
          this.drawDebugQuad(
            c,
            w,
            h,
            '#ef4444',
            `#${marker.id} (err ${pose?.bestError?.toFixed(1) ?? '?'})`
          );
          continue;
        }

        seenInFrame.add(marker.id);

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
            worldPos: new THREE.Vector3(),
            worldQuat: new THREE.Quaternion(),
            calibratedScale: 0.26
          };
          this.markerStates.set(marker.id, st);
        } else {
          const distFromPrev = st.hasValidPose ? rawPos.distanceTo(st.smoothedPos) : 0;
          if (!st.confirmed && distFromPrev > 0.2) {
            st.confirmHits = 1;
            st.hasValidPose = false;
          } else {
            st.confirmHits = Math.min(this.confirmThreshold + 2, st.confirmHits + 1);
            if (st.confirmHits >= this.confirmThreshold) {
              st.confirmed = true;
            }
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

        // Save world-space anchor using phone gyroscope so location is remembered if QR is removed
        if (this.gyroActive && this.hasGyroSample) {
          st.worldPos.copy(st.smoothedPos).applyQuaternion(this.smoothedDeviceQuat);
          st.worldQuat.copy(this.smoothedDeviceQuat).multiply(st.smoothedQuat);
        }

        st.lastSeenTime = now;
        if (st.confirmed) {
          seenConfirmedThisFrame.add(marker.id);
          this.drawDebugQuad(c, w, h, '#22c55e', `#${marker.id} LOCKED (err ${pose.bestError.toFixed(2)})`);
        } else {
          this.drawDebugQuad(
            c,
            w,
            h,
            '#eab308',
            `#${marker.id} (${st.confirmHits}/${this.confirmThreshold})`
          );
        }
      }
    }

    const activePoses: TrackedMarkerPose[] = [];
    for (const [id, st] of this.markerStates.entries()) {
      if (!st.confirmed) {
        if (now - st.lastSeenTime > 350) {
          this.markerStates.delete(id);
        }
        continue;
      }

      // If QR was removed, reconstruct camera-space pose from remembered world anchor + live gyro
      if (!seenConfirmedThisFrame.has(id) && this.gyroActive && this.hasGyroSample) {
        const invCam = this.smoothedDeviceQuat.clone().invert();
        st.smoothedPos.copy(st.worldPos).applyQuaternion(invCam);
        st.smoothedQuat.copy(invCam).multiply(st.worldQuat);
      }

      activePoses.push({
        markerId: id,
        position: st.smoothedPos.clone(),
        quaternion: st.smoothedQuat.clone(),
        scale: st.calibratedScale
      });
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
