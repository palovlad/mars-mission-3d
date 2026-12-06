import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * CameraRig — manages `mission`, `system`, and `free` camera modes.
 * Native multi-touch support for Android Chrome (drag-rotate, pinch-zoom, double-tap reset).
 */
export class CameraRig {
  constructor(camera, canvas, onModeChange) {
    this.camera = camera;
    this.canvas = canvas;
    this.onModeChange = onModeChange;

    this.mode = 'mission'; // 'mission' | 'system' | 'free'
    this.lastPhaseIdx = -1;

    this.controls = new OrbitControls(camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.78;
    this.controls.zoomSpeed = 0.95;
    this.controls.panSpeed = 0.75;
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 260;

    // Explicit mobile touch gestures (M6 / Phase 5: no mouse simulation!)
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    };

    this.desiredTarget = new THREE.Vector3();
    this.prevTrackPos = new THREE.Vector3();
    this.hasPrevTrack = false;

    this.bindDoubleTapReset();
  }

  bindDoubleTapReset() {
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    this.canvas.addEventListener(
      'pointerup',
      (e) => {
        const now = performance.now();
        const dx = e.clientX - lastTapX;
        const dy = e.clientY - lastTapY;
        if (now - lastTapTime < 320 && dx * dx + dy * dy < 36 * 36) {
          this.resetViewForCurrentMode();
          lastTapTime = 0;
        } else {
          lastTapTime = now;
          lastTapX = e.clientX;
          lastTapY = e.clientY;
        }
      },
      { passive: true }
    );
  }

  setMode(mode, snapshot, starship) {
    this.mode = mode;
    this.hasPrevTrack = false;

    if (mode === 'system') {
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(0, 108, 92);
    } else if (mode === 'free') {
      if (starship) {
        this.controls.target.copy(starship.shipWorldPos);
        this.camera.position.copy(starship.shipWorldPos).add(new THREE.Vector3(6, 5, 9));
      }
    } else if (mode === 'mission' && snapshot && starship) {
      this.snapMissionCamera(snapshot.phase.index, starship.shipWorldPos);
    }

    this.controls.update();
    if (this.onModeChange) this.onModeChange(mode);
  }

  snapMissionCamera(phaseIndex, shipPos) {
    this.controls.target.copy(shipPos);
    // Tailored framing per phase while keeping touch orbit active around Starship!
    const offsets = [
      new THREE.Vector3(2.1, 1.15, 2.7), // Phase 0: LEO & Tanker closeup
      new THREE.Vector3(2.5, 1.3, 3.1),  // Phase 1: TMI burn
      new THREE.Vector3(3.4, 2.2, 4.6),  // Phase 2: Cruise + Solar backdrop
      new THREE.Vector3(1.9, 0.95, 2.3), // Phase 3: Mars EDL belly-flop closeup
      new THREE.Vector3(1.5, 0.85, 1.8), // Phase 4: Mars Arcadia ISRU base closeup
      new THREE.Vector3(2.4, 1.35, 2.9)  // Phase 5: Return & Earth landing
    ];
    const off = offsets[phaseIndex] || offsets[0];
    // Slightly pull back on narrow portrait mobile screens so ship + HUD fit comfortably
    const mobileMult = window.innerWidth < 768 ? 1.28 : 1.0;
    this.camera.position.copy(shipPos).addScaledVector(off, mobileMult);
    this.prevTrackPos.copy(shipPos);
    this.hasPrevTrack = true;
  }

  resetViewForCurrentMode() {
    if (this.mode === 'system') {
      this.controls.target.set(0, 0, 0);
      this.camera.position.set(0, 108, 92);
    } else {
      this.snapMissionCamera(Math.max(0, this.lastPhaseIdx), this.prevTrackPos);
    }
    this.controls.update();
  }

  update(snapshot, starship) {
    const phaseIdx = snapshot.phase.index;
    const shipPos = starship.shipWorldPos;

    if (this.mode === 'mission') {
      if (!this.hasPrevTrack || phaseIdx !== this.lastPhaseIdx) {
        this.snapMissionCamera(phaseIdx, shipPos);
        this.lastPhaseIdx = phaseIdx;
      } else {
        // Translate both camera and OrbitControls target by Starship's delta so user drag-rotate/pinch-zoom is preserved!
        const delta = shipPos.clone().sub(this.prevTrackPos);
        this.camera.position.add(delta);
        this.controls.target.add(delta);
        this.prevTrackPos.copy(shipPos);
      }
    } else {
      this.lastPhaseIdx = phaseIdx;
      this.prevTrackPos.copy(shipPos);
    }

    this.controls.update();
  }
}
