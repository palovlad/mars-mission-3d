import {
  EARTH,
  MARS,
  VEHICLE,
  G0,
  DEG,
  clamp,
  wrapAngle,
  airDensity,
  pressureRatio,
  speedOfSound,
  dragCoefficient,
  liftCoefficient,
  gravityAt,
  localFrame,
  attitudeVector,
  orbitApsides
} from './constants.js';

/**
 * Integrators for:
 *  - Phase 2: Trans-Mars Injection (TMI) from 200 km LEO
 *  - Phase 4: Mars Entry, 70° Belly-Flop, Flip-and-Burn & Touchdown (or physical 3D Fail States)
 *  - Phase 6a: Mars Ascent & Trans-Earth Injection (TEI) (or dry-tank cargo overload)
 *  - Phase 6c: Earth Re-entry, Belly-Flop & Starbase Mechazilla Chopstick Catch
 */

function rotateTapeToPad(keyframes, targetDownrangeM, bodyR) {
  const angleOffset = targetDownrangeM / bodyR;
  const cosA = Math.cos(angleOffset);
  const sinA = Math.sin(angleOffset);
  for (const kf of keyframes) {
    const x = kf.ship.x;
    const y = kf.ship.y;
    const vx = kf.ship.vx;
    const vy = kf.ship.vy;
    // Clockwise rotation so angle atan2(x, y) increases by +angleOffset -> downrange shifts by +targetDownrangeM!
    kf.ship.x = x * cosA + y * sinA;
    kf.ship.y = -x * sinA + y * cosA;
    kf.ship.vx = vx * cosA + vy * sinA;
    kf.ship.vy = -vx * sinA + vy * cosA;
    kf.ship.downrange = Math.atan2(kf.ship.x, kf.ship.y) * bodyR;
  }
}

export function buildTmiTape(settings, startShipState) {
  const ss = VEHICLE.starship;
  const thrustScale = settings.thrustPct / 100;
  const cargoKg = settings.cargoTons * 1000;

  let pos = { ...startShipState.pos };
  let vel = { ...startShipState.vel };
  let prop = ss.propMass;
  let deltaV = 0;
  let enginesOn = true;
  let throttle = 0;

  const targetDeltaV = 3_620; // m/s TMI burn
  const keyframes = [];
  const events = [{ t: 0, code: 'TMI_IGNITION', label: 'TMI · ZAPŁON 6× RAPTOR NA ORBICIE LEO' }];
  let secoRecorded = false;

  const dt = 0.2;
  const totalT = 360;
  for (let step = 0; step <= totalT / dt; step++) {
    const t = step * dt;
    const { up, east, r } = localFrame(pos);
    const alt = r - EARTH.R;
    const speed = Math.hypot(vel.x, vel.y);
    const vr = vel.x * up.x + vel.y * up.y;
    const vt = vel.x * east.x + vel.y * east.y;
    const pitch = Math.atan2(vr, vt);
    const mass = ss.dryMass + cargoKg + prop;

    let thrust = 0;
    if (enginesOn && deltaV < targetDeltaV && prop > 0) {
      throttle = clamp(throttle + 1.5 * dt, 0, 1);
      thrust = ss.thrustVac * throttle * thrustScale;
      const mdot = (ss.thrustVac * throttle) / (ss.ispVac * G0);
      const burn = Math.min(prop, mdot * dt);
      prop -= burn;
      const dvStep = (thrust / mass) * dt;
      deltaV += dvStep;
    } else {
      enginesOn = false;
      throttle = 0;
      if (!secoRecorded) {
        secoRecorded = true;
        events.push({ t, code: 'TMI_COMPLETE', label: 'TMI ZAKOŃCZONE · KURS HIPERBOLICZNY NA MARSA' });
      }
    }

    const dir = attitudeVector(pos, pitch);
    const g = gravityAt(EARTH, r);
    const ax = (thrust * dir.x) / mass - g * up.x;
    const ay = (thrust * dir.y) / mass - g * up.y;

    vel.x += ax * dt;
    vel.y += ay * dt;
    pos.x += vel.x * dt;
    pos.y += vel.y * dt;

    if (step % 5 === 0) {
      const ap = orbitApsides(EARTH, pos, vel);
      keyframes.push({
        t,
        ship: {
          x: pos.x,
          y: pos.y,
          vx: vel.x,
          vy: vel.y,
          pitch,
          alt,
          speed,
          vr,
          vt,
          mach: speed / 300,
          q: 0,
          gForce: thrust / (mass * G0),
          apo: ap.apo,
          peri: ap.peri,
          downrange: Math.atan2(pos.x, pos.y) * EARTH.R,
          throttle,
          enginesOn,
          activeEngines: enginesOn ? 6 : 0,
          fuelKg: prop,
          fuelPct: (prop / ss.propMass) * 100,
          deltaV,
          frostLevel: 0.12
        }
      });
    }
  }

  return { tStart: 0, tEnd: totalT, keyframes, events };
}

