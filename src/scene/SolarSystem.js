import * as THREE from 'three';
import { createEarthTextures, createMarsTextures, createSoftGlowTexture } from '../procedural/NoiseTextures.js';

/**
 * SolarSystem — Sun, procedural Earth & Mars, Keplerian elliptical orbits,
 * Hohmann transfer trajectories, and Mars Arcadia Planitia ISRU outpost.
 * Distances and radii use documented artistic/logarithmic scaling so planets & Starship stay readable.
 */
export class SolarSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    // Artistic / logarithmic orbital parameters (in scene units)
    this.earthOrbit = { a: 44, e: 0.0167, periodDays: 365.25, radius: 2.35 };
    this.marsOrbit = { a: 72, e: 0.0934, periodDays: 686.98, radius: 1.65 };

    // Initial phase angles (radians) calibrated so Hohmann outbound (180d) intercepts Mars!
    // Mars moves 180 / 686.98 * 360 = 94.32 deg during 180d transfer -> starts at pi - 94.32 deg = +85.68 deg (1.495 rad)
    this.earthTheta0 = 0.0;
    this.marsTheta0 = Math.PI - (180.0 / this.marsOrbit.periodDays) * Math.PI * 2;

    this.earthPos = new THREE.Vector3();
    this.marsPos = new THREE.Vector3();

    this.glowTex = createSoftGlowTexture();
    this.buildSun();
    this.buildEarth();
    this.buildMars();
    this.buildOrbitLines();
  }

  buildSun() {
    this.sunGroup = new THREE.Group();
    const sunGeo = new THREE.SphereGeometry(4.8, 32, 24);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.sunGroup.add(this.sunMesh);

    // Additive solar corona sprite
    const spriteMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xffb347,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const corona = new THREE.Sprite(spriteMat);
    corona.scale.set(24, 24, 1);
    this.sunGroup.add(corona);

    // Sunlight directional / point illumination
    this.sunLight = new THREE.PointLight(0xfff7e8, 2.8, 420, 0.35);
    this.sunGroup.add(this.sunLight);

    this.dirLight = new THREE.DirectionalLight(0xfff6e5, 2.1);
    this.dirLight.position.set(0, 12, 0);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 180;
    this.scene.add(this.dirLight);

    // Soft ambient fill so night sides are never invisible black voids (M7)
    const hemi = new THREE.HemisphereLight(0x6b8cae, 0x1e2430, 0.52);
    this.scene.add(hemi);

    this.group.add(this.sunGroup);
  }

  buildEarth() {
    const { map, clouds } = createEarthTextures();
    this.earthGroup = new THREE.Group();

    const geo = new THREE.SphereGeometry(this.earthOrbit.radius, 40, 28);
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.68,
      metalness: 0.08
    });
    this.earthMesh = new THREE.Mesh(geo, mat);
    this.earthMesh.rotation.z = THREE.MathUtils.degToRad(23.4);
    this.earthMesh.receiveShadow = true;
    this.earthGroup.add(this.earthMesh);

    // Cloud sphere
    const cloudGeo = new THREE.SphereGeometry(this.earthOrbit.radius * 1.018, 36, 24);
    const cloudMat = new THREE.MeshLambertMaterial({
      map: clouds,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    this.earthClouds = new THREE.Mesh(cloudGeo, cloudMat);
    this.earthGroup.add(this.earthClouds);

    // Atmospheric Rayleigh blue rim
    const atmoGeo = new THREE.SphereGeometry(this.earthOrbit.radius * 1.075, 32, 20);
    const atmoMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.earthGroup.add(new THREE.Mesh(atmoGeo, atmoMat));

    this.group.add(this.earthGroup);
  }

  buildMars() {
    const { map, bumpMap } = createMarsTextures();
    this.marsGroup = new THREE.Group();

    const geo = new THREE.SphereGeometry(this.marsOrbit.radius, 40, 28);
    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.04,
      roughness: 0.86,
      metalness: 0.04
    });
    this.marsMesh = new THREE.Mesh(geo, mat);
    this.marsMesh.rotation.z = THREE.MathUtils.degToRad(25.2);
    this.marsMesh.receiveShadow = true;
    this.marsGroup.add(this.marsMesh);

    // Thin dusty salmon CO2 atmosphere rim
    const atmoGeo = new THREE.SphereGeometry(this.marsOrbit.radius * 1.065, 32, 20);
    const atmoMat = new THREE.MeshBasicMaterial({
      color: 0xe87a48,
      transparent: true,
      opacity: 0.14,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.marsGroup.add(new THREE.Mesh(atmoGeo, atmoMat));

    // Surface ISRU Base (Sabatier tanks, habitat dome & solar array on Mars equator)
    this.marsBase = new THREE.Group();
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.3 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    this.marsBase.add(dome);

    const tankGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.11, 10);
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.65, roughness: 0.25 });
    for (let i = -1; i <= 1; i++) {
      const tank = new THREE.Mesh(tankGeo, tankMat);
      tank.position.set(0.11, 0.05, i * 0.055);
      this.marsBase.add(tank);
    }

    const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, metalness: 0.5, roughness: 0.2 });
    const solar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.09), solarMat);
    solar.position.set(-0.12, 0.015, 0.04);
    this.marsBase.add(solar);

    // Place base on Mars surface along +X local normal (tilted slightly upward)
    this.marsBase.position.set(0, this.marsOrbit.radius * 0.995, 0);
    this.marsGroup.add(this.marsBase);

    this.group.add(this.marsGroup);
  }

  keplerPoint(orbit, theta, target = new THREE.Vector3()) {
    const { a, e } = orbit;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(theta));
    target.set(Math.cos(theta) * r, 0, -Math.sin(theta) * r);
    return target;
  }

  buildOrbitLines() {
    const makeEllipseLine = (orbit, color, opacity) => {
      const pts = [];
      const segs = 160;
      for (let i = 0; i <= segs; i++) {
        const th = (i / segs) * Math.PI * 2;
        pts.push(this.keplerPoint(orbit, th, new THREE.Vector3()));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      return new THREE.Line(geo, mat);
    };

    this.earthOrbitLine = makeEllipseLine(this.earthOrbit, 0x38bdf8, 0.34);
    this.marsOrbitLine = makeEllipseLine(this.marsOrbit, 0xe06336, 0.36);
    this.group.add(this.earthOrbitLine, this.marsOrbitLine);

    // Dynamic Hohmann Transfer trajectory arc (updated cleanly if launch window changes)
    const transferPts = [];
    const rPeri = this.earthOrbit.a * (1 - this.earthOrbit.e);
    const rApo = this.marsOrbit.a; // Intercept near theta = PI
    const aTrans = (rPeri + rApo) * 0.5;
    const eTrans = (rApo - rPeri) / (rApo + rPeri);
    this.transferOrbit = { a: aTrans, e: eTrans };

    for (let i = 0; i <= 96; i++) {
      const th = (i / 96) * Math.PI;
      transferPts.push(this.keplerPoint(this.transferOrbit, th, new THREE.Vector3()));
    }
    const transGeo = new THREE.BufferGeometry().setFromPoints(transferPts);
    const transMat = new THREE.LineDashedMaterial({
      color: 0xf59e0b,
      dashSize: 1.4,
      gapSize: 0.9,
      transparent: true,
      opacity: 0.58
    });
    this.transferLine = new THREE.Line(transGeo, transMat);
    this.transferLine.computeLineDistances();
    this.group.add(this.transferLine);
  }

  getEarthPosition(missionDays, windowIndex = 0, out = new THREE.Vector3()) {
    const windowOffset = windowIndex * 0.42;
    const theta = this.earthTheta0 + windowOffset + (missionDays / this.earthOrbit.periodDays) * Math.PI * 2;
    return this.keplerPoint(this.earthOrbit, theta, out);
  }

  getMarsPosition(missionDays, windowIndex = 0, out = new THREE.Vector3()) {
    const windowOffset = windowIndex * 0.42;
    const theta = this.marsTheta0 + windowOffset + (missionDays / this.marsOrbit.periodDays) * Math.PI * 2;
    return this.keplerPoint(this.marsOrbit, theta, out);
  }

  update(snapshot, realDt) {
    const { missionDays, settings } = snapshot;
    const wIdx = settings.windowIndex || 0;

    this.getEarthPosition(missionDays, wIdx, this.earthPos);
    this.getMarsPosition(missionDays, wIdx, this.marsPos);

    this.earthGroup.position.copy(this.earthPos);
    this.marsGroup.position.copy(this.marsPos);

    // Rotate transfer arc to match launch window orientation
    this.transferLine.rotation.y = wIdx * 0.42;

    // Spin planets visually (clamped so high time-warp doesn't cause strobing)
    const spinRate = Math.min(3.2, 0.22 + Math.log10(1 + snapshot.warp) * 0.45);
    this.earthMesh.rotation.y += realDt * spinRate;
    this.earthClouds.rotation.y += realDt * spinRate * 1.18;

    // Keep Mars rotation steady during EDL & Surface Ops so landed Starship stays locked to Arcadia Base
    if (snapshot.phase.index === 3 || snapshot.phase.index === 4) {
      this.marsMesh.rotation.y += realDt * 0.04;
    } else {
      this.marsMesh.rotation.y += realDt * spinRate * 0.95;
    }

    // Aim directional light from Sun toward active region
    this.dirLight.position.set(0, 6, 0);
  }
}
