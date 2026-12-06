import * as THREE from 'three';
import { createEarthTextures, createMarsTextures, createSoftGlowTexture } from '../procedural/NoiseTextures.js';

/**
 * SolarSystem — Heliocentric orbital map rendered cleanly when CameraRig is in `system` mode (`Układ`).
 * Scaled cleanly inside the logarithmic depth frustum (1 AU = 4,400 units).
 */
export class SolarSystem {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    this.earthOrbit = { a: 4400, e: 0.0167, periodDays: 365.25 };
    this.marsOrbit = { a: 7200, e: 0.0934, periodDays: 686.98 };
    this.earthTheta0 = 0.0;
    this.marsTheta0 = Math.PI - (180.0 / this.marsOrbit.periodDays) * Math.PI * 2;

    this.earthPos = new THREE.Vector3();
    this.marsPos = new THREE.Vector3();
    this.glowTex = createSoftGlowTexture();

    this.buildSun();
    this.buildPlanets();
    this.buildOrbits();
    this.buildShipMarker();
  }

  buildSun() {
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(420, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
    );
    this.group.add(sun);

    const corona = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: 0xffb347,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    corona.scale.set(2400, 2400, 1);
    this.group.add(corona);

    const pLight = new THREE.PointLight(0xfff5e0, 2.5, 40000, 0.25);
    this.group.add(pLight);
  }

  buildPlanets() {
    const eTex = createEarthTextures();
    this.earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(240, 32, 24),
      new THREE.MeshStandardMaterial({ map: eTex.map, roughness: 0.65 })
    );
    this.group.add(this.earthMesh);

    const mTex = createMarsTextures();
    this.marsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(175, 32, 24),
      new THREE.MeshStandardMaterial({ map: mTex.map, bumpMap: mTex.bumpMap, bumpScale: 4, roughness: 0.85 })
    );
    this.group.add(this.marsMesh);
  }

  keplerPoint(orbit, theta, out = new THREE.Vector3()) {
    const { a, e } = orbit;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(theta));
    out.set(Math.cos(theta) * r, 0, -Math.sin(theta) * r);
    return out;
  }

  buildOrbits() {
    const makeEllipse = (orbit, color, opacity) => {
      const pts = [];
      for (let i = 0; i <= 128; i++) {
        pts.push(this.keplerPoint(orbit, (i / 128) * Math.PI * 2, new THREE.Vector3()));
      }
      return new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity })
      );
    };

    this.group.add(makeEllipse(this.earthOrbit, 0x38bdf8, 0.45));
    this.group.add(makeEllipse(this.marsOrbit, 0xe06336, 0.45));

    const rPeri = this.earthOrbit.a * (1 - this.earthOrbit.e);
    const rApo = this.marsOrbit.a;
    this.transferOrbit = { a: (rPeri + rApo) * 0.5, e: (rApo - rPeri) / (rApo + rPeri) };

    const transPts = [];
    for (let i = 0; i <= 80; i++) {
      transPts.push(this.keplerPoint(this.transferOrbit, (i / 80) * Math.PI, new THREE.Vector3()));
    }
    this.transferLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(transPts),
      new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 180, gapSize: 110, transparent: true, opacity: 0.72 })
    );
    this.transferLine.computeLineDistances();
    this.group.add(this.transferLine);
  }

  buildShipMarker() {
    this.shipBeacon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.shipBeacon.scale.set(520, 520, 1);
    this.group.add(this.shipBeacon);
  }

  update(snapshot, visible) {
    this.group.visible = visible;
    if (!visible) return;

    const wIdx = snapshot.settings.windowIndex || 0;
    const wOff = wIdx * 0.42;
    const days = snapshot.missionDays;

    const thE = this.earthTheta0 + wOff + (days / this.earthOrbit.periodDays) * Math.PI * 2;
    const thM = this.marsTheta0 + wOff + (days / this.marsOrbit.periodDays) * Math.PI * 2;

    this.keplerPoint(this.earthOrbit, thE, this.earthPos);
    this.keplerPoint(this.marsOrbit, thM, this.marsPos);
    this.earthMesh.position.copy(this.earthPos);
    this.marsMesh.position.copy(this.marsPos);
    this.transferLine.rotation.y = wOff;

    const pIdx = snapshot.phase.index;
    if (pIdx <= 1) {
      this.shipBeacon.position.copy(this.earthPos);
    } else if (pIdx === 2) {
      const th = wOff + snapshot.cruiseT * Math.PI;
      this.keplerPoint(this.transferOrbit, th, this.shipBeacon.position);
    } else if (pIdx === 3 || pIdx === 4 || (pIdx === 5 && snapshot.localT < 0.32)) {
      this.shipBeacon.position.copy(this.marsPos);
    } else if (pIdx === 5 && snapshot.localT <= 0.64) {
      const retP = snapshot.returnCruiseT;
      this.shipBeacon.position.lerpVectors(this.marsPos, this.earthPos, retP);
      const bow = Math.sin(retP * Math.PI) * 1100;
      const toSun = this.shipBeacon.position.clone().negate().normalize();
      this.shipBeacon.position.addScaledVector(toSun, bow);
    } else {
      this.shipBeacon.position.copy(this.earthPos);
    }
  }
}
