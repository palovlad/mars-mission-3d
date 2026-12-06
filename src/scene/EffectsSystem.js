import * as THREE from 'three';
import { createSoftGlowTexture } from '../procedural/NoiseTextures.js';

/**
 * EffectsSystem — pooled BufferGeometry particle emitter for:
 * 1) Raptor methalox exhaust plume
 * 2) Atmospheric entry ionized plasma trail
 * 3) Martian surface regolith dust
 * 4) Fail-state black smoke & embers
 * 5) Subtle Cruise high-warp star-motion streaks
 *
 * Uses realDt (never multiplied by 10,000x sim warp!) so exhaust never teleports at high Time Warp (spec M2/Phase 2).
 */
export class EffectsSystem {
  constructor(scene) {
    this.scene = scene;
    this.maxParticles = 420;
    this.budgetRatio = 1.0; // Adjusted dynamically by QualityGovernor (1.0 -> 0.55 -> 0.22)
    this.cursor = 0;

    this.positions = new Float32Array(this.maxParticles * 3);
    this.colors = new Float32Array(this.maxParticles * 3);
    this.velocities = new Float32Array(this.maxParticles * 3);
    this.ages = new Float32Array(this.maxParticles);
    this.lifetimes = new Float32Array(this.maxParticles);

    for (let i = 0; i < this.maxParticles; i++) {
      this.ages[i] = 999;
      this.lifetimes[i] = 1;
      this.positions[i * 3 + 1] = -9999;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    const tex = createSoftGlowTexture();
    this.material = new THREE.PointsMaterial({
      size: 0.28,
      map: tex,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);

    // Subtle local star-drift dust during high-warp Cruise
    this.buildWarpStars(scene);
  }

  buildWarpStars(scene) {
    const count = 120;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 14;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.warpStarMat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 0.08,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    this.warpStars = new THREE.Points(geo, this.warpStarMat);
    scene.add(this.warpStars);
  }

  setQualityTier(tier) {
    if (tier === 2) {
      this.budgetRatio = 1.0;
      this.material.size = 0.28;
    } else if (tier === 1) {
      this.budgetRatio = 0.55;
      this.material.size = 0.25;
    } else {
      this.budgetRatio = 0.22;
      this.material.size = 0.22;
    }
  }

  spawn(origin, vel, r, g, b, life) {
    const activeCap = Math.max(40, Math.floor(this.maxParticles * this.budgetRatio));
    const idx = this.cursor % activeCap;
    this.cursor = (this.cursor + 1) % activeCap;

    const i3 = idx * 3;
    this.positions[i3] = origin.x + (Math.random() - 0.5) * 0.04;
    this.positions[i3 + 1] = origin.y + (Math.random() - 0.5) * 0.04;
    this.positions[i3 + 2] = origin.z + (Math.random() - 0.5) * 0.04;

    this.velocities[i3] = vel.x;
    this.velocities[i3 + 1] = vel.y;
    this.velocities[i3 + 2] = vel.z;

    this.colors[i3] = r;
    this.colors[i3 + 1] = g;
    this.colors[i3 + 2] = b;

    this.ages[idx] = 0;
    this.lifetimes[idx] = life;
  }

  update(snapshot, starship, realDt) {
    const dt = Math.min(0.05, Math.max(0.001, realDt));
    const isPaused = snapshot.warp === 0;
    const activeCap = Math.max(40, Math.floor(this.maxParticles * this.budgetRatio));

    if (!isPaused) {
      // 1) Raptor methalox exhaust plume
      if (starship.root.visible && snapshot.burnIntensity > 0.05) {
        const emitCount = Math.max(1, Math.round(7 * this.budgetRatio * snapshot.burnIntensity));
        for (let n = 0; n < emitCount; n++) {
          const speed = 1.6 + Math.random() * 1.4;
          const vel = starship.exhaustDir
            .clone()
            .multiplyScalar(speed)
            .add(new THREE.Vector3((Math.random() - 0.5) * 0.38, (Math.random() - 0.5) * 0.38, (Math.random() - 0.5) * 0.38));
          // Blue-violet methalox Mach core + warm amber tail mix
          const core = Math.random() > 0.38;
          this.spawn(
            starship.exhaustOrigin,
            vel,
            core ? 0.45 : 1.0,
            core ? 0.78 : 0.62,
            core ? 1.0 : 0.25,
            0.26 + Math.random() * 0.22
          );
        }
      }

      // 2) Atmospheric re-entry plasma wake
      if (starship.activePlasmaLevel > 0.1) {
        const count = Math.max(1, Math.round(5 * this.budgetRatio * starship.activePlasmaLevel));
        for (let n = 0; n < count; n++) {
          const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 0.9,
            0.5 + Math.random() * 0.8,
            (Math.random() - 0.5) * 0.9
          );
          this.spawn(starship.shipWorldPos, vel, 1.0, 0.42, 0.14, 0.32 + Math.random() * 0.2);
        }
      }

      // 3) Martian regolith dust (EDL touchdown & Surface Ops)
      if (starship.activeDustLevel > 0.05) {
        const count = Math.max(1, Math.round(4 * this.budgetRatio * starship.activeDustLevel));
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.35 + Math.random() * 0.65;
        for (let n = 0; n < count; n++) {
          const vel = new THREE.Vector3(Math.cos(angle) * speed, 0.08 + Math.random() * 0.18, Math.sin(angle) * speed);
          this.spawn(starship.exhaustOrigin, vel, 0.86, 0.44, 0.24, 0.55 + Math.random() * 0.35);
        }
      }

      // 4) Fail-state fire & smoke trail
      if (starship.activeSmokeLevel > 0.1) {
        const count = Math.max(1, Math.round(5 * this.budgetRatio * starship.activeSmokeLevel));
        for (let n = 0; n < count; n++) {
          const ember = Math.random() > 0.65;
          const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 0.45,
            0.35 + Math.random() * 0.55,
            (Math.random() - 0.5) * 0.45
          );
          this.spawn(
            starship.shipWorldPos,
            vel,
            ember ? 1.0 : 0.35,
            ember ? 0.32 : 0.22,
            ember ? 0.1 : 0.18,
            0.65 + Math.random() * 0.45
          );
        }
      }

      // Advance active particle pool in real-time (immune to Time Warp teleport!)
      for (let i = 0; i < this.maxParticles; i++) {
        if (i >= activeCap) {
          this.positions[i * 3 + 1] = -9999;
          continue;
        }
        const age = this.ages[i] + dt;
        const life = this.lifetimes[i];
        if (age >= life) {
          this.ages[i] = life;
          this.positions[i * 3 + 1] = -9999;
        } else {
          this.ages[i] = age;
          const i3 = i * 3;
          this.positions[i3] += this.velocities[i3] * dt;
          this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
          this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;

          // Fade color brightness with age
          const fade = 1 - dt / life;
          this.colors[i3] *= fade;
          this.colors[i3 + 1] *= fade;
          this.colors[i3 + 2] *= fade;
        }
      }

      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }

    // 5) Gentle star drift around Starship during high-warp Cruise (Phase 2)
    if (snapshot.phase.index === 2 && snapshot.warp >= 100 && this.budgetRatio > 0.3) {
      this.warpStars.position.copy(starship.shipWorldPos);
      const warpFactor = Math.min(1, Math.log10(snapshot.warp) / 4);
      this.warpStarMat.opacity = 0.28 * warpFactor;
      if (!isPaused) {
        this.warpStars.rotation.y += dt * 0.35 * warpFactor;
      }
    } else {
      this.warpStarMat.opacity = 0;
    }
  }
}
