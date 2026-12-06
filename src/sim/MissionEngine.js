import {
  DEFAULT_SETTINGS,
  LAUNCH_WINDOWS,
  EARTH,
  MARS,
  VEHICLE,
  clamp,
  wrapAngle
} from './constants.js';
import { buildAscentAndBoosterTape } from './AscentBoosterSim.js';
import {
  buildTmiTape,
  buildMarsEdlTape,
  buildMarsAscentTape,
  buildEarthReturnTape
} from './MarsEdlAndReturnSim.js';
import { evaluateMissionSettings } from './FailureEvaluator.js';

export const ALLOWED_WARPS = [0, 1, 10, 100, 1000, 10000];

export const PHASES = [
  {
    index: 0,
    uStart: 0.0,
    uEnd: 0.22,
    safeLandingReset: true,
    shortLabel: 'STARBASE LAUNCH, CATCH & LEO',
    title: 'Launch, Super Heavy Catch & Orbital Refueling',
    desc: 'Zapłon 33× Raptor w Boca Chica, Max-Q, Hot-Staging (~68 km), równoległy powrót boostera Super Heavy do ramion Chopsticks oraz dokowanie 5× tankera w LEO.'
  },
  {
    index: 1,
    uStart: 0.22,
    uEnd: 0.30,
    safeLandingReset: false,
    shortLabel: 'TRANS-MARS INJECTION',
    title: 'Trans-Mars Injection (TMI)',
    desc: 'Zapłon 6× Raptor w perygeum orbity LEO (Δv ≈ 3,62 km/s) — wejście na hiperboliczną trajektorię ucieczki ku elipsie Hohmanna.'
  },
  {
    index: 2,
    uStart: 0.30,
    uEnd: 0.50,
    safeLandingReset: false,
    shortLabel: 'CRUISE (TRANSFER HOHMANNA)',
    title: 'Interplanetary Cruise (6 mies.)',
    desc: '180-dniowy przelot po elipsie Hohmanna. Zbliżenie 1:1 na statek (Spin Gravity) lub widok całego Układu Słonecznego.'
  },
  {
    index: 3,
    uStart: 0.50,
    uEnd: 0.66,
    safeLandingReset: true,
    shortLabel: 'MARS ENTRY, BELLY-FLOP & EDL',
    title: 'Mars Atmospheric Entry, Belly-Flop & Landing',
    desc: 'Wejście 7,5 km/s na wysokości 125 km, hamowanie aerodynamiczne brzuchem (70° belly-flop + plazma), manewr flip-and-burn i przyziemienie w Arcadia Planitia.'
  },
  {
    index: 4,
    uStart: 0.66,
    uEnd: 0.80,
    safeLandingReset: false,
    shortLabel: 'SURFACE OPS + SABATIER ISRU',
    title: 'Surface Operations & Sabatier ISRU',
    desc: 'Produkcja paliwa powrotnego na Marsie (CO₂ + 4H₂ → CH₄ + 2H₂O) w bazie Arcadia Planitia i odliczanie do kolejnego okna synodycznego.'
  },
  {
    index: 5,
    uStart: 0.80,
    uEnd: 1.0,
    safeLandingReset: true,
    shortLabel: 'START Z MARSA & STARBASE CATCH',
    title: 'Mars Ascent, Return Cruise & Starbase Catch',
    desc: 'Start z Marsa (TEI ~5,8 km/s), 180-dniowy powrót, wejście w atmosferę Ziemi (11 km/s), belly-flop nad Boca Chica i złapanie Starshipa przez Mechazillę.'
  }
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleTape(tape, tQuery) {
  const frames = tape.keyframes;
  if (!frames || frames.length === 0) return null;
  if (tQuery <= frames[0].t) return frames[0];
  const last = frames[frames.length - 1];
  if (tQuery >= last.t) return last;

  // Binary search keyframe bracket
  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= tQuery) lo = mid;
    else hi = mid;
  }

  const f0 = frames[lo];
  const f1 = frames[hi];
  const span = f1.t - f0.t;
  const alpha = span > 1e-6 ? (tQuery - f0.t) / span : 0;

  const lerpShip = (a, b) => ({
    x: lerp(a.x, b.x, alpha),
    y: lerp(a.y, b.y, alpha),
    vx: lerp(a.vx, b.vx, alpha),
    vy: lerp(a.vy, b.vy, alpha),
    pitch: a.pitch + wrapAngle(b.pitch - a.pitch) * alpha,
    alt: lerp(a.alt, b.alt, alpha),
    speed: lerp(a.speed, b.speed, alpha),
    vr: lerp(a.vr, b.vr, alpha),
    vt: lerp(a.vt, b.vt, alpha),
    mach: lerp(a.mach, b.mach, alpha),
    q: lerp(a.q, b.q, alpha),
    gForce: lerp(a.gForce, b.gForce, alpha),
    apo: Number.isFinite(a.apo) && Number.isFinite(b.apo) ? lerp(a.apo, b.apo, alpha) : b.apo,
    peri: lerp(a.peri, b.peri, alpha),
    downrange: lerp(a.downrange, b.downrange, alpha),
    throttle: lerp(a.throttle, b.throttle, alpha),
    enginesOn: alpha < 0.5 ? a.enginesOn : b.enginesOn,
    activeEngines: alpha < 0.5 ? a.activeEngines : b.activeEngines,
    fuelKg: lerp(a.fuelKg, b.fuelKg, alpha),
    fuelPct: lerp(a.fuelPct, b.fuelPct, alpha),
    deltaV: lerp(a.deltaV || 0, b.deltaV || 0, alpha),
    bellyFlop: alpha < 0.5 ? a.bellyFlop : b.bellyFlop,
    flapAngle: lerp(a.flapAngle || 0, b.flapAngle || 0, alpha),
    legsDeployed: alpha < 0.5 ? a.legsDeployed : b.legsDeployed,
    plasmaLevel: lerp(a.plasmaLevel || 0, b.plasmaLevel || 0, alpha),
    dustLevel: lerp(a.dustLevel || 0, b.dustLevel || 0, alpha),
    frostLevel: lerp(a.frostLevel || 0, b.frostLevel || 0, alpha),
    wrecked: alpha < 0.5 ? a.wrecked : b.wrecked,
    skipped: alpha < 0.5 ? a.skipped : b.skipped,
    stranded: alpha < 0.5 ? a.stranded : b.stranded
  });

  const out = {
    t: tQuery,
    phase: alpha < 0.5 ? f0.phase : f1.phase,
    mode: alpha < 0.5 ? f0.mode : f1.mode,
    stage: alpha < 0.5 ? f0.stage : f1.stage,
    chopsticksClosed: lerp(f0.chopsticksClosed || 0, f1.chopsticksClosed || 0, alpha),
    ship: lerpShip(f0.ship, f1.ship)
  };

  if (f0.booster && f1.booster) {
    out.booster = {
      attached: alpha < 0.5 ? f0.booster.attached : f1.booster.attached,
      phase: alpha < 0.5 ? f0.booster.phase : f1.booster.phase,
      x: lerp(f0.booster.x, f1.booster.x, alpha),
      y: lerp(f0.booster.y, f1.booster.y, alpha),
      vx: lerp(f0.booster.vx, f1.booster.vx, alpha),
      vy: lerp(f0.booster.vy, f1.booster.vy, alpha),
      pitch: f0.booster.pitch + wrapAngle(f1.booster.pitch - f0.booster.pitch) * alpha,
      alt: lerp(f0.booster.alt, f1.booster.alt, alpha),
      speed: lerp(f0.booster.speed, f1.booster.speed, alpha),
      engines: alpha < 0.5 ? f0.booster.engines : f1.booster.engines,
      throttle: lerp(f0.booster.throttle, f1.booster.throttle, alpha),
      gridFinsDeployed: alpha < 0.5 ? f0.booster.gridFinsDeployed : f1.booster.gridFinsDeployed,
      fuelPct: lerp(f0.booster.fuelPct, f1.booster.fuelPct, alpha),
      sepDist: lerp(f0.booster.sepDist, f1.booster.sepDist, alpha)
    };
  }

  if (f0.tanker && f1.tanker) {
    out.tanker = {
      active: alpha < 0.5 ? f0.tanker.active : f1.tanker.active,
      offsetM: lerp(f0.tanker.offsetM, f1.tanker.offsetM, alpha),
      docked: alpha < 0.5 ? f0.tanker.docked : f1.tanker.docked,
      tankerIdx: alpha < 0.5 ? f0.tanker.tankerIdx : f1.tanker.tankerIdx
    };
  }

  return out;
}

