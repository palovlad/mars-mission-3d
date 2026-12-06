import * as THREE from 'three';

/**
 * StarshipMesh — low-poly (~620 tris) procedural SpaceX Starship + Super Heavy (Stage 0) + Orbital Tanker.
 * Handles full 6-phase spatial choreography AND visible 3D fail states (burnup, skip-out, Mars wreck, dry orbit).
 */
export class StarshipMesh {
  constructor(scene, solarSystem) {
    this.scene = scene;
    this.solar = solarSystem;

    this.root = new THREE.Group();
    scene.add(this.root);

    this.shipWorldPos = new THREE.Vector3();
    this.exhaustDir = new THREE.Vector3(0, -1, 0);
    this.exhaustOrigin = new THREE.Vector3();
    this.activePlasmaLevel = 0; // 0..1
    this.activeDustLevel = 0;   // 0..1
    this.activeSmokeLevel = 0;  // 0..1

    this.materials = {
      steel: new THREE.MeshStandardMaterial({
        color: 0xd8e0e8,
        metalness: 0.78,
        roughness: 0.26
      }),
      heatshield: new THREE.MeshStandardMaterial({
        color: 0x181c22,
        metalness: 0.22,
        roughness: 0.82
      }),
      charred: new THREE.MeshStandardMaterial({
        color: 0x2b1d19,
        metalness: 0.15,
        roughness: 0.92,
        emissive: 0x3a0d04,
        emissiveIntensity: 0.35
      }),
      nozzle: new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.65,
        roughness: 0.4,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.0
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

    this.shipGroup = this.createShipUnit(true);
    this.boosterGroup = this.createSuperHeavyBooster();
    this.tankerGroup = this.createShipUnit(false);
    this.tankerGroup.visible = false;

    // Crater & debris ring for Mars crash fail-state
    this.wreckCrater = this.createWreckCrater();
    this.wreckCrater.visible = false;
    this.scene.add(this.wreckCrater);

    // Cryogenic umbilical glow ring for LEO orbital refueling
    const umbGeo = new THREE.TorusGeometry(0.125, 0.018, 8, 20);
    this.umbilicalMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0
    });
    this.umbilicalRing = new THREE.Mesh(umbGeo, this.umbilicalMat);
    this.umbilicalRing.rotation.x = Math.PI / 2;
    this.umbilicalRing.position.y = -0.32;
    this.shipGroup.add(this.umbilicalRing);

    this.root.add(this.shipGroup);
    this.root.add(this.boosterGroup);
    this.scene.add(this.tankerGroup);

