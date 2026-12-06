import * as THREE from 'three';

/**
 * EffectsSystem — Dual-layer GLSL ParticlePool (FRAG_FIRE + FRAG_SMOKE with logarithmicDepthBuffer)
 * adapted directly from palovlad/studious-doodle/src/gfx/particles.ts.
 *
 * Features:
 *  - Vehicle-anchored fire particles (never detach at 11.4 km/s or high Time Warp)
 *  - World-space smoke / deluge steam / Martian dust trails compensated for Floating Origin shifts
 *  - Sea-level OLM trench deflection + water deluge steam, and focused vacuum methalox cones
 *  - Re-entry plasma sparks + one-shot burst() & tumbling 3D Debris chunks on failure
 */

const VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float aSize;
  attribute vec4 aColor;
  varying vec4 vColor;
  uniform float uScale;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.2), 0.0, 420.0);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`;

const FRAG_FIRE = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec4 vColor;
  uniform float uCover;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float a = vColor.a * pow(1.0 - d, 1.35);
    gl_FragColor = vec4(vColor.rgb * a, a * uCover);
  }
`;

const FRAG_SMOKE = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec4 vColor;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float a = smoothstep(1.0, 0.2, d);
    float shade = 0.84 + 0.16 * (0.5 - c.y);
    gl_FragColor = vec4(vColor.rgb * shade, vColor.a * a);
  }
