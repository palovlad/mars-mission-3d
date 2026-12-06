import * as THREE from 'three';
import { VEHICLE, clamp } from '../sim/constants.js';

/**
 * Full-scale (121 m, Ø 9 m) procedural Starship Block 2 + Super Heavy (Stage 0) + Orbital Tanker.
 * Adapted from palovlad/studious-doodle/src/gfx/rocket.ts.
 */

function nozzleGeometry(exitR, throatR, length) {
  const pts = [];
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const r = throatR + (exitR - throatR) * Math.pow(t, 0.72);
    pts.push(new THREE.Vector2(r, length * (1 - t)));
  }
  return new THREE.LatheGeometry(pts, 18);
}

function makeSteelTexture(labelText) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#d4dce3';
  g.fillRect(0, 0, c.width, c.height);

  // Horizontal stainless steel ring weld seams
  g.fillStyle = 'rgba(30, 40, 52, 0.14)';
  for (let y = 32; y < c.height; y += 38) {
    g.fillRect(0, y, c.width, 2);
  }
  // Subtle alternating steel sheen bands
  for (let i = 0; i < 24; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    g.fillRect(0, i * 42, c.width, 42);
  }

  // Faint methane/re-entry soot near aft skirt
  const grd = g.createLinearGradient(0, c.height, 0, c.height - 260);
  grd.addColorStop(0, 'rgba(22, 24, 28, 0.45)');
  grd.addColorStop(1, 'rgba(22, 24, 28, 0)');
  g.fillStyle = grd;
  g.fillRect(0, c.height - 260, c.width, 260);

  if (labelText) {
    g.save();
    g.translate(c.width * 0.76, c.height * 0.45);
    g.rotate(-Math.PI / 2);
    g.fillStyle = '#1e293b';
    g.font = 'bold 52px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(labelText, 0, 0);
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHexTileTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#14171c';
  g.fillRect(0, 0, 256, 512);
  g.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  g.lineWidth = 1;
  const s = 12;
  for (let y = 0; y < 512; y += s) {
    for (let x = 0; x < 256; x += s) {
      g.strokeRect(x + ((y / s) % 2 ? s * 0.5 : 0), y, s, s);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGridFin() {
  const fin = new THREE.Group();
  const w = 3.2;
  const h = 3.8;
  const bar = 0.16;
  const depth = 0.45;
  const tiMat = new THREE.MeshStandardMaterial({ color: 0x6c727a, roughness: 0.42, metalness: 0.85 });

  for (const [x, y, sw, sh] of [
    [0, h / 2, w, bar],
    [0, -h / 2, w, bar],
    [-w / 2, 0, bar, h],
    [w / 2, 0, bar, h]
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, depth), tiMat);
    m.position.set(x, y, 0);
    fin.add(m);
  }
  for (let i = -3; i <= 3; i++) {
    const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.6, depth * 0.85), tiMat);
    d1.position.x = i * 0.42;
    d1.rotation.z = Math.PI / 5;
    const d2 = d1.clone();
    d2.rotation.z = -Math.PI / 5;
    fin.add(d1, d2);
  }
  return fin;
}

function makeLandingLeg() {
  const leg = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.6, metalness: 0.4 });
  const strut = new THREE.Mesh(new THREE.BoxGeometry(0.85, 8.2, 0.65), mat);
  strut.position.y = -4.1;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.4, 12), mat);
  pad.position.y = -8.2;
  leg.add(strut, pad);
  return leg;
}