function getLatestEvent(events, tNow) {
  let latest = null;
  for (let i = events.length - 1; i >= 0; i--) {
    if (tNow >= events[i].t) {
      latest = events[i];
      break;
    }
  }
  return latest;
}

export class MissionEngine {
  constructor() {
    this.u = 0;
    this.warp = 1;
    this.lastNonZeroWarp = 1;
    this.settings = { ...DEFAULT_SETTINGS };
    this.onWarpAutoReset = null;

    this.recomputeTapes();
  }

  recomputeTapes() {
    this.ascentTape = buildAscentAndBoosterTape(this.settings);
    this.tmiTape = buildTmiTape(this.settings, this.ascentTape.endShipState);
    const tmiEndFuel =
      this.tmiTape.keyframes[this.tmiTape.keyframes.length - 1].ship.fuelKg;
    this.marsEdlTape = buildMarsEdlTape(this.settings, tmiEndFuel);
    this.marsAscentTape = buildMarsAscentTape(this.settings);
    this.earthReturnTape = buildEarthReturnTape(this.settings);

    this.eval = evaluateMissionSettings(this.settings, {
      boosterLost: this.ascentTape.boosterLost,
      marsEdlFail: this.marsEdlTape.failResult,
      marsAscentFail: this.marsAscentTape.failResult
    });
  }

