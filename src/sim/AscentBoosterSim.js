import {
  EARTH,
  VEHICLE,
  G0,
  DEG,
  clamp,
  wrapAngle,
  airDensity,
  pressureRatio,
  speedOfSound,
  dragCoefficient,
  gravityAt,
  localFrame,
  attitudeVector,
  orbitApsides
} from './constants.js';

/**
 * Integrates Phase 1:
 *   1) Starbase OLM ignition (T-3s) -> liftoff -> pitch-over -> gravity turn -> Max-Q -> Hot-Staging
 *   2) Parallel Super Heavy RTLS return -> Flip -> Boostback -> Grid Fins Descent -> Landing Burn -> Chopstick Catch!
 *   3) Starship Stage 2 closed-loop circularization to 200x200 km LEO
 *   4) Orbital Tanker rendezvous & aft-to-aft docking (5/5 refuel transfers)
 */

function boosterEngineThrust(alt, engines, throttle, thrustScale) {
  const sh = VEHICLE.superHeavy;
  const p = pressureRatio(EARTH, alt);
  const perEng = (sh.thrustVac - (sh.thrustVac - sh.thrustSL) * p) / sh.engines;
  return engines * throttle * perEng * thrustScale;
}

function predictBoosterStopAltitude(b, engines, throttle, thrustScale, initialThrottle = 0) {
  const sh = VEHICLE.superHeavy;
  const catchAlt = VEHICLE.starbase.catchHeight;
  let px = b.pos.x;
  let py = b.pos.y;
  let vx = b.vel.x;
  let vy = b.vel.y;
  let prop = b.prop;
  let thr = initialThrottle;
  const dt = 0.05;
  const perEngVac = sh.thrustVac / sh.engines;

  for (let i = 0; i < 1600; i++) {
    const r = Math.hypot(px, py);
    const ux = px / r;
    const uy = py / r;
    const alt = r - EARTH.R - catchAlt;
    const vr = vx * ux + vy * uy;
    if (vr >= 0) return alt;
    if (alt <= -catchAlt) return vr;
    thr = thr < throttle ? Math.min(throttle, thr + 2.2 * dt) : throttle;
    const v = Math.hypot(vx, vy);
    const m = sh.dryMass + prop;
    const thrust = prop > 0 ? boosterEngineThrust(r - EARTH.R, engines, thr, thrustScale) : 0;
    const mdot = (engines * thr * perEngVac) / (sh.ispVac * G0);
    prop = Math.max(0, prop - mdot * dt);

    const rho = airDensity(EARTH, r - EARTH.R);
    const drag = 0.5 * rho * v * v * dragCoefficient(v / speedOfSound(EARTH, r - EARTH.R), false) * VEHICLE.starship.areaAxial * 3.0;
    const g = gravityAt(EARTH, r);
    const decel = (thrust + drag) / m / Math.max(v, 1e-3);
    vx += (-vx * decel - g * ux) * dt;
    vy += (-vy * decel - g * uy) * dt;
    px += vx * dt;
    py += vy * dt;
  }
  return 0;
}