function predictMarsStopAlt(px, py, vx, vy, prop, massDry, thrustScale) {
  const ss = VEHICLE.starship;
  const landThrustVac = ss.thrustVac * 0.52; // 3 center Sea-Level Raptors for terminal flip-and-burn
  const mdotMax = landThrustVac / (ss.ispSL * G0);
  let x = px;
  let y = py;
  let uxv = vx;
  let uyv = vy;
  let p = prop;
  const dt = 0.05;

  for (let i = 0; i < 800; i++) {
    const r = Math.hypot(x, y);
    const upx = x / r;
    const upy = y / r;
    const alt = r - MARS.R;
    const vr = uxv * upx + uyv * upy;
    if (vr >= 0) return alt;
    if (alt <= 0) return -Math.abs(vr);

    const v = Math.hypot(uxv, uyv);
    const m = massDry + p;
    const thr = p > 0 ? landThrustVac * thrustScale : 0;
    p = Math.max(0, p - mdotMax * dt);
    const rho = airDensity(MARS, alt);
    const drag = 0.5 * rho * v * v * dragCoefficient(v / speedOfSound(MARS, alt), false) * ss.areaAxial;
    const g = gravityAt(MARS, r);
    const decel = (thr + drag) / m / Math.max(v, 1e-3);
    uxv += (-uxv * decel - g * upx) * dt;
    uyv += (-uyv * decel - g * upy) * dt;
    x += uxv * dt;
    y += uyv * dt;
  }
  return 0;
}