  resetToSuccess() {
    this.settings = {
      ...DEFAULT_SETTINGS,
      windowIndex: this.settings.windowIndex,
      spinGravity: this.settings.spinGravity
    };
    this.recomputeTapes();
  }

  updateSetting(key, value) {
    const prev = this.settings[key];
    this.settings[key] = value;
    if (prev !== value && key !== 'spinGravity' && key !== 'windowIndex') {
      this.recomputeTapes();
    } else if (prev !== value) {
      this.eval = evaluateMissionSettings(this.settings, {
        boosterLost: this.ascentTape.boosterLost,
        marsEdlFail: this.marsEdlTape.failResult,
        marsAscentFail: this.marsAscentTape.failResult
      });
    }
  }

  setWarp(warpVal) {
    this.warp = warpVal;
    if (warpVal > 0) this.lastNonZeroWarp = warpVal;
  }

  togglePause() {
    if (this.warp === 0) this.warp = this.lastNonZeroWarp || 1;
    else {
      this.lastNonZeroWarp = this.warp;
      this.warp = 0;
    }
    return this.warp;
  }

  getPhaseInfo(u = this.u) {
    const clamped = Math.max(0, Math.min(1, u));
    for (let i = 0; i < PHASES.length; i++) {
      const p = PHASES[i];
      if (clamped < p.uEnd || i === PHASES.length - 1) {
        const span = p.uEnd - p.uStart;
        const localT = span > 0 ? clamp((clamped - p.uStart) / span, 0, 1) : 0;
        return { phase: p, localT };
      }
    }
    return { phase: PHASES[0], localT: 0 };
  }