    // Overall visual scale so Starship is clearly visible near planets and in cruise
    this.baseScale = 0.85;
    this.root.scale.setScalar(this.baseScale);
    this.tankerGroup.scale.setScalar(this.baseScale);
  }

  createShipUnit(isPrimary) {
    const g = new THREE.Group();

    // Cylindrical hull (y from -0.31 to +0.31)
    const bodyGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.62, 16, 1);
    const bodyMesh = new THREE.Mesh(bodyGeo, isPrimary ? this.materials.steel : this.materials.steel.clone());
    bodyMesh.castShadow = true;
    g.add(bodyMesh);

    // Windward TPS black ceramic tiles (+Z windward side)
    const tpsGeo = new THREE.CylinderGeometry(0.113, 0.113, 0.615, 10, 1, true, -Math.PI * 0.44, Math.PI * 0.88);
    const tpsMesh = new THREE.Mesh(tpsGeo, this.materials.heatshield);
    g.add(tpsMesh);

    // Tangent ogive nosecone (y from +0.31 to +0.66)
    const pts = [];
    const steps = 7;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = 0.11 * Math.cos(t * Math.PI * 0.5);
      const y = 0.31 + t * 0.35;
      pts.push(new THREE.Vector2(Math.max(0.002, r), y));
    }
    const noseGeo = new THREE.LatheGeometry(pts, 16);
    const noseMesh = new THREE.Mesh(noseGeo, isPrimary ? this.materials.steel : this.materials.steel.clone());
    g.add(noseMesh);

    // 4 aerodynamic flaps (2 aft + 2 fwd) on hinges so they animate during belly-flop
    const flaps = [];
    const aftShapeGeo = new THREE.BoxGeometry(0.11, 0.20, 0.016);
    aftShapeGeo.translate(0.055, 0, 0);
    const fwdShapeGeo = new THREE.BoxGeometry(0.075, 0.13, 0.014);
    fwdShapeGeo.translate(0.038, 0, 0);

    const makeFlap = (geo, xSign, yPos) => {
      const pivot = new THREE.Group();
      pivot.position.set(xSign * 0.102, yPos, 0);
      const mesh = new THREE.Mesh(geo, this.materials.heatshield);
      if (xSign < 0) {
        mesh.scale.x = -1;
      }
      pivot.add(mesh);
      g.add(pivot);
      flaps.push({ pivot, xSign });
    };

    makeFlap(aftShapeGeo, 1, -0.19);
    makeFlap(aftShapeGeo, -1, -0.19);
    makeFlap(fwdShapeGeo, 1, 0.41);
    makeFlap(fwdShapeGeo, -1, 0.41);

    // 6 Raptor engine nozzles (3 sea-level center + 3 RVac outer)
    const nozzleGroup = new THREE.Group();
    const rvacGeo = new THREE.ConeGeometry(0.034, 0.08, 8, 1, true);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const rad = i % 2 === 0 ? 0.062 : 0.028;
      const noz = new THREE.Mesh(rvacGeo, isPrimary ? this.materials.nozzle : this.materials.heatshield);
      noz.rotation.x = Math.PI;
      noz.position.set(Math.cos(ang) * rad, -0.33, Math.sin(ang) * rad);
      nozzleGroup.add(noz);
    }
    g.add(nozzleGroup);

    if (isPrimary) {
      this.hullMeshes = [bodyMesh, noseMesh];
      this.flaps = flaps;

      // Re-entry plasma bow-shock envelope on windward (+Z) side
      const plasmaGeo = new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
      this.plasmaMesh = new THREE.Mesh(plasmaGeo, this.materials.plasma);
      this.plasmaMesh.scale.set(0.9, 0.7, 2.3);
      this.plasmaMesh.rotation.x = Math.PI * 0.5;
      this.plasmaMesh.position.set(0, 0.12, 0.11);
      g.add(this.plasmaMesh);
    }

    return g;
  }

  createSuperHeavyBooster() {
    const b = new THREE.Group();
    // Positioned below Starship aft (-0.31 down to -1.16)
    const cylGeo = new THREE.CylinderGeometry(0.112, 0.112, 0.84, 16, 1);
    const cyl = new THREE.Mesh(cylGeo, this.materials.steel);
    cyl.position.y = -0.74;
    b.add(cyl);

    // Hot-staging vented interstage ring
    const ringGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.055, 16);
    const ring = new THREE.Mesh(ringGeo, this.materials.heatshield);
    ring.position.y = -0.34;
    b.add(ring);

    // 4 Titanium Grid Fins
    const finGeo = new THREE.BoxGeometry(0.08, 0.014, 0.065);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const fin = new THREE.Mesh(finGeo, this.materials.heatshield);
      fin.position.set(Math.cos(ang) * 0.14, -0.39, Math.sin(ang) * 0.14);
      fin.rotation.y = -ang;
      b.add(fin);
    }

    // 33x Raptor cluster base glow plate
    const plateGeo = new THREE.CircleGeometry(0.106, 16);
    this.boosterPlumePlateMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      side: THREE.DoubleSide
    });
    const plate = new THREE.Mesh(plateGeo, this.boosterPlumePlateMat);
    plate.rotation.x = Math.PI * 0.5;
    plate.position.y = -1.165;
    b.add(plate);

    return b;
  }

  createWreckCrater() {
    const g = new THREE.Group();
    const scorchGeo = new THREE.RingGeometry(0.04, 0.34, 20);
    const scorchMat = new THREE.MeshBasicMaterial({
      color: 0x1a0c08,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85
    });
    const scorch = new THREE.Mesh(scorchGeo, scorchMat);
    scorch.rotation.x = -Math.PI / 2;
    g.add(scorch);

    // Scattered metallic debris shards
    const shardGeo = new THREE.BoxGeometry(0.06, 0.02, 0.04);
    for (let i = 0; i < 5; i++) {
      const shard = new THREE.Mesh(shardGeo, this.materials.charred);
      const a = (i / 5) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 0.18, 0.02, Math.sin(a) * 0.18);
      shard.rotation.set(i * 0.7, a, i * 0.4);
      g.add(shard);
    }
    return g;
  }

  setHullCharred(isCharred) {
    const mat = isCharred ? this.materials.charred : this.materials.steel;
    for (const m of this.hullMeshes) {
      if (m.material !== mat) m.material = mat;
    }
  }

  setFlapAngle(foldRad) {
    for (const f of this.flaps) {
      f.pivot.rotation.y = f.xSign * foldRad;
    }
  }

  update(snapshot, timeSec) {
    const { phase, localT, burnIntensity, activeFail, settings } = snapshot;
    const earthPos = this.solar.earthPos;
    const marsPos = this.solar.marsPos;
    const rE = this.solar.earthOrbit.radius;
    const rM = this.solar.marsOrbit.radius;

    // Reset transient visual states
    this.boosterGroup.visible = false;
    this.boosterGroup.position.set(0, 0, 0);
    this.boosterGroup.rotation.set(0, 0, 0);
    this.tankerGroup.visible = false;
    this.wreckCrater.visible = false;
    this.umbilicalMat.opacity = 0;
    this.activePlasmaLevel = 0;
    this.activeDustLevel = 0;
    this.activeSmokeLevel = 0;
    this.setHullCharred(false);
    this.setFlapAngle(0);
    this.root.visible = true;
    this.root.scale.setScalar(this.baseScale);

    // Nozzle glow proportional to burn
    this.materials.nozzle.emissiveIntensity = burnIntensity * 2.2;

    const failCode = activeFail ? activeFail.code : null;
    const upY = new THREE.Vector3(0, 1, 0);
    let tailOffset = -0.34 * this.baseScale;

    if (phase.index === 0) {
      // ==================== PHASE 1: LAUNCH & ORBITAL REFUELING ====================
      const leoRadius = rE + 1.15;
      if (localT < 0.35) {
        // Ascent from Earth surface to LEO with Super Heavy Stage 0 attached
        const p = localT / 0.35;
        const ease = 1 - Math.pow(1 - p, 2.2);
        const alt = rE + 0.35 + ease * 0.8;
        const angle = p * 0.55;
        this.root.position.set(
          earthPos.x + Math.cos(angle) * alt,
          earthPos.y + Math.sin(angle * 0.7) * 0.4,
          earthPos.z - Math.sin(angle) * alt
        );
        // Pitch over gravity turn
        const tangent = new THREE.Vector3(-Math.sin(angle), 0.35 * (1 - p), -Math.cos(angle)).normalize();
        const radial = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle)).normalize();
        const dir = radial.lerp(tangent, ease * 0.85).normalize();
        this.root.quaternion.setFromUnitVectors(upY, dir);

        this.boosterGroup.visible = true;
        tailOffset = -1.18 * this.baseScale;
      } else if (localT < 0.52) {
        // Hot-staging separation: Starship enters LEO, Super Heavy flips & descends
        const sepP = (localT - 0.35) / 0.17;
        const angle = 0.55 + sepP * 0.35;
        this.root.position.set(
          earthPos.x + Math.cos(angle) * leoRadius,
          earthPos.y + 0.25,
          earthPos.z - Math.sin(angle) * leoRadius
        );
        const tangent = new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle)).normalize();
        this.root.quaternion.setFromUnitVectors(upY, tangent);

        this.boosterGroup.visible = true;
        this.boosterGroup.position.set(0, -sepP * 1.4, sepP * 0.45);
        this.boosterGroup.rotation.z = sepP * Math.PI * 0.85;
      } else {
        // LEO Orbital Refueling: Tanker docks aft-to-aft
        const refP = (localT - 0.52) / 0.48;
        const angle = 0.9 + refP * 1.4 + timeSec * 0.18;
        this.root.position.set(
          earthPos.x + Math.cos(angle) * leoRadius,
          earthPos.y + 0.25,
          earthPos.z - Math.sin(angle) * leoRadius
        );
        const tangent = new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle)).normalize();
        this.root.quaternion.setFromUnitVectors(upY, tangent);

        // Position Tanker aft-to-aft (approaches first 20%, docked 20%..92%, undocks 92%..100%)
        this.tankerGroup.visible = true;
        let gap = 0.64; // exact aft-to-aft contact distance in local ship units
        if (refP < 0.22) {
          gap = 0.64 + (1 - refP / 0.22) * 1.2;
        } else if (refP > 0.90) {
          gap = 0.64 + ((refP - 0.90) / 0.10) * 0.9;
        } else {
          this.umbilicalMat.opacity = 0.55 + 0.35 * Math.sin(timeSec * 8);
        }

        const shipDir = tangent.clone();
        this.tankerGroup.position
          .copy(this.root.position)
          .addScaledVector(shipDir, -gap * this.baseScale);
        // Flip Tanker 180 deg so tails touch
        this.tankerGroup.quaternion.setFromUnitVectors(upY, shipDir.clone().negate());
      }
    } else if (phase.index === 1) {
      // ==================== PHASE 2: TRANS-MARS INJECTION (TMI) ====================
      const rStart = rE + 1.15;
      const departDist = rStart + localT * localT * 6.5;
      const angle = 2.3 + localT * 0.9;
      const escapeVec = new THREE.Vector3(-Math.sin(angle), 0.06, -Math.cos(angle)).normalize();
      this.root.position
        .copy(earthPos)
        .addScaledVector(new THREE.Vector3(Math.cos(angle), 0.08, -Math.sin(angle)), departDist);
      this.root.quaternion.setFromUnitVectors(upY, escapeVec);
    } else if (phase.index === 2) {
      // ==================== PHASE 3: INTERPLANETARY CRUISE ====================
      const wOffset = (settings.windowIndex || 0) * 0.42;
      const th = wOffset + localT * Math.PI;
      const helioPos = this.solar.keplerPoint(this.solar.transferOrbit, th, new THREE.Vector3());

      // Smooth blend near endpoints so ship transitions seamlessly from Earth SOI to Mars SOI
      const blendIn = Math.min(1, localT / 0.12);
      const blendOut = Math.min(1, (1 - localT) / 0.12);
      if (blendIn < 1) {
        const nearEarth = earthPos.clone().add(new THREE.Vector3(0, 0.5, -rE - 2.2));
        helioPos.lerp(nearEarth, 1 - blendIn);
      } else if (blendOut < 1) {
        const nearMars = marsPos.clone().add(new THREE.Vector3(0, 0.4, rM + 2.4));
        helioPos.lerp(nearMars, 1 - blendOut);
      }

      this.root.position.copy(helioPos);

      // Tangent direction along Hohmann ellipse
      const nextPos = this.solar.keplerPoint(this.solar.transferOrbit, th + 0.03, new THREE.Vector3());
      const velDir = nextPos.sub(helioPos).normalize();
      if (velDir.lengthSq() < 0.001) velDir.set(-1, 0, 0);
      this.root.quaternion.setFromUnitVectors(upY, velDir);

      // Optional slow spin-gravity roll
      if (settings.spinGravity) {
        this.root.rotateOnAxis(upY, timeSec * 0.85);
      }
    } else if (phase.index === 3) {
      // ==================== PHASE 4: MARS CAPTURE & EDL ====================
      if (failCode === 'SHALLOW_SKIP') {
        // Bounces off upper Mars atmosphere into uncontrolled heliocentric escape
        const skipP = Math.max(0, (localT - 0.38) / 0.62);
        const grazeAngle = localT * 1.4;
        const alt = rM + 0.55 + skipP * skipP * 5.2;
        this.root.position.set(
          marsPos.x + Math.cos(grazeAngle) * alt,
          marsPos.y + 0.6 + skipP * 2.1,
          marsPos.z + Math.sin(grazeAngle) * alt
        );
        this.root.rotation.set(timeSec * 1.8, timeSec * 1.3, 0.9);
      } else if (failCode === 'STEEP_BURNUP') {
        // Burns up in intense plasma fireball & smoke in Mars atmosphere
        const burnP = Math.min(1, Math.max(0, (localT - 0.32) / 0.5));
        const alt = rM + (1 - burnP) * 0.9 + 0.06;
        this.root.position.set(marsPos.x + 0.2 * (1 - burnP), marsPos.y + alt, marsPos.z + 0.15);
        this.root.rotation.set(1.2 + burnP * 3.5, timeSec * 3.2, burnP * 2.4);
        this.setHullCharred(true);
        this.activePlasmaLevel = 1.0;
        this.activeSmokeLevel = 1.0;
        if (burnP > 0.85) {
          // Crashed charred hulk on surface
          this.placeMarsWreck(marsPos, rM);
        }
      } else if (localT < 0.68) {
        // Nominal Atmospheric Entry & 70-deg Belly-Flop Aero-braking
        const aeroP = localT / 0.68;
        const alt = rM + (1 - aeroP) * 1.65 + 0.38;
        const arc = (1 - aeroP) * 0.85;
        this.root.position.set(
          marsPos.x - Math.sin(arc) * alt * 0.45,
          marsPos.y + Math.cos(arc * 0.5) * alt,
          marsPos.z + Math.sin(arc) * 0.4
        );
        // Horizontal belly-flop attitude (nose pitched ~75 deg from vertical, heatshield facing down)
        this.root.rotation.set(Math.PI * 0.46, 0, Math.sin(timeSec * 3.0) * 0.06);
        this.setFlapAngle(0.62 + Math.sin(timeSec * 5.0) * 0.12);
        this.activePlasmaLevel = Math.sin(aeroP * Math.PI) * 0.95;
      } else if (failCode === 'LOW_THRUST_CRASH') {
        // Fails flip-and-burn due to low thrust (<65%) -> crashes into Mars regolith!
        this.placeMarsWreck(marsPos, rM);
      } else {
        // Nominal Flip-and-Burn vertical propulsive touchdown at Arcadia Base!
        const landP = (localT - 0.68) / 0.32;
        const ease = 1 - Math.pow(1 - landP, 2);
        const padSurfaceY = rM + 0.26;
        const yAlt = padSurfaceY + (1 - ease) * 0.52;
        this.root.position.set(marsPos.x + 0.16, marsPos.y + yAlt, marsPos.z - 0.08);

        // Rapid flip from horizontal (PI*0.46) to vertical upright (0)
        const flipFactor = Math.max(0, 1 - landP / 0.38);
        this.root.rotation.set(flipFactor * Math.PI * 0.46, 0, 0);
        this.setFlapAngle(flipFactor * 0.5);
        this.activeDustLevel = landP > 0.35 && landP < 0.97 ? 0.9 : 0.0;
      }
    } else if (phase.index === 4) {
      // ==================== PHASE 5: SURFACE OPS + SABATIER ISRU ====================
      if (failCode === 'STEEP_BURNUP' || failCode === 'LOW_THRUST_CRASH') {
        this.placeMarsWreck(marsPos, rM);
      } else if (failCode === 'SHALLOW_SKIP') {
        this.root.position.set(marsPos.x + 6.5, marsPos.y + 2.8, marsPos.z + 5.0);
        this.root.rotation.set(timeSec * 0.9, timeSec * 0.7, 0.5);
      } else {
        // Standing upright next to Arcadia Planitia ISRU Sabatier Base
        this.root.position.set(marsPos.x + 0.16, marsPos.y + rM + 0.26, marsPos.z - 0.08);
        this.root.rotation.set(0, 0, 0);
        this.activeDustLevel = 0.22; // Gentle ambient Martian dust wind
      }
    } else {
      // ==================== PHASE 6: RETURN & EARTH LANDING ====================
      if (failCode === 'STEEP_BURNUP' || failCode === 'LOW_THRUST_CRASH') {
        this.placeMarsWreck(marsPos, rM);
      } else if (failCode === 'SHALLOW_SKIP') {
        this.root.position.set(marsPos.x + 9.0, marsPos.y + 3.4, marsPos.z + 7.5);
        this.root.rotation.set(timeSec * 0.8, timeSec * 0.6, 0.5);
      } else if (failCode === 'NO_RETURN_FUEL') {
        // Stranded in eccentric drift orbit after exhausting return fuel due to overweight cargo
        const driftAngle = timeSec * 0.55;
        const driftR = rM + 2.4;
        this.root.position.set(
          marsPos.x + Math.cos(driftAngle) * driftR,
          marsPos.y + 0.45 * Math.sin(driftAngle * 2),
          marsPos.z + Math.sin(driftAngle) * driftR
        );
        // Tumbling powerless dead-stick attitude + dark sputtering smoke
        this.root.rotation.set(timeSec * 1.1, timeSec * 0.85, timeSec * 0.6);
        this.activeSmokeLevel = 0.45;
      } else if (localT < 0.22) {
        // Mars Ascent & TEI burn
        const ascP = localT / 0.22;
        const alt = rM + 0.26 + ascP * ascP * 3.2;
        const dir = new THREE.Vector3(ascP * 0.7, 1 - ascP * 0.45, -ascP * 0.5).normalize();
        this.root.position.set(
          marsPos.x + 0.16 + ascP * 1.8,
          marsPos.y + alt,
          marsPos.z - 0.08 - ascP * 1.4
        );
        this.root.quaternion.setFromUnitVectors(upY, dir);
      } else if (localT < 0.82) {
        // Return Interplanetary Cruise from Mars Pos to Earth Pos
        const retP = (localT - 0.22) / 0.60;
        const midArc = new THREE.Vector3()
          .lerpVectors(marsPos, earthPos, retP);
        // Curve inward toward Sun like a true return transfer arc
        const bow = Math.sin(retP * Math.PI) * 11.0;
        const toSun = midArc.clone().negate().normalize();
        midArc.addScaledVector(toSun, bow);
        this.root.position.copy(midArc);

        const toEarth = earthPos.clone().sub(midArc).normalize();
        this.root.quaternion.setFromUnitVectors(upY, toEarth);
        if (settings.spinGravity) {
          this.root.rotateOnAxis(upY, timeSec * 0.85);
        }
      } else {
        // Earth Atmospheric Entry & Starbase Propulsive Landing (placed on sunlit hemisphere of Earth)
        const edlP = (localT - 0.82) / 0.18;
        const padDist = rE + 0.32 + Math.pow(1 - edlP, 1.8) * 1.8;
        const sunDir = earthPos.clone().negate().normalize();
        const landNormal = sunDir.add(new THREE.Vector3(0, 0.55, 0.35)).normalize();
        this.root.position.copy(earthPos).addScaledVector(landNormal, padDist);

        if (edlP < 0.55) {
          this.root.quaternion.setFromUnitVectors(upY, landNormal);
          this.root.rotateX(Math.PI * 0.45);
          this.setFlapAngle(0.58);
          this.activePlasmaLevel = Math.sin((edlP / 0.55) * Math.PI) * 0.9;
        } else {
          const flip = Math.max(0, 1 - (edlP - 0.55) / 0.25);
          this.root.quaternion.setFromUnitVectors(upY, landNormal);
          this.root.rotateX(flip * Math.PI * 0.45);
          this.setFlapAngle(flip * 0.45);
        }
      }
    }

    // Update plasma bow-shock opacity
    this.materials.plasma.opacity = this.activePlasmaLevel * 0.78;

    // Export world coordinates & exhaust vector for CameraRig and EffectsSystem
    this.root.updateMatrixWorld(true);
    this.shipWorldPos.copy(this.root.position);
    this.exhaustDir.set(0, -1, 0).applyQuaternion(this.root.quaternion).normalize();
    this.exhaustOrigin.copy(this.shipWorldPos).addScaledVector(this.exhaustDir, Math.abs(tailOffset));
  }

  placeMarsWreck(marsPos, rM) {
    this.setHullCharred(true);
    this.root.position.set(marsPos.x + 0.18, marsPos.y + rM + 0.07, marsPos.z - 0.05);
    this.root.rotation.set(1.18, 0.4, 0.82); // Tilted broken hull on Mars surface
    this.wreckCrater.visible = true;
    this.wreckCrater.position.set(marsPos.x + 0.18, marsPos.y + rM + 0.012, marsPos.z - 0.05);
    this.activeSmokeLevel = 0.85;
  }
}