export function buildMarsEdlTape(settings, startFuelKg) {
  const ss = VEHICLE.starship;
  const thrustScale = settings.thrustPct / 100;
  const cargoKg = settings.cargoTons * 1000;
  const massDry = ss.dryMass + cargoKg;
  let prop = startFuelKg;

  // Entry interface at 125 km, 7,500 m/s, flight-path angle gamma = entryAngleDeg
  const entryR = MARS.R + 125_000;
  const entrySpeed = 7_500;
  const gamma = settings.entryAngleDeg * DEG;

  let pos = { x: 0, y: entryR };
  let vel = {
    x: entrySpeed * Math.cos(gamma),
    y: entrySpeed * Math.sin(gamma)
  };

  let mode = 'BELLY_FLOP'; // BELLY_FLOP | FLIP_BURN | LANDED | BURNED_UP | SKIPPED | CRASHED
  let pitch = 20 * DEG; // ~70 deg AoA belly-flop relative to local horizon
  let throttle = 0;
  let enginesOn = false;
  let legsDeployed = false;
  let failResult = null;
  let anchorDownrange = 0;
  let deltaV = 0;

  const keyframes = [];
  const events = [{ t: 0, code: 'MARS_ENTRY', label: 'WEJŚCIE W ATMOSFERĘ MARSA (7.5 km/s)' }];
  let plasmaStarted = false;
  let flipStarted = false;

  const dt = 0.05;
  const maxT = 760;
  let stepCount = 0;

  while (stepCount * dt <= maxT) {
    const t = stepCount * dt;
    const { up, east, r } = localFrame(pos);
    const alt = r - MARS.R;
    const vr = vel.x * up.x + vel.y * up.y;
    const vt = vel.x * east.x + vel.y * east.y;
    const speed = Math.hypot(vel.x, vel.y);
    const rho = airDensity(MARS, alt);
    const mach = speed / speedOfSound(MARS, alt);
    const q = 0.5 * rho * speed * speed;
    const mass = massDry + prop;
    const g = gravityAt(MARS, r);
    const downrange = Math.atan2(pos.x, pos.y) * MARS.R;

    // Convective heating & G-load check
    const heatFlux = 1.95e-4 * Math.sqrt(Math.max(0, rho)) * Math.pow(speed / 1000, 3.05);
    const dragBelly =
      mode === 'BELLY_FLOP'
        ? 0.5 * rho * speed * speed * dragCoefficient(mach, true) * ss.areaBelly
        : 0.5 * rho * speed * speed * dragCoefficient(mach, false) * ss.areaAxial;
    const aeroAccelG = dragBelly / (mass * G0);

    if (!plasmaStarted && heatFlux > 0.08) {
      plasmaStarted = true;
      events.push({ t, code: 'BELLY_FLOP', label: 'HAMOWANIE BELLY-FLOP · SZCZYT PLAZMY' });
    }

    // Fail State 1: Too steep (< -16.5 deg) -> thermal & structural breakup in mid-atmosphere
    if (
      mode === 'BELLY_FLOP' &&
      settings.entryAngleDeg < -16.5 &&
      alt < 58_000 &&
      (heatFlux > 0.72 || aeroAccelG > 6.8)
    ) {
      mode = 'BURNED_UP';
      enginesOn = false;
      throttle = 0;
      failResult = {
        code: 'STEEP_BURNUP',
        triggerT: t,
        title: 'SPALENIE W ATMOSFERZE MARSA',
        desc: `Zbyt stromy kąt wejścia (${settings.entryAngleDeg.toFixed(1)}° < -16.5°) — przeciążenie ${aeroAccelG.toFixed(1)}G niszczy osłonę TPS podczas EDL.`
      };
      events.push({ t, code: 'FAIL_BURNUP', label: 'AWARIA TPS! ROZPAD W ATMOSFERZE MARSA' });
    }

    // Fail State 2: Too shallow (> -9.0 deg) -> atmospheric skip-out back to space
    if (
      mode === 'BELLY_FLOP' &&
      settings.entryAngleDeg > -9.0 &&
      t > 45 &&
      vr > 120 &&
      alt > 88_000 &&
      speed > 4_400
    ) {
      mode = 'SKIPPED';
      failResult = {
        code: 'SHALLOW_SKIP',
        triggerT: t,
        title: 'ODBICIE OD ATMOSFERY (SKIP-OUT)',
        desc: `Zbyt płytki kąt wejścia (${settings.entryAngleDeg.toFixed(1)}° > -9.0°) — Starship odbija się od atmosfery Marsa w kosmos.`
      };
      events.push({ t, code: 'FAIL_SKIP', label: 'SKIP-OUT! ODBICIE OD ATMOSFERY MARSA' });
    }

    // Terminal Supersonic Retropropulsion + Flip-and-Burn once in lower Mars atmosphere (< 7.2 km)
    if (mode === 'BELLY_FLOP' && alt < 7_200 && vr < 0) {
      mode = 'FLIP_BURN';
      enginesOn = true;
      if (!flipStarted) {
        flipStarted = true;
        events.push({ t, code: 'FLIP_BURN', label: 'MANEWR FLIP & BURN · ZAPŁON RAPTORÓW' });
      }
    }

    let thrust = 0;
    let ax = 0;
    let ay = 0;
    let properAccel = dragBelly / mass;
    let flapAngle = 0;

    if (mode === 'BELLY_FLOP') {
      // Orient belly perpendicular to incoming relative wind (~70° AoA)
      const fpa = speed > 1 ? Math.atan2(vr, vt) : -Math.PI / 2;
      const targetPitch = fpa + 72 * DEG;
      pitch = wrapAngle(pitch + clamp(wrapAngle(targetPitch - pitch), -15 * DEG * dt, 15 * DEG * dt));
      flapAngle = 0.65 + 0.08 * Math.sin(t * 1.4);

      if (speed > 1e-3) {
        // Drag opposing velocity
        ax -= (dragBelly * vel.x) / speed / mass;
        ay -= (dragBelly * vel.y) / speed / mass;

        const cl = liftCoefficient(72 * DEG, mach, true);
        let liftSign = 0.0;
        if (settings.entryAngleDeg > -9.0) {
          liftSign = 1.65; // shallow angle + upright lift -> physical atmospheric skip-out
        } else if (settings.entryAngleDeg < -16.5) {
          liftSign = -0.5; // steep dive -> excessive heating & G-load
        } else if (speed > 3_800 && vr < -160 && alt < 55_000) {
          liftSign = 1.25; // flare gently during hypersonic deceleration
        } else if (speed > 3_200 && vr > 10) {
          liftSign = -1.2; // prevent skipping above Mars atmosphere
        }
        const liftMag = 0.5 * rho * speed * speed * cl * ss.areaBelly * liftSign;
        const vxUnit = vel.x / speed;
        const vyUnit = vel.y / speed;
        // Normal to velocity pointing radially outward
        let nx = -vyUnit;
        let ny = vxUnit;
        if (nx * up.x + ny * up.y < 0) {
          nx = -nx;
          ny = -ny;
        }
        ax += (liftMag * nx) / mass;
        ay += (liftMag * ny) / mass;
        properAccel = Math.hypot(ax, ay);
      }
    } else if (mode === 'FLIP_BURN') {
      legsDeployed = alt < 1_100;
      const useAllRaptors = Math.abs(vt) > 90 && alt > 220;
      const landThrustVac = ss.thrustVac * (useAllRaptors ? 0.92 : 0.52) * thrustScale;
      const aVertReq = (vr * vr) / (2 * Math.max(alt, 0.5)) + g;

      // Retrograde guidance: scrub horizontal speed vt rapidly while guiding vertical sink toward 0 at ground
      let targetThr = 0;
      let targetPitch = Math.PI / 2;
      if (Math.abs(vt) > 35 && alt > 80) {
        const desiredVr = -clamp(alt / 22, 12, 120);
        const avCmd = g + clamp((desiredVr - vr) * 0.65, -2.5, 16);
        const ahCmd = clamp(-vt * 0.45, -45, 45);
        targetPitch = Math.atan2(avCmd, ahCmd);
        targetThr = settings.thrustPct < 65 ? 0.42 : 1.0;
      } else {
        const reqForce = Math.max(0, (aVertReq - dragBelly / mass) * mass);
        targetThr = prop > 0 ? clamp(reqForce / Math.max(1, landThrustVac), 0.14, 1.0) : 0;
        const tilt = clamp(Math.atan2(-vt * 0.35, Math.max(aVertReq, g)), -20 * DEG, 20 * DEG);
        targetPitch = Math.PI / 2 - tilt;
      }
      if (vr > -2.0 && alt > 15 && Math.abs(vt) < 25) {
        targetThr = 0.10;
      }
      throttle += clamp(targetThr - throttle, -4 * dt, 3.0 * dt);

      if (prop > 0 && enginesOn) {
        thrust = landThrustVac * throttle;
        const mdot = (ss.thrustVac * (useAllRaptors ? 0.92 : 0.52) * throttle) / (ss.ispSL * G0);
        const burn = Math.min(prop, mdot * dt);
        prop -= burn;
        deltaV += (thrust / mass) * dt;
        if (prop <= 0) {
          prop = 0;
          enginesOn = false;
        }
      }

      pitch = wrapAngle(pitch + clamp(wrapAngle(targetPitch - pitch), -55 * DEG * dt, 55 * DEG * dt));
      flapAngle = clamp((Math.abs(wrapAngle(Math.PI / 2 - pitch)) / (70 * DEG)) * 0.5, 0, 0.5);

      const dir = attitudeVector(pos, pitch);
      ax = (thrust * dir.x) / mass;
      ay = (thrust * dir.y) / mass;
      if (speed > 1e-3) {
        ax -= (dragBelly * vel.x) / speed / mass;
        ay -= (dragBelly * vel.y) / speed / mass;
      }
      properAccel = Math.hypot(ax, ay);
    } else if (mode === 'BURNED_UP') {
      // Ballistic tumbling charred wreck descending after thermal breakup
      pitch += 2.2 * dt;
      if (speed > 1e-3) {
        ax -= (dragBelly * 0.7 * vel.x) / speed / mass;
        ay -= (dragBelly * 0.7 * vel.y) / speed / mass;
      }
      properAccel = Math.hypot(ax, ay);
    } else if (mode === 'SKIPPED') {
      // Uncontrolled tumbling escape into heliocentric space
      pitch += 1.4 * dt;
      properAccel = 0;
    }

    if (mode !== 'LANDED' && mode !== 'CRASHED') {
      ax -= g * up.x;
      ay -= g * up.y;
      vel.x += ax * dt;
      vel.y += ay * dt;
      pos.x += vel.x * dt;
      pos.y += vel.y * dt;

      const newR = Math.hypot(pos.x, pos.y);
      if (newR <= MARS.R) {
        const k = MARS.R / newR;
        pos.x *= k;
        pos.y *= k;
        const impactV = Math.hypot(vel.x, vel.y);
        vel = { x: 0, y: 0 };
        enginesOn = false;
        throttle = 0;
        anchorDownrange = Math.atan2(pos.x, pos.y) * MARS.R;

        if (mode === 'BURNED_UP' || impactV > 12 || settings.thrustPct < 65) {
          mode = 'CRASHED';
          if (!failResult) {
            failResult = {
              code: 'LOW_THRUST_CRASH',
              triggerT: t,
              title: 'KATASTROFA PRZY LĄDOWANIU — MARSJAŃSKI ZŁOM',
              desc: `Za niska siła ciągu (${settings.thrustPct}% < 65%) — brak ciągu na wyhamowanie flip-and-burn (uderzenie ${impactV.toFixed(1)} m/s).`
            };
            events.push({ t, code: 'FAIL_CRASH', label: 'ZDERZENIE Z POWIERZCHNIĄ MARSA!' });
          }
        } else {
          mode = 'LANDED';
          pitch = Math.PI / 2;
          legsDeployed = true;
          events.push({ t, code: 'MARS_LANDED', label: 'TOUCHDOWN! BAZA ARCADIA PLANITIA (MARS)' });
        }
      }
    }

    if (stepCount % 10 === 0) {
      const { up: uNow, east: eNow, r: rNow } = localFrame(pos);
      const altNow = rNow - MARS.R;
      const spdNow = Math.hypot(vel.x, vel.y);
      const ap = orbitApsides(MARS, pos, vel);
      const plasmaLevel =
        mode === 'BELLY_FLOP' || mode === 'BURNED_UP'
          ? clamp((heatFlux - 0.04) / 0.55, 0, 1)
          : 0;

      keyframes.push({
        t,
        mode,
        ship: {
          x: pos.x,
          y: pos.y,
          vx: vel.x,
          vy: vel.y,
          pitch,
          alt: Math.max(0, altNow),
          speed: spdNow,
          vr: vel.x * uNow.x + vel.y * uNow.y,
          vt: vel.x * eNow.x + vel.y * eNow.y,
          mach: spdNow / speedOfSound(MARS, altNow),
          q: 0.5 * airDensity(MARS, altNow) * spdNow * spdNow,
          gForce: mode === 'LANDED' || mode === 'CRASHED' ? 0.38 : properAccel / G0,
          apo: ap.apo,
          peri: ap.peri,
          downrange: Math.atan2(pos.x, pos.y) * MARS.R,
          throttle,
          enginesOn,
          activeEngines: enginesOn ? 3 : 0,
          fuelKg: prop,
          fuelPct: (prop / ss.propMass) * 100,
          deltaV,
          bellyFlop: mode === 'BELLY_FLOP',
          flapAngle,
          legsDeployed,
          plasmaLevel,
          dustLevel: (mode === 'FLIP_BURN' && altNow < 150) ? 1 : 0,
          wrecked: mode === 'CRASHED' || mode === 'BURNED_UP',
          skipped: mode === 'SKIPPED',
          frostLevel: 0
        }
      });
    }

    stepCount++;
  }

  // Rotate frame so nominal landing / crash pad sits squarely at Arcadia Base (x = 0, y = MARS.R)
  if (anchorDownrange === 0 && keyframes.length > 0) {
    anchorDownrange = keyframes[keyframes.length - 1].ship.downrange;
  }
  rotateTapeToPad(keyframes, -anchorDownrange, MARS.R);

  return { tStart: 0, tEnd: maxT, keyframes, events, failResult };
}