  jumpToPhase(phaseIndex) {
    const target = PHASES[clamp(phaseIndex, 0, PHASES.length - 1)];
    this.u = target.uStart + 0.0005;
    if (target.safeLandingReset && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
  }

  setNormalizedProgress(newU, isManualScrub = false) {
    const prevPhase = this.getPhaseInfo(this.u).phase.index;
    this.u = clamp(newU, 0, 1);
    const nextPhase = this.getPhaseInfo(this.u).phase;
    if (isManualScrub && nextPhase.index !== prevPhase && nextPhase.safeLandingReset && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
  }

  step(realDt) {
    if (this.warp === 0 || this.u >= 1) return;

    const { phase, localT } = this.getPhaseInfo(this.u);
    const phaseIdx = phase.index;
    const span = phase.uEnd - phase.uStart;
    let duPerSec = 0;

    if (phaseIdx === 0) {
      // Phase 0: 0..0.15 = real-time launch/catch (-3..560s = 563s), 0.15..0.22 = LEO Tanker docking (180s scaled)
      const launchSpanSec = this.ascentTape.tEnd - this.ascentTape.tStart;
      // 1x = true 1:1 physical second! Higher warps accelerate gracefully
      const warpMult = { 1: 1, 10: 10, 100: 32, 1000: 65, 10000: 110 }[this.warp] || 1;
      duPerSec = (span / launchSpanSec) * warpMult;
    } else if (phaseIdx === 1) {
      const durSec = this.tmiTape.tEnd;
      const warpMult = { 1: 1, 10: 10, 100: 25, 1000: 55, 10000: 95 }[this.warp] || 1;
      duPerSec = (span / durSec) * warpMult;
    } else if (phaseIdx === 2) {
      // Cruise 6 months: 10,000x completes Phase 2 in ~30 seconds!
      const cruiseSec = { 1: 520, 10: 180, 100: 90, 1000: 48, 10000: 30 }[this.warp] || 30;
      duPerSec = span / cruiseSec;
    } else if (phaseIdx === 3) {
      const durSec = this.marsEdlTape.tEnd;
      const warpMult = { 1: 1, 10: 10, 100: 24, 1000: 48, 10000: 80 }[this.warp] || 1;
      duPerSec = (span / durSec) * warpMult;
    } else if (phaseIdx === 4) {
      const isruSec = { 1: 540, 10: 190, 100: 95, 1000: 50, 10000: 30 }[this.warp] || 30;
      duPerSec = span / isruSec;
    } else {
      // Phase 5: 0..0.32 Mars Ascent (360s), 0.32..0.64 Return Cruise, 0.64..1.0 Earth Catch (340s)
      if (localT < 0.32 || localT > 0.64) {
        const durSec = localT < 0.32 ? this.marsAscentTape.tEnd : this.earthReturnTape.tEnd;
        const subSpan = localT < 0.32 ? span * 0.32 : span * 0.36;
        const warpMult = { 1: 1, 10: 10, 100: 24, 1000: 48, 10000: 85 }[this.warp] || 1;
        duPerSec = (subSpan / durSec) * warpMult;
      } else {
        const retSec = { 1: 420, 10: 140, 100: 68, 1000: 36, 10000: 20 }[this.warp] || 20;
        duPerSec = (span * 0.32) / retSec;
      }
    }

    this.u = Math.min(1, this.u + duPerSec * realDt);

    const nextInfo = this.getPhaseInfo(this.u);
    if (nextInfo.phase.index !== phaseIdx && nextPhaseAutoReset(nextInfo.phase, phaseIdx) && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
    // Also auto-reset when entering Earth Re-entry (localT crosses 0.64 inside Phase 5)
    if (phaseIdx === 5 && localT <= 0.64 && nextInfo.localT > 0.64 && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
  }

  getSnapshot() {
    const { phase, localT } = this.getPhaseInfo(this.u);
    const ev = this.eval;
    const surfaceStayDays = 550 + ev.windowSlipDays;

    // Default snapshot fields
    let regime = 'earth'; // 'earth' | 'mars' | 'helio'
    let body = EARTH;
    let subLabel = phase.shortLabel;
    let maneuverClock = 'T+00:00:00';
    let missionDays = 0;
    let deltaVKms = 0;
    let isruPct = 0;
    let burnIntensity = 0;
    let activeFail = null;
    let activeEvent = null;
    let trajectorySamples = [];
    let trajectoryBodyR = EARTH.R;

    let ship = {
      x: 0,
      y: EARTH.R + VEHICLE.starbase.padHeight,
      vx: 0,
      vy: 0,
      pitch: Math.PI / 2,
      alt: VEHICLE.starbase.padHeight,
      speed: 0,
      vr: 0,
      vt: 0,
      mach: 0,
      q: 0,
      gForce: 1,
      apo: 0,
      peri: -EARTH.R,
      downrange: 0,
      throttle: 0,
      enginesOn: false,
      activeEngines: 0,
      fuelPct: 100,
      bellyFlop: false,
      flapAngle: 0,
      legsDeployed: false,
      plasmaLevel: 0,
      dustLevel: 0,
      frostLevel: 1,
      wrecked: false,
      skipped: false,
      stranded: false
    };

    let booster = {
      attached: true,
      phase: 'ATTACHED',
      x: 0,
      y: EARTH.R + VEHICLE.starbase.padHeight,
      vx: 0,
      vy: 0,
      pitch: Math.PI / 2,
      alt: VEHICLE.starbase.padHeight,
      speed: 0,
      engines: 33,
      throttle: 0,
      gridFinsDeployed: false,
      fuelPct: 100,
      sepDist: 0
    };

    let tanker = { active: false, offsetM: 220, docked: false, tankerIdx: 0 };
    let chopsticksClosed = 0;
    let distanceLabel = 'Starbase · Boca Chica';
    let cruiseT = 0; // 0..1 outbound, or negative return
    let returnCruiseT = 0;

    // Helper: check earlier Mars EDL failure
    const marsEdlFail = this.marsEdlTape.failResult;
    const marsAscentFail = this.marsAscentTape.failResult;

    if (phase.index === 0) {
      regime = 'earth';
      body = EARTH;
      const tQuery = lerp(this.ascentTape.tStart, this.ascentTape.tEnd, localT);
      const kf = sampleTape(this.ascentTape, tQuery);
      ship = kf.ship;
      booster = kf.booster;
      tanker = kf.tanker || tanker;
      chopsticksClosed = kf.chopsticksClosed || 0;

      maneuverClock = formatTClock(tQuery);
      missionDays = tQuery < 560 ? Math.max(0, tQuery / 86400) : 0.1 + ((tQuery - 560) / 180) * 4.9;
      burnIntensity = ship.enginesOn ? ship.throttle : 0;
      deltaVKms = tQuery < 560 ? (ship.speed / 1000) * 1.19 : 9.35;
      activeEvent = getLatestEvent(this.ascentTape.events, tQuery);

      if (tQuery < 0) distanceLabel = 'Starbase OLM · Zapłon';
      else if (kf.phase === 'REFUEL') distanceLabel = `LEO 200 km · Tanker ${tanker.tankerIdx}/5`;
      else if (kf.phase === 'ORBIT') distanceLabel = 'Orbita LEO 200 km (SECO)';
      else distanceLabel = `Boca Chica · ${(ship.alt / 1000).toFixed(1)} km`;

      trajectorySamples = this.ascentTape.keyframes;
      trajectoryBodyR = EARTH.R;

      if (booster.phase === 'DESTROYED' && ev.boosterLost) {
        activeFail = {
          code: 'BOOSTER_LOST',
          title: 'SUPER HEAVY WPADŁ DO ZATOKI',
          desc: `Niska siła ciągu (${this.settings.thrustPct}%) wyczerpała rezerwę paliwa RTLS — brak powrotu na wieżę.`
        };
      }
    } else if (phase.index === 1) {
      regime = 'earth';
      body = EARTH;
      const tQuery = lerp(this.tmiTape.tStart, this.tmiTape.tEnd, localT);
      const kf = sampleTape(this.tmiTape, tQuery);
      ship = kf.ship;
      booster.attached = false;
      booster.phase = this.ascentTape.boosterCaught ? 'CAUGHT' : 'INACTIVE';

      maneuverClock = formatTClock(tQuery);
      missionDays = 5.0 + localT * 0.4;
      deltaVKms = (kf.ship.deltaV || 0) / 1000;
      burnIntensity = ship.enginesOn ? ship.throttle : 0;
      activeEvent = getLatestEvent(this.tmiTape.events, tQuery);
      distanceLabel = `Ucieczka TMI · ${(ship.alt / 1000).toFixed(0)} km`;
      trajectorySamples = this.tmiTape.keyframes;
      trajectoryBodyR = EARTH.R;
    } else if (phase.index === 2) {
      regime = 'helio';
      body = EARTH;
      cruiseT = localT;
      missionDays = 5.4 + localT * 179.6;
      maneuverClock = `D+${Math.floor(missionDays)}`;
      const endTmi = this.tmiTape.keyframes[this.tmiTape.keyframes.length - 1].ship;
      ship = {
        ...endTmi,
        enginesOn: false,
        throttle: 0,
        activeEngines: 0,
        speed: 32_700 - localT * 11_200,
        mach: 0,
        q: 0,
        gForce: this.settings.spinGravity ? 0.12 : 0,
        alt: 0
      };
      booster.attached = false;
      deltaVKms = 0.05;
      distanceLabel = `${(0.5 + localT * 224.5).toFixed(1)} mln km (Hohmann)`;
      activeEvent = { code: 'CRUISE', label: 'PRZELOT MIĘDZYPLANETARNY · ELIPSA HOHMANNA' };
    } else if (phase.index === 3) {
      regime = 'mars';
      body = MARS;
      const tQuery = lerp(this.marsEdlTape.tStart, this.marsEdlTape.tEnd, localT);
      const kf = sampleTape(this.marsEdlTape, tQuery);
      ship = kf.ship;
      booster.attached = false;

      maneuverClock = formatTClock(tQuery);
      missionDays = 185.0 + (tQuery / 86400);
      deltaVKms = (kf.ship.deltaV || 0) / 1000;
      burnIntensity = ship.enginesOn ? ship.throttle : 0;
      activeEvent = getLatestEvent(this.marsEdlTape.events, tQuery);
      trajectorySamples = this.marsEdlTape.keyframes;
      trajectoryBodyR = MARS.R;

      if (marsEdlFail && tQuery >= marsEdlFail.triggerT) {
        activeFail = marsEdlFail;
      }

      if (ship.skipped) distanceLabel = 'Ucieczka heliocentryczna (Skip-Out)!';
      else if (ship.wrecked) distanceLabel = 'Wrak na Marsie (Arcadia)';
      else if (kf.mode === 'LANDED') distanceLabel = '0.0 km (Arcadia Planitia · Mars)';
      else distanceLabel = `Mars EDL · ${(ship.alt / 1000).toFixed(1)} km`;
    } else if (phase.index === 4) {
      regime = 'mars';
      body = MARS;
      booster.attached = false;
      const endMars = this.marsEdlTape.keyframes[this.marsEdlTape.keyframes.length - 1].ship;
      const destroyedAtMars = marsEdlFail && (marsEdlFail.code === 'STEEP_BURNUP' || marsEdlFail.code === 'LOW_THRUST_CRASH');
      const skippedAtMars = marsEdlFail && marsEdlFail.code === 'SHALLOW_SKIP';

      missionDays = 185.25 + localT * surfaceStayDays;
      maneuverClock = `SOL ${Math.floor((missionDays - 185) / 1.027)}`;

      if (destroyedAtMars || skippedAtMars) {
        activeFail = marsEdlFail;
        ship = { ...endMars, enginesOn: false, throttle: 0 };
        isruPct = 0;
        distanceLabel = destroyedAtMars ? 'Misja przerwana (Wrak na Marsie)' : 'Dryf heliocentryczny';
      } else {
        const rawIsru = ev.slowIsru
          ? clamp(localT * (this.settings.isruRatePct / 75) * 1.45 * 100, 0, 100)
          : clamp(localT * (this.settings.isruRatePct / 75) * 100, 0, 100);
        isruPct = Math.round(rawIsru);
        ship = {
          ...endMars,
          x: 0,
          y: MARS.R,
          vx: 0,
          vy: 0,
          pitch: Math.PI / 2,
          alt: 0,
          speed: 0,
          vr: 0,
          vt: 0,
          mach: 0,
          q: 0,
          gForce: 0.38,
          enginesOn: false,
          throttle: 0,
          legsDeployed: true,
          fuelPct: isruPct,
          frostLevel: (isruPct / 100) * 0.72,
          dustLevel: 0.15
        };
        distanceLabel = 'Baza Mars · Arcadia Planitia';
        activeEvent =
          isruPct >= 100
            ? { code: 'ISRU_READY', label: 'ZBIORNIKI CH₄/LOX PEŁNE · GOTOWOŚĆ DO POWROTU' }
            : { code: 'ISRU_ACTIVE', label: 'REAKTOR SABATIERA: CO₂ + 4H₂ → CH₄ + 2H₂O' };
      }
      trajectorySamples = this.marsEdlTape.keyframes;
      trajectoryBodyR = MARS.R;
    } else {
      // Phase 5: 0..0.32 Mars Ascent & TEI | 0.32..0.64 Return Cruise | 0.64..1.0 Earth Return & Starbase Catch
      booster.attached = false;
      const destroyedAtMars = marsEdlFail && (marsEdlFail.code === 'STEEP_BURNUP' || marsEdlFail.code === 'LOW_THRUST_CRASH');
      const skippedAtMars = marsEdlFail && marsEdlFail.code === 'SHALLOW_SKIP';

      if (destroyedAtMars || skippedAtMars) {
        regime = skippedAtMars ? 'helio' : 'mars';
        body = MARS;
        activeFail = marsEdlFail;
        const endMars = this.marsEdlTape.keyframes[this.marsEdlTape.keyframes.length - 1].ship;
        ship = { ...endMars, enginesOn: false, throttle: 0 };
        missionDays = 185.25 + surfaceStayDays + localT * 180;
        maneuverClock = 'ABORT';
        distanceLabel = destroyedAtMars ? 'Misja zakończona na Marsie' : 'Dryf heliocentryczny';
      } else if (localT < 0.32) {
        regime = 'mars';
        body = MARS;
        isruPct = 100;
        const subT = localT / 0.32;
        const tQuery = lerp(this.marsAscentTape.tStart, this.marsAscentTape.tEnd, subT);
        const kf = sampleTape(this.marsAscentTape, tQuery);
        ship = kf.ship;
        maneuverClock = formatTClock(tQuery);
        missionDays = 185.25 + surfaceStayDays + tQuery / 86400;
        deltaVKms = (kf.ship.deltaV || 0) / 1000;
        burnIntensity = ship.enginesOn ? ship.throttle : 0;
        activeEvent = getLatestEvent(this.marsAscentTape.events, tQuery);
        trajectorySamples = this.marsAscentTape.keyframes;
        trajectoryBodyR = MARS.R;

        if (marsAscentFail && tQuery >= marsAscentFail.triggerT) {
          activeFail = marsAscentFail;
          distanceLabel = 'Dryf bez paliwa na orbicie Marsa!';
        } else {
          distanceLabel = `Start z Marsa · ${(ship.alt / 1000).toFixed(1)} km`;
        }
      } else if (marsAscentFail) {
        regime = 'mars';
        body = MARS;
        activeFail = marsAscentFail;
        const endAsc = this.marsAscentTape.keyframes[this.marsAscentTape.keyframes.length - 1].ship;
        ship = { ...endAsc, enginesOn: false, throttle: 0, stranded: true };
        missionDays = 185.25 + surfaceStayDays + localT * 180;
        maneuverClock = 'DRY ORBIT';
        distanceLabel = 'Dryf bez paliwa na orbicie Marsa!';
        trajectorySamples = this.marsAscentTape.keyframes;
        trajectoryBodyR = MARS.R;
      } else if (localT < 0.64) {
        regime = 'helio';
        body = EARTH;
        isruPct = 100;
        returnCruiseT = (localT - 0.32) / 0.32;
        missionDays = 185.25 + surfaceStayDays + returnCruiseT * 179.5;
        maneuverClock = `D+${Math.floor(missionDays)}`;
        const endAsc = this.marsAscentTape.keyframes[this.marsAscentTape.keyframes.length - 1].ship;
        ship = {
          ...endAsc,
          enginesOn: false,
          throttle: 0,
          speed: 21_500 + returnCruiseT * 11_200,
          mach: 0,
          q: 0,
          gForce: this.settings.spinGravity ? 0.12 : 0,
          alt: 0
        };
        deltaVKms = 5.82;
        distanceLabel = `${((1 - returnCruiseT) * 210).toFixed(1)} mln km do Ziemi`;
        activeEvent = { code: 'RETURN_CRUISE', label: 'PRZELOT POWROTNY DO ZIEMI (180 DNI)' };
      } else {
        regime = 'earth';
        body = EARTH;
        isruPct = 100;
        const subT = (localT - 0.64) / 0.36;
        const tQuery = lerp(this.earthReturnTape.tStart, this.earthReturnTape.tEnd, subT);
        const kf = sampleTape(this.earthReturnTape, tQuery);
        ship = kf.ship;
        chopsticksClosed = kf.chopsticksClosed || 0;
        maneuverClock = formatTClock(tQuery);
        missionDays = 185.25 + surfaceStayDays + 179.5 + tQuery / 86400;
        deltaVKms = (kf.ship.deltaV || 0) / 1000;
        burnIntensity = ship.enginesOn ? ship.throttle : 0;
        activeEvent = getLatestEvent(this.earthReturnTape.events, tQuery);
        trajectorySamples = this.earthReturnTape.keyframes;
        trajectoryBodyR = EARTH.R;
        subLabel = kf.mode === 'CAUGHT' ? 'STARSHIP ZŁAPANY NA STARBASE!' : 'POWRÓT · WEJŚCIE & CHOPSTICK CATCH';
        distanceLabel =
          kf.mode === 'CAUGHT'
            ? 'Starbase Tower · Złapany (92 m)'
            : `Boca Chica Entry · ${(ship.alt / 1000).toFixed(1)} km`;
      }
    }

    // Format Mission Clock: D+NNN · hh:mm
    const wholeDays = Math.floor(missionDays);
    const remHoursFloat = (missionDays - wholeDays) * 24;
    const hh = Math.floor(remHoursFloat);
    const mm = Math.floor((remHoursFloat - hh) * 60);
    const metClock = `D+${String(wholeDays).padStart(3, '0')} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

    const win = LAUNCH_WINDOWS[this.settings.windowIndex] || LAUNCH_WINDOWS[0];
    const currentDate = new Date(win.epochMs + missionDays * 86400 * 1000).toISOString().slice(0, 10);
    const returnWindowDay = Math.round(185 + surfaceStayDays);
    const daysToReturn = Math.max(0, Math.round(returnWindowDay - missionDays));

    return {
      u: this.u,
      warp: this.warp,
      phase,
      subLabel,
      localT,
      regime,
      body,
      cruiseT,
      returnCruiseT,
      missionDays,
      metClock,
      maneuverClock,
      currentDate,
      ship,
      booster,
      tanker,
      chopsticksClosed,
      velocityKms: ship.speed / 1000,
      deltaVKms,
      fuelPct: Math.round(clamp(ship.fuelPct, 0, 100)),
      boosterFuelPct: Math.round(clamp(booster.fuelPct, 0, 100)),
      isruPct,
      distanceLabel,
      burnIntensity,
      daysToReturn,
      returnWindowDay,
      activeFail,
      activeEvent,
      trajectorySamples,
      trajectoryBodyR,
      eval: ev,
      settings: this.settings
    };
  }
}

function nextPhaseAutoReset(nextPhase, prevIdx) {
  return nextPhase.index !== prevIdx && nextPhase.safeLandingReset;
}

function formatTClock(tSec) {
  const sign = tSec < 0 ? 'T−' : 'T+';
  const a = Math.abs(tSec);
  const h = Math.floor(a / 3600);
  const m = Math.floor((a % 3600) / 60);
  const s = Math.floor(a % 60);
  const pad = (n) => String(n).padStart(2, '0');
  return `${sign}${pad(h)}:${pad(m)}:${pad(s)}`;
}
