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

/**
 * Standard Three.js DeviceOrientationControls quaternion conversion:
 * maps (alpha, beta, gamma, screenOrientation) to world-space camera quaternion.
 */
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
  const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
  const q0 = new THREE.Quaternion();

  const out = new THREE.Quaternion();
  out.setFromEuler(euler);
  out.multiply(q1);
  out.multiply(q0.setFromAxisAngle(zee, -orient));
  return out;
}

export interface MarkerARCallbacks {
  onTrackingChange: (tracking: boolean, markerId: number | null, gyroActive: boolean) => void;
}

/**
 * Rock-solid ArUco fiducial marker AR tracker with:
 * - Proper right-handed POSIT -> Three.js rotation conversion (det = +1)
 * - Phone gyroscope (DeviceOrientationEvent) gravity-upright alignment
 * - Velocity-adaptive pose smoothing, outlier rejection, 650ms occlusion hold, and pose lock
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
  private calibratedScale = 0.28;

  // Gyroscope state
  private gyroActive = false;
  private deviceQuat = new THREE.Quaternion();
  private smoothedDeviceQuat = new THREE.Quaternion();
  private hasGyroSample = false;

  private readonly markerSizeUnits = 0.28;
  private readonly holdDurationMs = 650;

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

  /**
   * Must be called inside a user gesture (e.g. AR Mode button click) for iOS 13+ Safari.
   */
  public async requestGyroscopePermission(): Promise<void> {
    const DevOrient = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission | undefined;
    if (DevOrient && typeof DevOrient.requestPermission === 'function') {
      try {
        const res = await DevOrient.requestPermission();
        if (res === 'granted') {
          window.addEventListener('deviceorientation', this.handleDeviceOrientation);
        }
      } catch {
        // Fallback gracefully to marker-only orientation if user denies gyro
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
   * Aligns a marker-derived quaternion so its local +Y axis matches the phone gyroscope's
   * gravity-up vector in camera space, preserving horizontal facing/yaw from the marker.
   */
  private applyGyroUprightAlignment(markerQuat: THREE.Quaternion): THREE.Quaternion {
    if (!this.gyroActive || !this.hasGyroSample) return markerQuat;

    // World +Y (0, 1, 0) transformed into camera space via inverse device quaternion
    const worldUpInCam = new THREE.Vector3(0, 1, 0)
      .applyQuaternion(this.smoothedDeviceQuat.clone().invert())
      .normalize();

    const modelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(markerQuat).normalize();
    const alignQuat = new THREE.Quaternion().setFromUnitVectors(modelUp, worldUpInCam);
    return alignQuat.multiply(markerQuat);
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
      targetGroup.scale.setScalar(this.calibratedScale);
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
        // Proper C * R * C conjugation (det = +1) for Three.js right-handed camera space
        const rotMat = new THREE.Matrix4().set(
          r[0][0], r[0][1], -r[0][2], 0,
          r[1][0], r[1][1], -r[1][2], 0,
          -r[2][0], -r[2][1], r[2][2], 0,
          0, 0, 0, 1
        );
        const markerQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat).multiply(this.uprightOffset);
        const rawQuat = this.applyGyroUprightAlignment(markerQuat);

        if (!this.hasValidPose) {
          this.smoothedPos.copy(rawPos);
          this.smoothedQuat.copy(rawQuat);
          // Calibrate scale at acquisition so initial apparent size is independent of QR print/screen size,
          // while subsequent zoom/size responds purely to camera distance relative to the QR.
          const z0 = Math.max(0.25, Math.abs(rawPos.z));
          this.calibratedScale = THREE.MathUtils.clamp(0.26 * z0, 0.08, 1.4);
          this.hasValidPose = true;
          this.outlierCount = 0;
        } else {
          const posDelta = rawPos.distanceTo(this.smoothedPos);
          const angleDelta = rawQuat.angleTo(this.smoothedQuat);

          if ((posDelta > 0.45 || angleDelta > 1.05) && this.outlierCount < 3) {
            this.outlierCount++;
          } else {
            this.outlierCount = 0;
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
        this.lastMarkerId = marker.id;
        this.callbacks.onTrackingChange(true, marker.id, this.gyroActive);

        targetGroup.position.copy(this.smoothedPos);
        targetGroup.quaternion.copy(this.smoothedQuat);
        targetGroup.scale.setScalar(this.calibratedScale);
        return true;
      }
    }

    if (this.hasValidPose && now - this.lastSeenTime < this.holdDurationMs) {
      targetGroup.position.copy(this.smoothedPos);
      targetGroup.quaternion.copy(this.smoothedQuat);
      targetGroup.scale.setScalar(this.calibratedScale);
      return true;
    }

    if (this.hasValidPose && now - this.lastSeenTime >= this.holdDurationMs) {
      // Allow re-calibration if marker was lost past the hold window
      this.hasValidPose = false;
    }

    if (this.lastMarkerId !== null) {
      this.lastMarkerId = null;
      this.callbacks.onTrackingChange(false, null, this.gyroActive);
    }
    return false;
  }

  public stop(): void {
    this.active = false;
    this.poseLocked = false;
    this.hasValidPose = false;
    this.lastMarkerId = null;
    this.gyroActive = false;
    this.hasGyroSample = false;
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }
}