function stepSuperHeavyRTLS(b, dt, thrustScale, events) {
  if (!b.active) return;
  b.timeSinceSep += dt;

  const sh = VEHICLE.superHeavy;
  const catchX = VEHICLE.starbase.catchX;
  const catchAlt = VEHICLE.starbase.catchHeight;
  const { up, east, r } = localFrame(b.pos);
  const altGround = r - EARTH.R;
  const altCatch = altGround - catchAlt;
  const vr = b.vel.x * up.x + b.vel.y * up.y;
  const vh = b.vel.x * east.x + b.vel.y * east.y;
  const speed = Math.hypot(vr, vh);
  const mass = sh.dryMass + b.prop;
  const g = gravityAt(EARTH, r);
  const downrange = Math.atan2(b.pos.x, b.pos.y) * EARTH.R;

  const rho = airDensity(EARTH, altGround);
  const mach = speed / speedOfSound(EARTH, altGround);
  const dragMag = 0.5 * rho * speed * speed * dragCoefficient(mach, false) * VEHICLE.starship.areaAxial * 3.0;
  const dragAcc = dragMag / mass;

  let cmd = b.pitch;
  let rate = 16 * DEG;
  const retro = speed > 1 ? Math.atan2(-vr, -vh) : Math.PI / 2;

  switch (b.phase) {
    case 'COAST':
      if (b.timeSinceSep > 2.0) {
        b.phase = 'FLIP';
        b.engines = 0;
        b.throttleCmd = 0;
        events.push({ code: 'BOOSTER_FLIP', label: 'SUPER HEAVY · MANEWR POWROTNY RTLS' });
      }
      break;

    case 'FLIP': {
      // Flip retrograde/westward so Raptor thrust pushes horizontal velocity back toward Starbase
      cmd = Math.PI - 10 * DEG;
      rate = 28 * DEG;
      if (Math.abs(wrapAngle(cmd - b.pitch)) < 12 * DEG) {
        b.phase = 'BOOSTBACK_BURN';
        b.engines = 13;
        b.throttleCmd = 1.0;
      }
      break;
    }

    case 'BOOSTBACK_BURN': {
      // Ballistic impact point prediction: downrange + vh * timeToGround
      const tFall = (vr + Math.sqrt(Math.max(0, vr * vr + 2 * g * Math.max(0, altGround)))) / g;
      const predLandingX = downrange + vh * tFall * 0.72;
      const targetErr = predLandingX - catchX;
      cmd = Math.PI - 5 * DEG;
      rate = 20 * DEG;
      b.engines = b.prop > 110_000 ? 13 : 0;
      b.throttleCmd = 1.0;
      if (targetErr <= 9_500 || b.prop <= 112_000 || b.timeSinceSep > 65) {
        b.phase = 'COAST_ENTRY';
        b.engines = 0;
        b.throttleCmd = 0;
        b.gridFinsDeployed = true;
      }
      break;
    }

    case 'COAST_ENTRY': {
      cmd = retro;
      rate = 12 * DEG;
      b.gridFinsDeployed = true;
      if (vr < 0 && altGround < 68_000 && speed > 720 && b.prop > 55_000) {
        b.phase = 'ENTRY_BURN';
        b.engines = 13;
        b.throttleCmd = 0.85;
        events.push({ code: 'ENTRY_BURN', label: 'SUPER HEAVY · ENTRY BURN (13 RAPTOR)' });
      } else if (altGround < 36_000 && vr < 0) {
        b.phase = 'DESCENT';
      }
      break;
    }

    case 'ENTRY_BURN': {
      cmd = retro;
      rate = 12 * DEG;
      if (speed < 480 || b.prop <= 50_000 || altGround < 26_000) {
        b.phase = 'DESCENT';
        b.engines = 0;
        b.throttleCmd = 0;
      }
      break;
    }

    case 'DESCENT': {
      // Aerodynamic guidance using grid fins steering downrange directly onto catchX (-8 m)
      const tGo = Math.max(altCatch / Math.max(-vr, 20), 2.5);
      const errX = downrange - catchX;
      const desiredVh = clamp(-errX / tGo, -260, 260);
      const steerRad = clamp((desiredVh - vh) * 0.006, -0.45, 0.45);
      cmd = clamp(retro + steerRad, Math.PI * 0.22, Math.PI * 0.78);
      rate = 22 * DEG;

      if (altCatch < 5_000 && b.prop > 1_000) {
        const stopAlt = predictBoosterStopAltitude(b, 13, 0.78, thrustScale, 0);
        if (stopAlt <= 480 || altCatch < 1_850) {
          b.phase = 'LANDING_BURN';
          b.engines = 13;
          b.throttleCmd = 0.85;
          events.push({ code: 'LANDING_BURN', label: 'SUPER HEAVY · LANDING BURN NAD STARBASE' });
        }
      }
      break;
    }

    case 'LANDING_BURN': {
      if (b.engines === 13 && speed < 38) {
        b.engines = 3;
      }
      const perEngVac = sh.thrustVac / sh.engines;
      const maxEngForce = b.engines * perEngVac * thrustScale;
      const aReq = (vr * vr) / (2 * Math.max(altCatch, 0.5)) + g;
      if (b.engines > 0 && b.prop > 0) {
        const reqForce = Math.max(0, (aReq - dragAcc) * mass);
        b.throttleCmd = clamp(reqForce / Math.max(1, maxEngForce), sh.minThrottle, 1.0);
        if (vr >= -0.8 && altCatch > 6) {
          b.engines = 1;
          b.throttleCmd = 0.25;
        }
      }
      const tGo = Math.max(altCatch / Math.max(-vr, 2.0), 1.0);
      const dx = downrange - catchX;
      const terminal = clamp((altCatch - 3) / 600, 0, 1);
      const vhCmd = clamp(-dx / tGo, -180, 180) * terminal;
      const ah = (vhCmd - vh) / (1 + 0.5 * terminal);
      const tilt = clamp(Math.atan2(ah, Math.max(aReq, g)), -24 * DEG, 24 * DEG);
      cmd = b.engines > 0 ? Math.PI / 2 - tilt : Math.PI / 2;
      rate = 35 * DEG;
      break;
    }

    default:
      break;
  }

  const targetThr = b.engines > 0 && b.prop > 0 ? b.throttleCmd : 0;
  b.throttle += clamp(targetThr - b.throttle, -4 * dt, 2.5 * dt);
  if (b.engines === 0 && b.throttle < 0.02) b.throttle = 0;

  let thrust = 0;
  if (b.engines > 0 && b.throttle > 0 && b.prop > 0) {
    const perEngVac = sh.thrustVac / sh.engines;
    const mdot = (b.engines * b.throttle * perEngVac) / (sh.ispVac * G0);
    const burn = Math.min(b.prop, mdot * dt);
    b.prop -= burn;
    thrust = boosterEngineThrust(altGround, b.engines, b.throttle, thrustScale);
    if (b.prop <= 0) {
      b.prop = 0;
      b.engines = 0;
    }
  }

  b.pitch = wrapAngle(b.pitch + clamp(wrapAngle(cmd - b.pitch), -rate * dt, rate * dt));

  const axis = attitudeVector(b.pos, b.pitch);
  let ax = (thrust * axis.x) / mass - g * up.x;
  let ay = (thrust * axis.y) / mass - g * up.y;

  // Grid-fin lateral steering force in atmosphere toward catch tower
  if ((b.phase === 'DESCENT' || b.phase === 'LANDING_BURN') && rho > 0.002 && speed > 25) {
    const finLift = clamp((downrange - catchX) * -0.0085, -8.5, 8.5) * Math.min(1, rho / 0.12);
    ax += finLift * east.x;
    ay += finLift * east.y;
  }
  if (speed > 1e-6) {
    ax -= (dragMag * b.vel.x) / speed / mass;
    ay -= (dragMag * b.vel.y) / speed / mass;
  }

  b.vel.x += ax * dt;
  b.vel.y += ay * dt;
  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;

  const newR = Math.hypot(b.pos.x, b.pos.y);
  b.altitude = newR - EARTH.R - catchAlt;
  b.altitudeGround = newR - EARTH.R;
  b.verticalSpeed = b.vel.x * up.x + b.vel.y * up.y;
  b.horizontalSpeed = b.vel.x * east.x + b.vel.y * east.y;
  b.speed = Math.hypot(b.vel.x, b.vel.y);
  b.downrange = Math.atan2(b.pos.x, b.pos.y) * EARTH.R;
  b.thrust = thrust;

  // Catch check at Mechazilla Chopsticks (within ±250 m downrange of catchX at altGround <= catchHeight)
  const nearTower = Math.abs(b.downrange - catchX) < 350;
  if (nearTower && b.altitude <= 0 && b.verticalSpeed <= 0 && b.phase === 'LANDING_BURN') {
    const k = (EARTH.R + catchAlt) / newR;
    const angleCatch = catchX / EARTH.R;
    b.pos.x = Math.sin(angleCatch) * (EARTH.R + catchAlt);
    b.pos.y = Math.cos(angleCatch) * (EARTH.R + catchAlt);
    b.downrange = catchX;
    b.altitude = 0;
    b.altitudeGround = catchAlt;
    b.vel = { x: 0, y: 0 };
    b.engines = 0;
    b.throttle = 0;
    b.thrust = 0;
    b.active = false;
    if (Math.abs(b.verticalSpeed) < 22 && b.prop > 0) {
      b.phase = 'CAUGHT';
      b.pitch = Math.PI / 2;
      events.push({ code: 'BOOSTER_CAUGHT', label: 'MECHAZILLA CHOPSTICK CATCH! (SUPER HEAVY)' });
    } else {
      b.phase = 'DESTROYED';
      events.push({ code: 'BOOSTER_LOST', label: 'AWARIA LĄDOWANIA SUPER HEAVY NA WIEŻY' });
    }
  } else if (b.altitudeGround <= 0) {
    const k = EARTH.R / newR;
    b.pos.x *= k;
    b.pos.y *= k;
    b.altitude = -catchAlt;
    b.altitudeGround = 0;
    b.vel = { x: 0, y: 0 };
    b.engines = 0;
    b.throttle = 0;
    b.thrust = 0;
    b.active = false;
    b.phase = 'DESTROYED';
    events.push({ code: 'BOOSTER_LOST', label: 'SUPER HEAVY WPADŁ DO ZATOKI (BRAK PALIWA RTLS)' });
  }
}