export class StarshipMesh {
  constructor(scene) {
    this.scene = scene;

    this.materials = {
      steelShip: new THREE.MeshStandardMaterial({
        map: makeSteelTexture('STARSHIP'),
        metalness: 0.82,
        roughness: 0.28
      }),
      steelBooster: new THREE.MeshStandardMaterial({
        map: makeSteelTexture('SUPER HEAVY'),
        metalness: 0.80,
        roughness: 0.30
      }),
      heatshield: new THREE.MeshStandardMaterial({
        map: makeHexTileTexture(),
        metalness: 0.25,
        roughness: 0.82
      }),
      darkMetal: new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.65, roughness: 0.45 }),
      nozzle: new THREE.MeshStandardMaterial({
        color: 0x3b3532,
        metalness: 0.88,
        roughness: 0.32,
        side: THREE.DoubleSide
      }),
      charred: new THREE.MeshStandardMaterial({
        color: 0x291a14,
        metalness: 0.18,
        roughness: 0.92,
        emissive: 0x3a0b02,
        emissiveIntensity: 0.35
      }),
      frost: new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.9,
        metalness: 0.05,
        transparent: true,
        opacity: 0.0
      }),
      plasma: new THREE.MeshBasicMaterial({
        color: 0xff6b2b,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    };

    this.shipNozzles = [];
    this.shipGlows = [];
    this.shipFlaps = [];
    this.shipLegs = [];
    this.shipHullMeshes = [];

    this.boosterNozzles = [];
    this.boosterGlows = [];
    this.boosterGridFins = [];

    this.shipGroup = this.buildStarship(true);
    this.boosterGroup = this.buildSuperHeavy();
    this.tankerGroup = this.buildStarship(false);
    this.tankerGroup.visible = false;

    // Mars crash scorch crater
    this.wreckCrater = this.buildCrater();
    this.wreckCrater.visible = false;

    // LEO orbital refueling umbilical glow collar
    this.umbilicalMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0
    });
    this.umbilicalRing = new THREE.Mesh(new THREE.TorusGeometry(4.7, 0.55, 10, 28), this.umbilicalMat);
    this.umbilicalRing.rotation.x = Math.PI / 2;
    this.shipGroup.add(this.umbilicalRing);

    scene.add(this.shipGroup, this.boosterGroup, this.tankerGroup, this.wreckCrater);
  }

  buildStarship(isPrimary) {
    const g = new THREE.Group();
    const R = VEHICLE.starship.radius; // 4.5 m
    const steelMat = isPrimary ? this.materials.steelShip : this.materials.steelShip.clone();

    // Cylindrical main body (y = 2.5 to 32 m)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 29.5, 36, 1), steelMat);
    body.position.y = 17.25;
    body.castShadow = body.receiveShadow = true;
    g.add(body);

    // Windward TPS black ceramic heatshield (+X side when pitched horizontally for belly-flop!)
    // Placed on +Z or -X? When pitch=0 (horizontal pointing +X east), local -Y points down to ground if rotated -90 deg around Z!
    // Wait: local +Y is nose! In 2D plane (x=east, y=up), pitch=PI/2 => quaternion.z = 0 (+Y points +Y up).
    // pitch=0 => quaternion.z = -PI/2 (+Y points +X east, local +X points -Y DOWN toward planet!).
    // Therefore windward belly facing planet/relative airflow during pitch ~ 0..20 deg is LOCAL +X!
    const tpsCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.08, R + 0.08, 29.4, 20, 1, true, Math.PI * 0.06, Math.PI * 0.88),
      this.materials.heatshield
    );
    tpsCyl.position.y = 17.25;
    g.add(tpsCyl);

    // Tangent ogive nosecone (y = 32 to 50 m)
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const r = R * Math.cos(t * Math.PI * 0.5);
      pts.push(new THREE.Vector2(Math.max(0.08, r), 32 + t * 18));
    }
    const nose = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), steelMat);
    nose.castShadow = true;
    g.add(nose);

    // TPS Nosecone shield
    const tpsNose = new THREE.Mesh(
      new THREE.LatheGeometry(pts, 20, Math.PI * 0.06, Math.PI * 0.88),
      this.materials.heatshield
    );
    tpsNose.scale.set(1.02, 1.0, 1.02);
    g.add(tpsNose);

    // Aft skirt covering engines (y = 0 to 2.5 m)
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.01, 2.5, 36, 1, true), steelMat);
    skirt.position.y = 1.25;
    g.add(skirt);

    // Cryogenic LOX/CH4 frost band (visible on pad / Mars ISRU refueling)
    const frostCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.14, R + 0.14, 24, 28, 1),
      isPrimary ? this.materials.frost : this.materials.frost.clone()
    );
    frostCyl.position.y = 15;
    g.add(frostCyl);

    // Chopstick lifting pins at y = 38 m
    const pinGeo = new THREE.CylinderGeometry(0.4, 0.4, 1.2, 8);
    pinGeo.rotateX(Math.PI / 2);
    for (const zSign of [-1, 1]) {
      const pin = new THREE.Mesh(pinGeo, this.materials.darkMetal);
      pin.position.set(0, 38, zSign * (R + 0.45));
      g.add(pin);
    }

    // 4 Aerodynamic Flaps (on +/- Z lateral sides of vehicle so they flare during belly-flop)
    const aftFlapGeo = new THREE.BoxGeometry(0.4, 8.8, 3.6);
    aftFlapGeo.translate(0, 0, 1.8);
    const fwdFlapGeo = new THREE.BoxGeometry(0.35, 5.4, 2.5);
    fwdFlapGeo.translate(0, 0, 1.25);

    const addFlap = (geo, zSign, yPos) => {
      const hinge = new THREE.Group();
      hinge.position.set(0, yPos, zSign * (R - 0.1));
      const mesh = new THREE.Mesh(geo, this.materials.heatshield);
      if (zSign < 0) mesh.scale.z = -1;
      mesh.castShadow = true;
      hinge.add(mesh);
      g.add(hinge);
      if (isPrimary) this.shipFlaps.push({ hinge, zSign });
    };
    addFlap(aftFlapGeo, 1, 7.2);
    addFlap(aftFlapGeo, -1, 7.2);
    addFlap(fwdFlapGeo, 1, 38.5);
    addFlap(fwdFlapGeo, -1, 38.5);

    // 6 Deployable Mars Landing Legs inside aft skirt
    if (isPrimary) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const pivot = new THREE.Group();
        pivot.position.set(Math.cos(a) * (R - 0.25), 5.0, Math.sin(a) * (R - 0.25));
        pivot.rotation.y = -a + Math.PI / 2;
        const leg = makeLandingLeg();
        pivot.add(leg);
        g.add(pivot);
        this.shipLegs.push(pivot);
      }
    }

    // 6 Raptor Nozzles (3 Sea-Level center + 3 large RVac outer)
    const slGeo = nozzleGeometry(0.68, 0.24, 1.8);
    const rvacGeo = nozzleGeometry(1.22, 0.34, 2.8);
    for (let i = 0; i < 3; i++) {
      const aSl = (i / 3) * Math.PI * 2;
      const sx = Math.cos(aSl) * 1.15;
      const sz = Math.sin(aSl) * 1.15;
      const nSl = new THREE.Mesh(slGeo, this.materials.nozzle);
      nSl.position.set(sx, 0.2, sz);
      g.add(nSl);

      const aVac = aSl + Math.PI / 3;
      const vx = Math.cos(aVac) * 2.55;
      const vz = Math.sin(aVac) * 2.55;
      const nVac = new THREE.Mesh(rvacGeo, this.materials.nozzle);
      nVac.position.set(vx, -0.3, vz);
      g.add(nVac);

      if (isPrimary) {
        const glowMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd });
        const gSl = new THREE.Mesh(new THREE.CircleGeometry(0.62, 16), glowMat);
        gSl.rotation.x = Math.PI / 2;
        gSl.position.set(sx, 0.25, sz);
        gSl.visible = false;
        g.add(gSl);

        const gVac = new THREE.Mesh(new THREE.CircleGeometry(1.12, 16), glowMat);
        gVac.rotation.x = Math.PI / 2;
        gVac.position.set(vx, -0.25, vz);
        gVac.visible = false;
        g.add(gVac);

        this.shipNozzles.push({ pos: new THREE.Vector3(sx, 0.1, sz), radius: 0.68, isSL: true });
        this.shipNozzles.push({ pos: new THREE.Vector3(vx, -0.35, vz), radius: 1.22, isSL: false });
        this.shipGlows.push({ mesh: gSl, isSL: true }, { mesh: gVac, isSL: false });
      }
    }

    if (isPrimary) {
      this.shipHullMeshes = [body, nose, skirt];
      this.shipFrostMat = frostCyl.material;

      // Windward bow-shock plasma envelope (+X windward belly side)
      const pGeo = new THREE.SphereGeometry(7.2, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
      this.plasmaMesh = new THREE.Mesh(pGeo, this.materials.plasma);
      this.plasmaMesh.scale.set(0.85, 3.8, 1.15);
      this.plasmaMesh.rotation.z = -Math.PI * 0.5;
      this.plasmaMesh.position.set(2.5, 22, 0);
      g.add(this.plasmaMesh);
    }

    return g;
  }

  buildSuperHeavy() {
    const b = new THREE.Group();
    const R = VEHICLE.superHeavy.radius; // 4.5 m
    const H = VEHICLE.superHeavy.height; // 71 m

    // Main stainless steel tank section (y = 2 to 68 m)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 66, 36, 1), this.materials.steelBooster);
    body.position.y = 35;
    body.castShadow = body.receiveShadow = true;
    b.add(body);

    // Hot-staging vented interstage (y = 68 to 71 m)
    const inter = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.04, R + 0.04, 3.0, 32), this.materials.darkMetal);
    inter.position.y = 69.5;
    b.add(inter);

    // Chopstick lifting pins at y = 66 m
    const pinGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.4, 8);
    pinGeo.rotateX(Math.PI / 2);
    for (const zSign of [-1, 1]) {
      const pin = new THREE.Mesh(pinGeo, this.materials.darkMetal);
      pin.position.set(0, 66, zSign * (R + 0.5));
      b.add(pin);
    }

    // 4 Titanium Grid Fins near top (y = 66.5 m)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(a) * (R + 0.2), 66.5, Math.sin(a) * (R + 0.2));
      pivot.rotation.y = -a + Math.PI / 2;
      const hinge = new THREE.Group();
      const fin = makeGridFin();
      fin.position.set(0, -1.9, 0.2);
      hinge.add(fin);
      pivot.add(hinge);
      b.add(pivot);
      this.boosterGridFins.push(hinge);
    }

    // Engine thermal shield base
    const heatBase = new THREE.Mesh(new THREE.CircleGeometry(R * 0.99, 32), this.materials.darkMetal);
    heatBase.rotation.x = Math.PI / 2;
    heatBase.position.y = 2.0;
    b.add(heatBase);

    // 33 Raptor Nozzles (3 center + 10 middle ring + 20 outer ring)
    const nozzleGeo = nozzleGeometry(0.65, 0.22, 1.9);
    const coords = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      coords.push([Math.cos(a) * 0.95, Math.sin(a) * 0.95]);
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      coords.push([Math.cos(a) * 2.2, Math.sin(a) * 2.2]);
    }
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      coords.push([Math.cos(a) * 3.65, Math.sin(a) * 3.65]);
    }

    const glowMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd });
    for (const [x, z] of coords) {
      const noz = new THREE.Mesh(nozzleGeo, this.materials.nozzle);
      noz.position.set(x, 0.1, z);
      b.add(noz);

      const gl = new THREE.Mesh(new THREE.CircleGeometry(0.58, 12), glowMat);
      gl.rotation.x = Math.PI / 2;
      gl.position.set(x, 0.15, z);
      gl.visible = false;
      b.add(gl);

      this.boosterNozzles.push(new THREE.Vector3(x, 0.05, z));
      this.boosterGlows.push(gl);
    }

    return b;
  }

  buildCrater() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4, 38, 24),
      new THREE.MeshBasicMaterial({ color: 0x1a0c08, side: THREE.DoubleSide, transparent: true, opacity: 0.88 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.2;
    g.add(ring);

    const shardGeo = new THREE.BoxGeometry(6, 2, 4);
    for (let i = 0; i < 6; i++) {
      const shard = new THREE.Mesh(shardGeo, this.materials.charred);
      const a = (i / 6) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 18, 1.2, Math.sin(a) * 18);
      shard.rotation.set(i * 0.6, a, i * 0.4);
      g.add(shard);
    }
    return g;
  }

  setPitchQuaternion(group, pitchRad) {
    // pitch = PI/2 -> upright (+Y); pitch = 0 -> horizontal (+X east)
    group.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), pitchRad - Math.PI / 2);
  }

  update(snapshot, originSim, timeSec) {
    const { regime, ship, booster, tanker, phase } = snapshot;

    this.wreckCrater.visible = false;
    this.tankerGroup.visible = false;
    this.umbilicalMat.opacity = 0;
    for (const m of this.shipHullMeshes) {
      m.material = ship.wrecked ? this.materials.charred : this.materials.steelShip;
    }

    if (regime === 'helio') {
      // Deep space 1:1 Starship at (0, 0, 0) floating origin
      this.shipGroup.visible = true;
      this.boosterGroup.visible = false;
      this.shipGroup.position.set(0, -25, 0);
      this.shipGroup.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI * 0.48);
      if (snapshot.settings.spinGravity) {
        this.shipGroup.rotateY(timeSec * 0.65);
      }
      this.shipFrostMat.opacity = 0.05;
      this.materials.plasma.opacity = 0;
      for (const g of this.shipGlows) g.mesh.visible = false;
      return;
    }

    // ==================== SHIP PLACEMENT ====================
    this.shipGroup.visible = true;
    let shipWorldX = ship.x - originSim.x;
    let shipWorldY = ship.y - originSim.y;

    // Stacked atop 71m Super Heavy during Stage 1!
    if (booster.attached) {
      const dirX = Math.cos(ship.pitch);
      const dirY = Math.sin(ship.pitch);
      shipWorldX += dirX * VEHICLE.superHeavy.height;
      shipWorldY += dirY * VEHICLE.superHeavy.height;
    }

    // Align Phase 6c Earth Return Starship catch pins (y=38m) into Mechazilla Chopsticks (y=108m) at alt=92m
    if (phase.index === 5 && snapshot.localT > 0.64 && ship.alt <= 280) {
      const pinBlend = clamp(1 - (ship.alt - 92) / 180, 0, 1);
      shipWorldY -= pinBlend * 22;
    }

    this.shipGroup.position.set(shipWorldX, shipWorldY, 0);
    if (ship.wrecked) {
      // Tilted broken Starship hulk lying in crater directly under camera focus
      const wreckY = snapshot.body.R - originSim.y + 4.5;
      this.shipGroup.position.set(shipWorldX, wreckY, 0);
      this.shipGroup.quaternion.setFromEuler(new THREE.Euler(0.3, 0.5, -1.22));
      this.wreckCrater.visible = true;
      this.wreckCrater.position.set(shipWorldX, snapshot.body.R - originSim.y, 0);
    } else {
      this.setPitchQuaternion(this.shipGroup, ship.pitch);
    }

    // Actuating flaps, landing legs, frost & plasma
    const flapDeg = ship.flapAngle || 0;
    for (const f of this.shipFlaps) {
      f.hinge.rotation.x = f.zSign * -flapDeg;
    }
    const legAngle = ship.legsDeployed ? 1.85 : 0.0;
    for (const l of this.shipLegs) {
      l.rotation.x = legAngle;
    }
    this.shipFrostMat.opacity = (ship.frostLevel || 0) * 0.42;
    this.materials.plasma.opacity = (ship.plasmaLevel || 0) * 0.78;

    // Ship nozzle glows
    const shipBurn = ship.enginesOn && ship.throttle > 0.02;
    const shipCount = ship.activeEngines || 0;
    for (const g of this.shipGlows) {
      g.mesh.visible = shipBurn && (shipCount >= 6 || g.isSL);
    }

    // ==================== SUPER HEAVY BOOSTER ====================
    if (phase.index === 0 && (booster.attached || booster.sepDist < 400_000 || booster.phase === 'CAUGHT' || booster.phase === 'LANDING_BURN' || booster.phase === 'DESCENT')) {
      this.boosterGroup.visible = true;
      let bx = booster.x - originSim.x;
      let by = booster.y - originSim.y;

      // Align Booster catch pins (y=66m) into Mechazilla Chopsticks (y=108m) when altGround approaches 92m
      if (!booster.attached && booster.alt <= 280) {
        const pinBlend = clamp(1 - (booster.alt - VEHICLE.starbase.catchHeight) / 180, 0, 1);
        by -= pinBlend * 50;
      }

      this.boosterGroup.position.set(bx, by, 0);
      this.setPitchQuaternion(this.boosterGroup, booster.pitch);

      const finRot = booster.gridFinsDeployed ? Math.PI * 0.5 : 0;
      for (const gf of this.boosterGridFins) {
        gf.rotation.x = finRot;
      }

      const bEngines = booster.engines || 0;
      const bLit = booster.throttle > 0.02 && bEngines > 0;
      for (let i = 0; i < this.boosterGlows.length; i++) {
        this.boosterGlows[i].visible = bLit && i < bEngines;
      }
    } else {
      this.boosterGroup.visible = false;
    }

    // ==================== ORBITAL TANKER (LEO) ====================
    if (tanker && tanker.active) {
      this.tankerGroup.visible = true;
      const dirX = Math.cos(ship.pitch);
      const dirY = Math.sin(ship.pitch);
      // Aft-to-aft docking: Tanker sits behind Ship aft skirt (y=0) facing opposite (-dir)
      const dist = tanker.offsetM;
      this.tankerGroup.position.set(shipWorldX - dirX * dist, shipWorldY - dirY * dist, 0);
      this.setPitchQuaternion(this.tankerGroup, ship.pitch + Math.PI);
      if (tanker.docked) {
        this.umbilicalMat.opacity = 0.65 + 0.3 * Math.sin(timeSec * 8);
      }
    }
  }

  getShipEmitters(snapshot) {
    const s = snapshot.ship;
    if (!s.enginesOn || s.throttle <= 0.02 || s.wrecked) return [];
    this.shipGroup.updateWorldMatrix(true, false);
    const dir = new THREE.Vector3(0, -1, 0)
      .applyQuaternion(this.shipGroup.quaternion)
      .normalize();
    const vel = new THREE.Vector3(s.vx, s.vy, 0);
    const emitters = [];
    const maxCount = s.activeEngines >= 6 ? this.shipNozzles.length : 3;
    for (let i = 0; i < this.shipNozzles.length; i++) {
      const noz = this.shipNozzles[i];
      if (s.activeEngines < 6 && !noz.isSL) continue;
      if (emitters.length >= maxCount) break;
      emitters.push({
        position: noz.pos.clone().applyMatrix4(this.shipGroup.matrixWorld),
        direction: dir,
        velocity: vel,
        intensity: s.throttle,
        radius: noz.radius
      });
    }
    return emitters;
  }

  getBoosterEmitters(snapshot) {
    const b = snapshot.booster;
    if (!this.boosterGroup.visible || b.throttle <= 0.02 || (b.engines || 0) <= 0) return [];
    this.boosterGroup.updateWorldMatrix(true, false);
    const dir = new THREE.Vector3(0, -1, 0)
      .applyQuaternion(this.boosterGroup.quaternion)
      .normalize();
    const vel = new THREE.Vector3(b.vx || 0, b.vy || 0, 0);
    const count = b.engines || 0;
    const step = Math.max(1, Math.floor(count / 9));
    const emitters = [];
    for (let i = 0; i < count; i += step) {
      emitters.push({
        position: this.boosterNozzles[i].clone().applyMatrix4(this.boosterGroup.matrixWorld),
        direction: dir,
        velocity: vel,
        intensity: b.throttle,
        radius: 0.72
      });
    }
    return emitters;
  }
}