`;

class ParticlePool {
  constructor(count, material) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.color = new Float32Array(count * 4);
    this.size = new Float32Array(count);
    this.age = new Float32Array(count);
    this.life = new Float32Array(count);
    this.startSize = new Float32Array(count);
    this.endSize = new Float32Array(count);
    this.drag = new Float32Array(count);
    this.kind = new Uint8Array(count);
    this.tint = new Float32Array(count * 3);
    this.cursor = 0;

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(this.geo, material);
    this.points.frustumCulled = false;
  }

  clear() {
    this.life.fill(0);
    this.size.fill(0);
    this.markDirty();
  }

  shiftAll(dx, dy, onlyWorldAnchored = false) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      if (onlyWorldAnchored && this.kind[i] !== 1) continue;
      this.pos[i * 3] += dx;
      this.pos[i * 3 + 1] += dy;
    }
  }

  spawn(p, v, life, startSize, endSize, drag, kind = 0, tintR = 1, tintG = 1, tintB = 1) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.count;
    const i3 = i * 3;
    this.pos[i3] = p.x;
    this.pos[i3 + 1] = p.y;
    this.pos[i3 + 2] = p.z;
    this.vel[i3] = v.x;
    this.vel[i3 + 1] = v.y;
    this.vel[i3 + 2] = v.z;
    this.age[i] = 0;
    this.life[i] = life;
    this.startSize[i] = startSize;
    this.endSize[i] = endSize;
    this.drag[i] = drag;
    this.kind[i] = kind;
    this.tint[i3] = tintR;
    this.tint[i3 + 1] = tintG;
    this.tint[i3 + 2] = tintB;
    this.size[i] = startSize;
  }

  markDirty() {
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}

const tmpP = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

function randomPerp(dir, a, b) {
  a.set(1, 0, 0);
  if (Math.abs(dir.x) > 0.9) a.set(0, 1, 0);
  a.cross(dir).normalize();
  b.copy(dir).cross(a).normalize();
}

class ExhaustChannel {
  constructor(maxFire = 2600, maxSmoke = 2400) {
    this.group = new THREE.Group();
    this.fireMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uCover: { value: 0.65 } },
      vertexShader: VERT,
      fragmentShader: FRAG_FIRE,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor
    });
    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: VERT,
      fragmentShader: FRAG_SMOKE,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    });

    this.fire = new ParticlePool(maxFire, this.fireMat);
    this.smoke = new ParticlePool(maxSmoke, this.smokeMat);
    this.smoke.points.renderOrder = 1;
    this.fire.points.renderOrder = 2;
    this.group.add(this.smoke.points, this.fire.points);

    this.anchor = new THREE.Vector3();
    this.emitAccum = 0;
    this.smokeAccum = 0;
    this.budgetRatio = 1.0;
  }

  setViewport(heightPx, fovDeg) {
    const s = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.fireMat.uniforms.uScale.value = s;
    this.smokeMat.uniforms.uScale.value = s;
  }

  shiftOrigin(dx, dy) {
    this.smoke.shiftAll(dx, dy, false);
    this.fire.shiftAll(dx, dy, true);
  }

  moveAnchor(next) {
    const dx = next.x - this.anchor.x;
    const dy = next.y - this.anchor.y;
    const dz = next.z - this.anchor.z;
    if (dx !== 0 || dy !== 0 || dz !== 0) {
      this.fire.shiftAll(-dx, -dy, true);
    }
    this.anchor.copy(next);
    this.fire.points.position.copy(next);
  }

  burst(at, scale = 1, spherical = false) {
    const nFire = Math.round(350 * scale * this.budgetRatio);
    const nSmoke = Math.round(240 * scale * this.budgetRatio);
    for (let i = 0; i < nFire; i++) {
      if (spherical) tmpV.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      else tmpV.set(Math.random() - 0.5, Math.random() * 0.85, Math.random() - 0.5).normalize();
      tmpV.multiplyScalar((spherical ? 24 : 45) + Math.random() * 90 * scale);
      tmpP.copy(at).sub(this.anchor);
      this.fire.spawn(tmpP, tmpV, 0.7 + Math.random() * 1.1, 7 * scale, 22 * scale, 1.4, 1);
    }
    for (let i = 0; i < nSmoke; i++) {
      tmpV.set(Math.random() - 0.5, Math.random() * 0.7 + 0.15, Math.random() - 0.5).normalize();
      tmpV.multiplyScalar(12 + Math.random() * 48 * scale);
      this.smoke.spawn(at, tmpV, 4 + Math.random() * 6, 12 * scale, 58 * scale, 0.65, 1, 0.18, 0.16, 0.15);
    }
  }

  update(dt, emitters, ctx) {
    this.fireMat.uniforms.uCover.value = 0.16 + 0.62 * Math.min(1, ctx.airRatio * 5);
    this.moveAnchor(ctx.anchor);

    const active = emitters.filter((e) => e.intensity > 0.01);
    const vac = 1 - Math.min(1, ctx.airRatio * 4);

    if (active.length > 0) {
      const fireRate = (2600 - vac * 1100) * this.budgetRatio;
      this.emitAccum += fireRate * dt;
      const nFire = Math.min(120, Math.floor(this.emitAccum));
      this.emitAccum -= nFire;

      for (let k = 0; k < nFire; k++) {
        const e = active[(Math.random() * active.length) | 0];
        randomPerp(e.direction, tmpA, tmpB);
        const spread = 0.06 + vac * 0.09;
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.sqrt(Math.random());
        const sx = Math.cos(ang) * rad;
        const sy = Math.sin(ang) * rad;
        const spd = (105 + Math.random() * 45) * (0.6 + 0.4 * e.intensity);
        tmpV.copy(e.direction).multiplyScalar(spd);
        tmpV.addScaledVector(tmpA, sx * spd * spread);
        tmpV.addScaledVector(tmpB, sy * spd * spread);
        tmpP.copy(e.position)
          .sub(this.anchor)
          .addScaledVector(tmpA, sx * e.radius * 0.7)
          .addScaledVector(tmpB, sy * e.radius * 0.7);
        const life = (0.20 + Math.random() * 0.16) * (1 + vac * 0.35);
        const s0 = e.radius * (3.6 + Math.random() * 1.1) * (1 - vac * 0.3);
        const s1 = s0 * (2.6 - vac * 0.5);
        this.fire.spawn(tmpP, tmpV, life, s0, s1, 0, 0);
      }

      // Ground steam / dust / atmospheric exhaust smoke
      if (ctx.airRatio > 0.008 || ctx.marsDust) {
        const rateSmoke = (ctx.steam || ctx.marsDust ? 220 : 85) * this.budgetRatio;
        this.smokeAccum += rateSmoke * dt;
        const nSm = Math.min(48, Math.floor(this.smokeAccum));
        this.smokeAccum -= nSm;

        const lead = active[0];
        for (let i = 0; i < nSm; i++) {
          tmpP.copy(lead.position).addScaledVector(lead.direction, 4 + Math.random() * 18);
          if (ctx.groundAlt < 90) {
            // Ground trench deflection along Z axis (water deluge steam or Martian regolith dust)
            const zSign = Math.random() > 0.5 ? 1 : -1;
            tmpP.y = ctx.groundY + 1.5 + Math.random() * 4;
            tmpP.x += (Math.random() - 0.5) * 14;
            tmpP.z += zSign * (4 + Math.random() * 24);
            tmpV.set((Math.random() - 0.5) * 16, 4 + Math.random() * 10, zSign * (28 + Math.random() * 35));
            const rCol = ctx.marsDust ? 0.76 : ctx.steam ? 0.92 : 0.78;
            const gCol = ctx.marsDust ? 0.41 : ctx.steam ? 0.94 : 0.78;
            const bCol = ctx.marsDust ? 0.25 : ctx.steam ? 0.97 : 0.80;
            this.smoke.spawn(tmpP, tmpV, 2.2 + Math.random() * 2.2, 8, 42, 0.7, 1, rCol, gCol, bCol);
          } else {
            tmpV.copy(lead.direction).multiplyScalar(18 + Math.random() * 18);
            tmpV.x += (Math.random() - 0.5) * 7;
            tmpV.z += (Math.random() - 0.5) * 7;
            this.smoke.spawn(tmpP, tmpV, 1.8 + Math.random() * 2.0, 5, 26, 0.45, 0, 0.82, 0.84, 0.88);
          }
        }
      }
    }

    // Advance Fire Pool
    const f = this.fire;
    for (let i = 0; i < f.count; i++) {
      const L = f.life[i];
      if (L <= 0) {
        f.size[i] = 0;
        continue;
      }
      const a = f.age[i] + dt;
      if (a >= L) {
        f.life[i] = 0;
        f.size[i] = 0;
        continue;
      }
      f.age[i] = a;
      const t = a / L;
      const i3 = i * 3;
      if (f.drag[i] > 0) {
        const damp = Math.exp(-f.drag[i] * dt);
        f.vel[i3] *= damp;
        f.vel[i3 + 1] *= damp;
        f.vel[i3 + 2] *= damp;
      }
      f.pos[i3] += f.vel[i3] * dt;
      f.pos[i3 + 1] += f.vel[i3 + 1] * dt;
      f.pos[i3 + 2] += f.vel[i3 + 2] * dt;
      f.size[i] = f.startSize[i] + (f.endSize[i] - f.startSize[i]) * t;

      // Methalox blue-violet-white Mach core -> warm golden-orange tail
      const i4 = i * 4;
      if (t < 0.25) {
        f.color[i4] = 0.82;
        f.color[i4 + 1] = 0.90;
        f.color[i4 + 2] = 1.0;
      } else if (t < 0.6) {
        const k = (t - 0.25) / 0.35;
        f.color[i4] = 0.82 + 0.18 * k;
        f.color[i4 + 1] = 0.90 - 0.32 * k;
        f.color[i4 + 2] = 1.0 - 0.72 * k;
      } else {
        const k = (t - 0.6) / 0.4;
        f.color[i4] = 1.0 - 0.25 * k;
        f.color[i4 + 1] = 0.58 - 0.42 * k;
        f.color[i4 + 2] = 0.28 - 0.24 * k;
      }
      f.color[i4 + 3] = Math.pow(1 - t, 1.2);
    }

    // Advance Smoke Pool
    const s = this.smoke;
    for (let i = 0; i < s.count; i++) {
      const L = s.life[i];
      if (L <= 0) {
        s.size[i] = 0;
        continue;
      }
      const a = s.age[i] + dt;
      if (a >= L) {
        s.life[i] = 0;
        s.size[i] = 0;
        continue;
      }
      s.age[i] = a;
      const t = a / L;
      const i3 = i * 3;
      const damp = Math.exp(-s.drag[i] * dt);
      s.vel[i3] *= damp;
      s.vel[i3 + 1] *= damp;
      s.vel[i3 + 2] *= damp;
      s.pos[i3] += s.vel[i3] * dt;
      s.pos[i3 + 1] += s.vel[i3 + 1] * dt;
      s.pos[i3 + 2] += s.vel[i3 + 2] * dt;
      s.size[i] = s.startSize[i] + (s.endSize[i] - s.startSize[i]) * Math.sqrt(t);

      const i4 = i * 4;
      s.color[i4] = s.tint[i3];
      s.color[i4 + 1] = s.tint[i3 + 1];
      s.color[i4 + 2] = s.tint[i3 + 2];
      s.color[i4 + 3] = Math.sin(Math.min(1, t * 4) * Math.PI * 0.5) * (1 - t) * 0.48;
    }

    f.markDirty();
    s.markDirty();
  }
}

export class EffectsSystem {
  constructor(scene) {
    this.scene = scene;
    this.shipChannel = new ExhaustChannel(2400, 2200);
    this.boosterChannel = new ExhaustChannel(2200, 1800);
    scene.add(this.shipChannel.group, this.boosterChannel.group);

    this.prevOrigin = null;
    this.lastFailBurstKey = '';
    this.lastBoosterBurst = false;
    this.debris = [];

    this.setViewport(window.innerHeight, 50);
    window.addEventListener('resize', () => this.setViewport(window.innerHeight, 50));
  }

  setViewport(heightPx, fovDeg) {
    this.shipChannel.setViewport(heightPx, fovDeg);
    this.boosterChannel.setViewport(heightPx, fovDeg);
  }

  setQualityTier(tier) {
    const ratio = tier === 2 ? 1.0 : tier === 1 ? 0.55 : 0.25;
    this.shipChannel.budgetRatio = ratio;
    this.boosterChannel.budgetRatio = ratio;
  }

  clearDebris() {
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
    }
    this.debris = [];
  }

  spawnExplosionDebris(at, count = 14) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x382018, roughness: 0.7, metalness: 0.6 });
    const geo = new THREE.BoxGeometry(3.2, 1.4, 2.5);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(at);
      this.scene.add(m);
      this.debris.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 80, (Math.random() - 0.2) * 70, (Math.random() - 0.5) * 80),
        spin: new THREE.Vector3(Math.random() * 4, Math.random() * 4, Math.random() * 4),
        age: 0
      });
    }
  }

  update(snapshot, starship, originSim, realDt) {
    const dt = Math.min(0.05, Math.max(0.001, realDt));

    // Compensate world-space smoke particles & debris when Floating Origin shifts
    if (this.prevOrigin) {
      const dx = originSim.x - this.prevOrigin.x;
      const dy = originSim.y - this.prevOrigin.y;
      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
        this.shipChannel.shiftOrigin(-dx, -dy);
        this.boosterChannel.shiftOrigin(-dx, -dy);
        for (const d of this.debris) {
          d.mesh.position.x -= dx;
          d.mesh.position.y -= dy;
        }
      }
    }
    this.prevOrigin = { x: originSim.x, y: originSim.y };

    if (snapshot.regime === 'helio') {
      this.shipChannel.group.visible = false;
      this.boosterChannel.group.visible = false;
      return;
    }

    this.shipChannel.group.visible = true;
    this.boosterChannel.group.visible = starship.boosterGroup.visible;

    const isMars = snapshot.body.name === 'MARS';
    const groundY = snapshot.body.R - originSim.y;
    const shipAirRatio = Math.exp(-Math.max(0, snapshot.ship.alt) / snapshot.body.scaleHeight) * (isMars ? 0.12 : 1.0);
    const shipEmitters = starship.getShipEmitters(snapshot);

    // Trigger one-shot explosion burst on Mars crash/burnup or Booster crash
    const failKey = snapshot.activeFail ? snapshot.activeFail.code : '';
    if ((failKey === 'STEEP_BURNUP' || failKey === 'LOW_THRUST_CRASH') && this.lastFailBurstKey !== failKey) {
      this.lastFailBurstKey = failKey;
      this.shipChannel.burst(starship.shipGroup.position, 1.4, failKey === 'STEEP_BURNUP');
      this.spawnExplosionDebris(starship.shipGroup.position, 12);
    } else if (!failKey) {
      this.lastFailBurstKey = '';
      if (this.debris.length > 0 && !snapshot.eval.boosterLost) {
        this.clearDebris();
      }
    }

    // Continuous smoke from Mars wreck
    if (snapshot.ship.wrecked && snapshot.warp !== 0) {
      for (let i = 0; i < 2; i++) {
        this.shipChannel.smoke.spawn(
          starship.shipGroup.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 4, (Math.random() - 0.5) * 6)),
          new THREE.Vector3((Math.random() - 0.5) * 8, 12 + Math.random() * 14, (Math.random() - 0.5) * 8),
          3.2,
          8,
          36,
          0.4,
          1,
          0.22,
          0.16,
          0.14
        );
      }
    }

    // Re-entry plasma wake particles
    if ((snapshot.ship.plasmaLevel || 0) > 0.12 && snapshot.warp !== 0) {
      const pCount = Math.round(5 * this.shipChannel.budgetRatio);
      for (let i = 0; i < pCount; i++) {
        tmpP.copy(starship.shipGroup.position).sub(this.shipChannel.anchor);
        tmpP.y += 10 + Math.random() * 25;
        tmpV.set((Math.random() - 0.5) * 30, 35 + Math.random() * 45, (Math.random() - 0.5) * 30);
        this.shipChannel.fire.spawn(tmpP, tmpV, 0.25 + Math.random() * 0.2, 10, 26, 0.2, 0);
      }
    }

    this.shipChannel.update(dt, shipEmitters, {
      anchor: starship.shipGroup.position,
      airRatio: shipAirRatio,
      groundAlt: snapshot.ship.alt,
      groundY,
      steam: !isMars && snapshot.ship.alt < 95,
      marsDust: isMars && snapshot.ship.alt < 160
    });

    const bEmitters = starship.getBoosterEmitters(snapshot);
    const bAirRatio = Math.exp(-Math.max(0, snapshot.booster.alt) / 8500);
    this.boosterChannel.update(dt, bEmitters, {
      anchor: starship.boosterGroup.position,
      airRatio: bAirRatio,
      groundAlt: snapshot.booster.alt,
      groundY,
      steam: snapshot.booster.alt < 120,
      marsDust: false
    });

    // Advance explosion Debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      d.vel.y -= 3.72 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      if (d.age > 9 || d.mesh.position.y < groundY) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }
  }
}