export function buildMarsAscentTape(settings) {
  const ss = VEHICLE.starship;
  const thrustScale = settings.thrustPct / 100;
  const cargoKg = settings.cargoTons * 1000;
  const massDry = ss.dryMass + cargoKg;
  let prop = ss.propMass;

  // Calibrated Mars-to-Earth escape requirement (~5.82 km/s from surface including gravity & drag losses).
  // Nominal (100t cargo, 100% thrust) yields ~6.08 km/s total Δv -> completes TEI cleanly!
  // Overweight (>125t cargo) exhausts propellant before reaching escape/transfer velocity (~5.55 km/s) -> stranded!
  const targetSpeed = 5_820;
  let pos = { x: 0, y: MARS.R };
  let vel = { x: 0, y: 0 };
  let pitch = Math.PI / 2;
  let throttle = 0;
  let enginesOn = true;
  let phase = 'ASCENT';
  let kickProgress = 0;
  let deltaV = 0;
  let failResult = null;
  let secoRecorded = false;

  const keyframes = [];
  const events = [{ t: 0, code: 'MARS_LIFTOFF', label: 'START Z MARSA · PALIWO SABATIERA ISRU' }];

  const dt = 0.2;
  const totalT = 360;
  for (let step = 0; step <= totalT / dt; step++) {
    const t = step * dt;
    const { up, east, r } = localFrame(pos);
    const alt = r - MARS.R;
    const vr = vel.x * up.x + vel.y * up.y;
    const vt = vel.x * east.x + vel.y * east.y;
    const speed = Math.hypot(vel.x, vel.y);
    const rho = airDensity(MARS, alt);
    const mach = speed / speedOfSound(MARS, alt);
    const mass = massDry + prop;
    const g = gravityAt(MARS, r);

    let thrust = 0;
    if (phase === 'ASCENT') {
      if (prop > 0 && speed < targetSpeed) {
        throttle = clamp(throttle + 2.0 * dt, 0, 1);
        const pRatio = pressureRatio(MARS, alt);
        thrust = (ss.thrustVac - (ss.thrustVac - ss.thrustSL) * pRatio) * throttle * thrustScale;
        const mdot = (ss.thrustVac * throttle) / (ss.ispVac * G0);
        const burn = Math.min(prop, mdot * dt);
        prop -= burn;
        deltaV += (thrust / mass) * dt;
        if (prop <= 0) {
          prop = 0;
          enginesOn = false;
          throttle = 0;
          phase = 'STRANDED';
          if (settings.cargoTons > 125 || (settings.cargoTons > 112 && settings.thrustPct < 78)) {
            failResult = {
              code: 'NO_RETURN_FUEL',
              triggerT: t,
              title: 'BRAK PALIWA NA POWRÓT (DRY ORBIT)',
              desc: `Zbyt duża masa cargo (${settings.cargoTons} t) wyczerpała zbiorniki ISRU przed osiągnięciem TEI (v = ${(speed / 1000).toFixed(2)} km/s).`
            };
            events.push({ t, code: 'FAIL_FUEL', label: 'WYCZERPANO PALIWO! DRYF NA ORBICIE MARSA' });
          }
        }
      } else {
        enginesOn = false;
        throttle = 0;
        phase = 'TEI_COAST';
        if (!secoRecorded) {
          secoRecorded = true;
          events.push({ t, code: 'TEI_COMPLETE', label: 'TEI ZAKOŃCZONE · KURS POWROTNY NA ZIEMIĘ' });
        }
      }
    }

    let cmd = pitch;
    let rate = 6 * DEG;
    if (phase === 'ASCENT') {
      const fpa = speed > 5 ? Math.atan2(vr, vt) : Math.PI / 2;
      if (speed < 45) {
        cmd = Math.PI / 2;
      } else if (kickProgress < 1) {
        kickProgress = Math.min(1, kickProgress + dt / 8);
        cmd = Math.PI / 2 - (10 * DEG) * kickProgress;
      } else if (alt < 75_000) {
        cmd = Math.min(fpa, Math.PI / 2 - 10 * DEG);
        rate = 3 * DEG;
      } else {
        cmd = Math.atan2(vr, vt);
        rate = 4 * DEG;
      }
    } else if (phase === 'STRANDED') {
      pitch += 0.55 * dt;
      rate = 0;
    } else {
      cmd = Math.atan2(vr, vt);
    }

    if (rate > 0) {
      pitch = wrapAngle(pitch + clamp(wrapAngle(cmd - pitch), -rate * dt, rate * dt));
    }

    const dir = attitudeVector(pos, pitch);
    const dragMag = 0.5 * rho * speed * speed * dragCoefficient(mach, false) * ss.areaAxial;
    let ax = (thrust * dir.x) / mass - g * up.x;
    let ay = (thrust * dir.y) / mass - g * up.y;
    if (speed > 1e-3) {
      ax -= (dragMag * vel.x) / speed / mass;
      ay -= (dragMag * vel.y) / speed / mass;
    }
    const properAccel = Math.hypot(ax + g * up.x, ay + g * up.y);

    vel.x += ax * dt;
    vel.y += ay * dt;
    pos.x += vel.x * dt;
    pos.y += vel.y * dt;

    if (step % 5 === 0) {
      const { up: uNow, east: eNow, r: rNow } = localFrame(pos);
      const altNow = rNow - MARS.R;
      const spdNow = Math.hypot(vel.x, vel.y);
      const ap = orbitApsides(MARS, pos, vel);
      keyframes.push({
        t,
        phase,
        ship: {
          x: pos.x,
          y: pos.y,
          vx: vel.x,
          vy: vel.y,
          pitch,
          alt: Math.max(0, altNow),
          speed: spdNow,
          vr: vel.x * uNow.x + vel.y * uNow.y,
          vt: vel.x * eNow.x + vel.y * eNow.y,
          mach: spdNow / speedOfSound(MARS, altNow),
          q: 0.5 * airDensity(MARS, altNow) * spdNow * spdNow,
          gForce: properAccel / G0,
          apo: ap.apo,
          peri: ap.peri,
          downrange: Math.atan2(pos.x, pos.y) * MARS.R,
          throttle,
          enginesOn,
          activeEngines: enginesOn ? 6 : 0,
          fuelKg: prop,
          fuelPct: (prop / ss.propMass) * 100,
          deltaV,
          legsDeployed: altNow < 120,
          dustLevel: altNow < 150 && enginesOn ? 0.9 : 0,
          stranded: phase === 'STRANDED',
          frostLevel: clamp(0.6 - altNow / 40_000, 0, 0.6)
        }
      });
    }
  }

  return { tStart: 0, tEnd: totalT, keyframes, events, failResult };
}

