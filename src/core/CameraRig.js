import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VEHICLE, clamp } from '../sim/constants.js';

/**
 * CameraRig — 5 camera modes (`mission`, `booster`, `pad`, `system`, `free`) + Float64 Floating Origin.
 * Native multi-touch support for Android Chrome (drag-rotate, pinch-zoom, double-tap reset).
 */
export class CameraRig {
  constructor(camera, canvas, onModeChange) {
    this.camera = camera;
    this.canvas = canvas;
    this.onModeChange = onModeChange;

    this.mode = 'mission'; // 'mission' | 'booster' | 'pad' | 'system' | 'free'
    this.lastPhaseIdx = -1;
    this.lastRegime = '';

    this.controls = new OrbitControls(camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.78;
    this.controls.zoomSpeed = 1.15;
    this.controls.panSpeed = 0.8;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 3.5e7;

    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    };

    this.prevCenterOffset = new THREE.Vector3();
    this.hasSnap = false;
    this.bindDoubleTapReset();
  }

  bindDoubleTapReset() {
    let lastTapTime = 0;
    let lastX = 0;
    let lastY = 0;

    this.canvas.addEventListener(
      'pointerup',
      (e) => {
        const now = performance.now();
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (now - lastTapTime < 320 && dx * dx + dy * dy < 36 * 36) {
          this.hasSnap = false;
          lastTapTime = 0;
        } else {
          lastTapTime = now;
          lastX = e.clientX;
          lastY = e.clientY;
        }
      },
      { passive: true }
    );
  }

  /**
   * Computes Float64 Floating Origin coordinates in the active planetary frame BEFORE rendering.
   */
  getFocusSimPos(snapshot) {
    if (snapshot.regime === 'helio' || this.mode === 'system') {
      return { x: 0, y: 0 };
    }
    if (this.mode === 'pad') {
      return { x: 0, y: snapshot.body.R + 65 };
    }
    if (this.mode === 'booster' && snapshot.phase.index === 0) {
      return { x: snapshot.booster.x, y: snapshot.booster.y };
    }
    // mission / free focus on Starship
    let sx = snapshot.ship.x;
    let sy = snapshot.ship.y;
    if (snapshot.booster.attached) {
      sx += Math.cos(snapshot.ship.pitch) * VEHICLE.superHeavy.height;
      sy += Math.sin(snapshot.ship.pitch) * VEHICLE.superHeavy.height;
    }
    return { x: sx, y: sy };
  }

  setMode(mode, snapshot) {
    this.mode = mode;
    this.hasSnap = false;
    if (this.onModeChange) this.onModeChange(mode);
    if (snapshot) {
      this.snapCamera(snapshot);
    }
  }

  snapCamera(snapshot) {
    this.hasSnap = true;
    const isMobile = window.innerWidth < 768;
    const mob = isMobile ? 1.32 : 1.0;

    if (this.mode === 'system') {
      this.controls.minDistance = 1200;
      this.controls.maxDistance = 32000;
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(0, 10800 * mob, 9600 * mob);
    } else if (this.mode === 'pad') {
      this.controls.minDistance = 20;
      this.controls.maxDistance = 50000;
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(210 * mob, 48, 240 * mob);
    } else if (this.mode === 'booster') {
      this.controls.minDistance = 14;
      this.controls.maxDistance = 1.5e7;
      this.controls.target.set(0, 35, 0);
      this.camera.position.set(115 * mob, 55, 130 * mob);
    } else {
      // 'mission' or 'free'
      this.controls.minDistance = 14;
      this.controls.maxDistance = 2.5e7;
      if (snapshot.regime === 'helio') {
        this.controls.target.set(0, 0, 0);
        this.camera.position.set(85 * mob, 36, 95 * mob);
      } else if (snapshot.phase.index === 0 && snapshot.ship.alt < 120) {
        // Starbase pad hero shot framing full 121m stack + Mechazilla tower!
        this.controls.target.set(-6, -16, 0);
        this.camera.position.set(145 * mob, 22, 165 * mob);
      } else if (snapshot.tanker && snapshot.tanker.active) {
        this.controls.target.set(0, 0, 0);
        this.camera.position.set(95 * mob, 42, 125 * mob);
      } else {
        this.controls.target.set(0, 18, 0);
        this.camera.position.set(115 * mob, 45, 135 * mob);
      }
    }

    this.controls.update();
  }

  update(snapshot) {
    const pIdx = snapshot.phase.index;
    const reg = snapshot.regime;

    if (!this.hasSnap || (this.mode === 'mission' && (pIdx !== this.lastPhaseIdx || reg !== this.lastRegime))) {
      this.lastPhaseIdx = pIdx;
      this.lastRegime = reg;
      this.snapCamera(snapshot);
      return;
    }

    // Subtle zoom pull-back during liftoff clearance on pad so tower & deluge stay framed
    if (this.mode === 'mission' && pIdx === 0 && snapshot.ship.alt < 25) {
      this.controls.target.set(-6, clamp(-16 + snapshot.ship.alt * 0.6, -16, 15), 0);
    }

    this.controls.update();
  }
}