export function buildAscentAndBoosterTape(settings) {
  const sh = VEHICLE.superHeavy;
  const ss = VEHICLE.starship;
  const thrustScale = settings.thrustPct / 100;
  const cargoKg = settings.cargoTons * 1000;

  // Nominal reserve keeps 11.6% (~417 t) for full RTLS Chopstick Catch; low thrust (<65%) drains down to 1.5%
  const boosterReserveMass =
    settings.thrustPct < 65 ? sh.propMass * 0.015 : sh.propMass * 0.116;

  const s = {
    t: -3,
    phase: 'IGNITION',
    stage: 1,
    pos: { x: 0, y: EARTH.R + VEHICLE.starbase.padHeight },
    vel: { x: 0, y: 0 },
    pitch: Math.PI / 2,
    prop1: sh.propMass,
    prop2: ss.propMass,
    throttle: 0,
    throttleCmd: 1,
    enginesOn: true,
    kickProgress: 0,
    maxQReached: false,
    supersonicReached: false,
    lastQ: 0
  };

  const b = {
    active: false,
    phase: 'INACTIVE',
    pos: { ...s.pos },
    vel: { x: 0, y: 0 },
    pitch: Math.PI / 2,
    timeSinceSep: 0,
    prop: 0,
    engines: 0,
    throttle: 0,
    throttleCmd: 0,
    gridFinsDeployed: false,
    altitude: 0,
    altitudeGround: VEHICLE.starbase.padHeight,
    verticalSpeed: 0,
    horizontalSpeed: 0,
    speed: 0,
    downrange: 0,
    thrust: 0
  };

  const keyframes = [];
  const events = [{ t: -3, code: 'IGNITION', label: 'T-3s · ZAPŁON 33× RAPTOR + DELUGE' }];
  let maxQValue = 0;
  let orbitalV = 0;
  let tankerDocked = false;

  const dt = 0.05;
  const sampleEvery = 10; // 0.5 s keyframe interval
  const maxFlightT = 560; // allows both Stage 2 SECO (~430s) and Super Heavy RTLS catch (~430-460s)

  let stepCount = 0;
  while (s.t <= maxFlightT) {
    const { up, east, r } = localFrame(s.pos);
    const alt = r - EARTH.R;
    const speed = Math.hypot(s.vel.x, s.vel.y);
    const vr = s.vel.x * up.x + s.vel.y * up.y;
    const vt = s.vel.x * east.x + s.vel.y * east.y;
    const rho = airDensity(EARTH, alt);
    const mach = speed / speedOfSound(EARTH, alt);
    const q = 0.5 * rho * speed * speed;
    maxQValue = Math.max(maxQValue, q);

    const mass =
      ss.dryMass +
      cargoKg +
      s.prop2 +
      (s.stage === 1 ? sh.dryMass + s.prop1 : 0);

    let thrust = 0;
    const pRatio = pressureRatio(EARTH, alt);
    if (s.phase === 'IGNITION') {
      s.throttle = clamp(s.throttle + 1.0 * dt, 0, 1);
      thrust = (sh.thrustVac - (sh.thrustVac - sh.thrustSL) * pRatio) * s.throttle * thrustScale;
      const mdot = (sh.thrustVac * s.throttle) / (sh.ispVac * G0);
      s.prop1 = Math.max(0, s.prop1 - mdot * dt);
      if (s.t >= 0) {
        s.phase = 'ASCENT';
        events.push({ t: s.t, code: 'LIFTOFF', label: 'LIFTOFF! STARBASE BOCA CHICA' });
      }
    } else if (s.stage === 1 && s.phase === 'ASCENT') {
      s.throttleCmd = mach > 0.92 && mach < 1.38 ? 0.82 : 1.0;
      s.throttle += clamp(s.throttleCmd - s.throttle, -2 * dt, 2 * dt);
      thrust = (sh.thrustVac - (sh.thrustVac - sh.thrustSL) * pRatio) * s.throttle * thrustScale;
      const mdot = (sh.thrustVac * s.throttle) / (sh.ispVac * G0);
      s.prop1 = Math.max(0, s.prop1 - mdot * dt);

      if (!s.supersonicReached && mach >= 1.0 && alt > 1_000) {
        s.supersonicReached = true;
        events.push({ t: s.t, code: 'SUPERSONIC', label: 'PRZEKROCZONO BARIERĘ DŹWIĘKU (MACH 1)' });
      }
      if (!s.maxQReached && q < s.lastQ && s.lastQ > 12_000) {
        s.maxQReached = true;
        events.push({ t: s.t, code: 'MAX_Q', label: `MAX-Q (${(s.lastQ / 1000).toFixed(1)} kPa)` });
      }
      s.lastQ = q;

      if (s.prop1 <= boosterReserveMass) {
        s.stage = 2;
        s.phase = 'STAGE2';
        s.throttle = 0.85;
        events.push({ t: s.t, code: 'HOT_STAGING', label: 'HOT-STAGING · SEPARACJA SUPER HEAVY' });

        b.active = true;
        b.phase = 'COAST';
        b.pos = { ...s.pos };
        b.vel = { ...s.vel };
        b.pitch = s.pitch;
        b.prop = s.prop1;
        b.timeSinceSep = 0;
      }
    } else if (s.stage === 2 && s.phase === 'STAGE2') {
      const targetOrbSpeed = Math.sqrt(EARTH.mu / (EARTH.R + VEHICLE.targetLeoAlt));
      const { apo } = orbitApsides(EARTH, s.pos, s.vel);
      s.throttleCmd = apo > VEHICLE.targetLeoAlt * 0.88 && vt > targetOrbSpeed * 0.9 ? 0.65 : 1.0;
      s.throttle += clamp(s.throttleCmd - s.throttle, -3 * dt, 2.5 * dt);
      thrust = (ss.thrustVac - (ss.thrustVac - ss.thrustSL) * pRatio) * s.throttle * thrustScale;
      const mdot = (ss.thrustVac * s.throttle) / (ss.ispVac * G0);
      const burn = Math.min(s.prop2, mdot * dt);
      s.prop2 -= burn;

      if (vt >= targetOrbSpeed || s.prop2 <= 0) {
        s.phase = 'ORBIT';
        s.enginesOn = false;
        s.throttle = 0;
        orbitalV = vt;
        events.push({ t: s.t, code: 'SECO', label: 'SECO · OSIĄGNIĘTO ORBITĘ LEO 200 KM' });
      }
    } else {
      s.throttle = 0;
    }

    let cmdPitch = s.pitch;
    let maxRate = 5 * DEG;
    if (s.phase === 'IGNITION') {
      cmdPitch = Math.PI / 2;
    } else if (s.phase === 'ASCENT') {
      const fpa = speed > 1 ? Math.atan2(vr, vt) : Math.PI / 2;
      if (speed < 55) {
        cmdPitch = Math.PI / 2;
      } else if (s.kickProgress < 1) {
        s.kickProgress = Math.min(1, s.kickProgress + dt / 8);
        cmdPitch = Math.PI / 2 - (5.8 * DEG) * s.kickProgress;
      } else {
        cmdPitch = Math.min(fpa, Math.PI / 2 - 5.8 * DEG);
        maxRate = 2.5 * DEG;
      }
    } else if (s.phase === 'STAGE2') {
      const thrustAcc = Math.max(0.1, thrust / mass);
      const vrCmd = clamp((VEHICLE.targetLeoAlt - alt) / 65, -140, 280);
      const arCmd = (vrCmd - vr) / 14;
      const g = gravityAt(EARTH, r);
      const centrip = (vt * vt) / r;
      const sinP = clamp((arCmd + g - centrip) / thrustAcc, -0.30, 0.85);
      cmdPitch = Math.asin(sinP);
      maxRate = 4 * DEG;
    } else {
      cmdPitch = Math.atan2(vr, vt);
      maxRate = 4 * DEG;
    }

    s.pitch = wrapAngle(s.pitch + clamp(wrapAngle(cmdPitch - s.pitch), -maxRate * dt, maxRate * dt));

    const dir = attitudeVector(s.pos, s.pitch);
    const dragMag = 0.5 * rho * speed * speed * dragCoefficient(mach, false) * ss.areaAxial;
    let ax = (thrust * dir.x) / mass;
    let ay = (thrust * dir.y) / mass;
    if (speed > 1e-6) {
      ax -= (dragMag * s.vel.x) / speed / mass;
      ay -= (dragMag * s.vel.y) / speed / mass;
    }
    const properAccel = Math.hypot(ax, ay);
    const g = gravityAt(EARTH, r);
    ax -= g * up.x;
    ay -= g * up.y;

    if (s.phase === 'IGNITION') {
      ax = 0;
      ay = 0;
    }

    s.vel.x += ax * dt;
    s.vel.y += ay * dt;
    s.pos.x += s.vel.x * dt;
    s.pos.y += s.vel.y * dt;

    if (b.active) {
      const bEvs = [];
      stepSuperHeavyRTLS(b, dt, thrustScale, bEvs);
      for (const ev of bEvs) {
        events.push({ t: s.t, code: ev.code, label: ev.label });
      }
    }

    if (stepCount % sampleEvery === 0) {
      const { up: uNow, east: eNow, r: rNow } = localFrame(s.pos);
      const altNow = rNow - EARTH.R;
      const spdNow = Math.hypot(s.vel.x, s.vel.y);
      const ap = orbitApsides(EARTH, s.pos, s.vel);
      const boosterSepDist =
        s.stage === 1 ? 0 : Math.hypot(b.pos.x - s.pos.x, b.pos.y - s.pos.y);

      keyframes.push({
        t: s.t,
        phase: s.phase,
        stage: s.stage,
        ship: {
          x: s.pos.x,
          y: s.pos.y,
          vx: s.vel.x,
          vy: s.vel.y,
          pitch: s.pitch,
          alt: altNow,
          speed: spdNow,
          vr: s.vel.x * uNow.x + s.vel.y * uNow.y,
          vt: s.vel.x * eNow.x + s.vel.y * eNow.y,
          mach: spdNow / speedOfSound(EARTH, altNow),
          q: 0.5 * airDensity(EARTH, altNow) * spdNow * spdNow,
          gForce: s.phase === 'IGNITION' ? 1.0 : properAccel / G0,
          apo: ap.apo,
          peri: ap.peri,
          downrange: Math.atan2(s.pos.x, s.pos.y) * EARTH.R,
          throttle: s.throttle,
          enginesOn: s.phase === 'IGNITION' || s.phase === 'ASCENT' || s.phase === 'STAGE2',
          activeEngines: s.stage === 1 ? 33 : 6,
          fuelKg: s.stage === 1 ? s.prop1 : s.prop2,
          fuelPct: (s.prop2 / ss.propMass) * 100,
          frostLevel: clamp(1 - altNow / 30_000, 0, 1)
        },
        booster: {
          attached: s.stage === 1,
          phase: s.stage === 1 ? 'ATTACHED' : b.phase,
          x: s.stage === 1 ? s.pos.x : b.pos.x,
          y: s.stage === 1 ? s.pos.y : b.pos.y,
          vx: s.stage === 1 ? s.vel.x : b.vel.x,
          vy: s.stage === 1 ? s.vel.y : b.vel.y,
          pitch: s.stage === 1 ? s.pitch : b.pitch,
          alt: s.stage === 1 ? altNow : b.altitudeGround,
          speed: s.stage === 1 ? spdNow : b.speed,
          engines: s.stage === 1 ? 33 : b.engines,
          throttle: s.stage === 1 ? s.throttle : b.throttle,
          gridFinsDeployed: b.gridFinsDeployed,
          fuelPct: ((s.stage === 1 ? s.prop1 : b.prop) / sh.propMass) * 100,
          sepDist: boosterSepDist
        },
        tanker: {
          active: false,
          offsetM: 280,
          docked: false,
          tankerIdx: 0
        },
        chopsticksClosed: b.phase === 'CAUGHT' ? 1 : 0
      });
    }

    s.t += dt;
    stepCount++;
  }

  // Append LEO Orbital Tanker Docking & Refueling sub-phase (t = 560..740 s)
  const startFuelPct = keyframes[keyframes.length - 1].ship.fuelPct;
  const dockSteps = 180;
  const lastFrame = keyframes[keyframes.length - 1];
  let simPos = { x: lastFrame.ship.x, y: lastFrame.ship.y };
  let simVel = { x: lastFrame.ship.vx, y: lastFrame.ship.vy };

  for (let i = 1; i <= dockSteps; i++) {
    const p = i / dockSteps;
    const tNow = maxFlightT + i;

    for (let k = 0; k < 20; k++) {
      const rNow = Math.hypot(simPos.x, simPos.y);
      const gNow = gravityAt(EARTH, rNow);
      simVel.x -= (gNow * (simPos.x / rNow)) * 0.05;
      simVel.y -= (gNow * (simPos.y / rNow)) * 0.05;
      simPos.x += simVel.x * 0.05;
      simPos.y += simVel.y * 0.05;
      if (b.active) {
        const bEvs = [];
        stepSuperHeavyRTLS(b, 0.05, thrustScale, bEvs);
        for (const ev of bEvs) {
          events.push({ t: tNow, code: ev.code, label: ev.label });
        }
      }
    }

    const { up, east, r } = localFrame(simPos);
    const spd = Math.hypot(simVel.x, simVel.y);
    const pitch = Math.atan2(simVel.x * up.x + simVel.y * up.y, simVel.x * east.x + simVel.y * east.y);
    const ap = orbitApsides(EARTH, simPos, simVel);

    let offsetM = 0;
    let docked = false;
    if (p < 0.28) {
      const appr = 1 - p / 0.28;
      offsetM = appr * appr * 220;
    } else if (p <= 0.88) {
      offsetM = 0;
      docked = true;
      if (!tankerDocked) {
        tankerDocked = true;
        events.push({ t: tNow, code: 'TANKER_DOCKED', label: 'TANKOWANIE ORBITALNE LEO (5/5 TANKERÓW)' });
      }
    } else {
      const dep = (p - 0.88) / 0.12;
      offsetM = dep * dep * 140;
    }

    const fillT = clamp((p - 0.28) / 0.60, 0, 1);
    const fuelPct = startFuelPct + (100 - startFuelPct) * fillT;
    const tankerNum = Math.min(5, Math.floor(fillT * 5) + 1);

    keyframes.push({
      t: tNow,
      phase: 'REFUEL',
      stage: 2,
      ship: {
        x: simPos.x,
        y: simPos.y,
        vx: simVel.x,
        vy: simVel.y,
        pitch,
        alt: r - EARTH.R,
        speed: spd,
        vr: simVel.x * up.x + simVel.y * up.y,
        vt: simVel.x * east.x + simVel.y * east.y,
        mach: spd / 300,
        q: 0,
        gForce: 0,
        apo: ap.apo,
        peri: ap.peri,
        downrange: Math.atan2(simPos.x, simPos.y) * EARTH.R,
        throttle: 0,
        enginesOn: false,
        activeEngines: 0,
        fuelKg: (fuelPct / 100) * ss.propMass,
        fuelPct,
        frostLevel: 0.18 * fillT
      },
      booster: {
        attached: false,
        phase: b.phase,
        x: b.pos.x,
        y: b.pos.y,
        vx: b.vel.x,
        vy: b.vel.y,
        pitch: b.pitch,
        alt: b.altitudeGround,
        speed: b.speed,
        engines: b.engines,
        throttle: b.throttle,
        gridFinsDeployed: true,
        fuelPct: (b.prop / sh.propMass) * 100,
        sepDist: Math.hypot(b.pos.x - simPos.x, b.pos.y - simPos.y)
      },
      tanker: {
        active: true,
        offsetM,
        docked,
        tankerIdx: tankerNum
      },
      chopsticksClosed: b.phase === 'CAUGHT' ? 1 : 0
    });
  }

  return {
    tStart: -3,
    tEnd: maxFlightT + dockSteps,
    keyframes,
    events,
    maxQValue,
    orbitalV,
    boosterCaught: b.phase === 'CAUGHT',
    boosterLost: b.phase === 'DESTROYED',
    endShipState: { pos: simPos, vel: simVel }
  };
}