export function buildEarthReturnTape(settings) {
  const ss = VEHICLE.starship;
  const thrustScale = settings.thrustPct / 100;
  const cargoKg = settings.cargoTons * 1000;
  const massDry = ss.dryMass + cargoKg;
  let prop = 140_000; // ~140t landing reserve remaining on Earth return

  const catchAlt = VEHICLE.starbase.catchHeight;
  const entryR = EARTH.R + 115_000;
  const entrySpeed = 10_950;
  const gamma = -6.7 * DEG;

  let pos = { x: 0, y: entryR };
  let vel = {
    x: entrySpeed * Math.cos(gamma),
    y: entrySpeed * Math.sin(gamma)
  };

  let mode = 'BELLY_FLOP';
  let pitch = 20 * DEG;
  let throttle = 0;
  let enginesOn = false;
  let deltaV = 0;
  let catchDownrange = 0;

  const keyframes = [];
  const events = [{ t: 0, code: 'EARTH_ENTRY', label: 'WEJŚCIE W ATMOSFERĘ ZIEMI (11.0 km/s)' }];
  let flipStarted = false;

  const dt = 0.05;
  const maxT = 340;
  let stepCount = 0;

  while (stepCount * dt <= maxT) {
    const t = stepCount * dt;
    const { up, east, r } = localFrame(pos);
    const altGround = r - EARTH.R;
    const altCatch = altGround - catchAlt;
    const vr = vel.x * up.x + vel.y * up.y;
    const vt = vel.x * east.x + vel.y * east.y;
    const speed = Math.hypot(vel.x, vel.y);
    const rho = airDensity(EARTH, altGround);
    const mach = speed / speedOfSound(EARTH, altGround);
    const mass = massDry + prop;
    const g = gravityAt(EARTH, r);

    const dragBelly =
      mode === 'BELLY_FLOP'
        ? 0.5 * rho * speed * speed * dragCoefficient(mach, true) * ss.areaBelly
        : 0.5 * rho * speed * speed * dragCoefficient(mach, false) * ss.areaAxial;
    const heatFlux = 1.9e-4 * Math.sqrt(Math.max(0, rho)) * Math.pow(speed / 1000, 3.05);

    if (mode === 'BELLY_FLOP' && altCatch < 1_450 && vr < 0) {
      mode = 'FLIP_BURN';
      enginesOn = true;
      if (!flipStarted) {
        flipStarted = true;
        events.push({ t, code: 'EARTH_FLIP', label: 'FLIP & BURN · PODEJŚCIE DO WIEŻY STARBASE' });
      }
    }

    let thrust = 0;
    let ax = 0;
    let ay = 0;
    let properAccel = dragBelly / mass;
    let flapAngle = 0;

    if (mode === 'BELLY_FLOP') {
      const fpa = speed > 1 ? Math.atan2(vr, vt) : -Math.PI / 2;
      const targetPitch = fpa + 72 * DEG;
      pitch = wrapAngle(pitch + clamp(wrapAngle(targetPitch - pitch), -15 * DEG * dt, 15 * DEG * dt));
      flapAngle = 0.62 + 0.06 * Math.sin(t * 1.3);

      if (speed > 1e-3) {
        ax -= (dragBelly * vel.x) / speed / mass;
        ay -= (dragBelly * vel.y) / speed / mass;

        const cl = liftCoefficient(72 * DEG, mach, true);
        let liftSign = -0.45;
        if (speed > 6_200 && vr > -50) {
          liftSign = -1.35; // invert bank at 11 km/s to stay captured in Earth stratosphere
        } else if (vr < -240 && altGround < 45_000) {
          liftSign = 0.85; // upright flare
        }
        const liftMag = 0.5 * rho * speed * speed * cl * ss.areaBelly * liftSign;
        const vxUnit = vel.x / speed;
        const vyUnit = vel.y / speed;
        let nx = -vyUnit;
        let ny = vxUnit;
        if (nx * up.x + ny * up.y < 0) {
          nx = -nx;
          ny = -ny;
        }
        ax += (liftMag * nx) / mass;
        ay += (liftMag * ny) / mass;
        properAccel = Math.hypot(ax, ay);
      }
    } else if (mode === 'FLIP_BURN') {
      const landThrustVac = ss.thrustVac * 0.52 * thrustScale;
      const aReq = (vr * vr) / (2 * Math.max(altCatch, 0.5)) + g;
      const reqForce = Math.max(0, (aReq - dragBelly / mass) * mass);
      const targetThr = prop > 0 ? clamp(reqForce / Math.max(1, landThrustVac), ss.minThrottle, 1.0) : 0;
      throttle += clamp(targetThr - throttle, -4 * dt, 2.5 * dt);

      if (prop > 0 && enginesOn) {
        thrust = landThrustVac * throttle;
        const mdot = ((ss.thrustVac * 0.52) * throttle) / (ss.ispSL * G0);
        const burn = Math.min(prop, mdot * dt);
        prop -= burn;
        deltaV += (thrust / mass) * dt;
      }

      const tilt = clamp(Math.atan2(-vt * 0.28, Math.max(aReq, g)), -18 * DEG, 18 * DEG);
      const targetPitch = Math.PI / 2 - tilt;
      pitch = wrapAngle(pitch + clamp(wrapAngle(targetPitch - pitch), -48 * DEG * dt, 48 * DEG * dt));
      flapAngle = clamp((Math.abs(wrapAngle(Math.PI / 2 - pitch)) / (70 * DEG)) * 0.45, 0, 0.45);

      const dir = attitudeVector(pos, pitch);
      ax = (thrust * dir.x) / mass;
      ay = (thrust * dir.y) / mass;
      if (speed > 1e-3) {
        ax -= (dragBelly * vel.x) / speed / mass;
        ay -= (dragBelly * vel.y) / speed / mass;
      }
      properAccel = Math.hypot(ax, ay);
    }

    if (mode !== 'CAUGHT') {
      ax -= g * up.x;
      ay -= g * up.y;
      vel.x += ax * dt;
      vel.y += ay * dt;
      pos.x += vel.x * dt;
      pos.y += vel.y * dt;

      const newR = Math.hypot(pos.x, pos.y);
      if (newR <= EARTH.R + catchAlt && mode === 'FLIP_BURN') {
        const k = (EARTH.R + catchAlt) / newR;
        pos.x *= k;
        pos.y *= k;
        vel = { x: 0, y: 0 };
        enginesOn = false;
        throttle = 0;
        pitch = Math.PI / 2;
        mode = 'CAUGHT';
        catchDownrange = Math.atan2(pos.x, pos.y) * EARTH.R;
        events.push({ t, code: 'STARSHIP_CAUGHT', label: 'STARSHIP ZŁAPANY PRZEZ CHOPSTICKS! (STARBASE)' });
      }
    }

    if (stepCount % 10 === 0) {
      const { up: uNow, east: eNow, r: rNow } = localFrame(pos);
      const altNow = rNow - EARTH.R;
      const spdNow = Math.hypot(vel.x, vel.y);
      const ap = orbitApsides(EARTH, pos, vel);
      const plasmaLevel = mode === 'BELLY_FLOP' ? clamp((heatFlux - 0.08) / 0.9, 0, 1) : 0;

      keyframes.push({
        t,
        mode,
        chopsticksClosed: mode === 'CAUGHT' ? 1 : 0,
        ship: {
          x: pos.x,
          y: pos.y,
          vx: vel.x,
          vy: vel.y,
          pitch,
          alt: Math.max(catchAlt, altNow),
          speed: spdNow,
          vr: vel.x * uNow.x + vel.y * uNow.y,
          vt: vel.x * eNow.x + vel.y * eNow.y,
          mach: spdNow / speedOfSound(EARTH, altNow),
          q: 0.5 * airDensity(EARTH, altNow) * spdNow * spdNow,
          gForce: mode === 'CAUGHT' ? 1.0 : properAccel / G0,
          apo: ap.apo,
          peri: ap.peri,
          downrange: Math.atan2(pos.x, pos.y) * EARTH.R,
          throttle,
          enginesOn,
          activeEngines: enginesOn ? 3 : 0,
          fuelKg: prop,
          fuelPct: (prop / ss.propMass) * 100,
          deltaV,
          bellyFlop: mode === 'BELLY_FLOP',
          flapAngle,
          legsDeployed: false,
          plasmaLevel,
          frostLevel: 0
        }
      });
    }

    stepCount++;
  }

  // Rotate frame so catch happens directly at Starbase Mechazilla Chopsticks (x = -8m)
  if (catchDownrange === 0 && keyframes.length > 0) {
    catchDownrange = keyframes[keyframes.length - 1].ship.downrange;
  }
  rotateTapeToPad(keyframes, VEHICLE.starbase.catchX - catchDownrange, EARTH.R);

  return { tStart: 0, tEnd: maxT, keyframes, events };
}
