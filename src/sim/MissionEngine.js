import { DEFAULT_SETTINGS, LAUNCH_WINDOWS, evaluateMissionSettings } from './FailureEvaluator.js';

export const PHASES = [
  {
    index: 0,
    uStart: 0.0,
    uEnd: 0.16,
    safeLandingReset: true,
    shortLabel: 'START & TANKOWANIE LEO',
    title: 'Launch & Orbital Refueling',
    desc: 'Start zestawu Super Heavy (33× Raptor) z Ziemi, separacja boostera oraz dokowanie tankera na niskiej orbicie (LEO) w celu napełnienia zbiorników CH₄/LOX.'
  },
  {
    index: 1,
    uStart: 0.16,
    uEnd: 0.25,
    safeLandingReset: false,
    shortLabel: 'TRANS-MARS INJECTION',
    title: 'Trans-Mars Injection (TMI)',
    desc: 'Zapłon 6 silników Raptor na orbicie okołoziemskiej (Δv ≈ 3.6 km/s). Starship wchodzi na eliptyczną trajektorię transferową Hohmanna w stronę Marsa.'
  },
  {
    index: 2,
    uStart: 0.25,
    uEnd: 0.50,
    safeLandingReset: false,
    shortLabel: 'CRUISE (TRANSFER HOHMANNA)',
    title: 'Interplanetary Cruise (6 mies.)',
    desc: 'Półroczny przelot międzyplanetarny w ciszy kosmosu po elipsie Hohmanna. Opcjonalny powolny obrót statku wytwarza mikrograwitację odśrodkową.'
  },
  {
    index: 3,
    uStart: 0.50,
    uEnd: 0.65,
    safeLandingReset: true,
    shortLabel: 'MARS CAPTURE & EDL',
    title: 'Mars Atmospheric Entry, Belly-Flop & Landing',
    desc: 'Wejście w atmosferę Marsa przy 7.5 km/s, hamowanie aerodynamiczne brzuchem (belly-flop 70°) i pionowy manewr flip-and-burn na silnikach Raptor.'
  },
  {
    index: 4,
    uStart: 0.65,
    uEnd: 0.83,
    safeLandingReset: false,
    shortLabel: 'SURFACE OPS + SABATIER ISRU',
    title: 'Surface Operations & Sabatier ISRU',
    desc: 'Operacje na powierzchni Marsa: reaktor Sabatiera (CO₂ + 4H₂ → CH₄ + 2H₂O) oraz elektroliza produkują metan i ciekły tlen na lot powrotny.'
  },
  {
    index: 5,
    uStart: 0.83,
    uEnd: 1.0,
    safeLandingReset: true,
    shortLabel: 'POWRÓT & LĄDOWANIE NA ZIEMI',
    title: 'Mars Ascent, Return Cruise & Earth Landing',
    desc: 'Start z powierzchni Marsa na paliwie z ISRU, okno powrotne do Ziemi, wejście w atmosferę ziemską i precyzyjne lądowanie propulsywne.'
  }
];

export const ALLOWED_WARPS = [0, 1, 10, 100, 1000, 10000];

export class MissionEngine {
  constructor() {
    this.u = 0; // Normalized mission progress [0..1]
    this.warp = 1;
    this.lastNonZeroWarp = 1;
    this.settings = { ...DEFAULT_SETTINGS };
    this.eval = evaluateMissionSettings(this.settings);
    this.onWarpAutoReset = null;
  }

  resetToSuccess() {
    this.settings = {
      ...DEFAULT_SETTINGS,
      windowIndex: this.settings.windowIndex,
      spinGravity: this.settings.spinGravity
    };
    this.eval = evaluateMissionSettings(this.settings);
  }

  updateSetting(key, value) {
    this.settings[key] = value;
    this.eval = evaluateMissionSettings(this.settings);
  }

  setWarp(warpVal) {
    this.warp = warpVal;
    if (warpVal > 0) {
      this.lastNonZeroWarp = warpVal;
    }
  }

  togglePause() {
    if (this.warp === 0) {
      this.warp = this.lastNonZeroWarp || 1;
    } else {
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
        const localT = span > 0 ? Math.max(0, Math.min(1, (clamped - p.uStart) / span)) : 0;
        return { phase: p, localT };
      }
    }
    return { phase: PHASES[0], localT: 0 };
  }

  jumpToPhase(phaseIndex) {
    const target = PHASES[Math.max(0, Math.min(PHASES.length - 1, phaseIndex))];
    this.u = target.uStart + 0.001;
    // Spec requirement: jumping to mission phase auto-resets warp to safe value (1x on landing/docking)
    if (target.safeLandingReset && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
  }

  setNormalizedProgress(newU, isManualScrub = false) {
    const prevPhase = this.getPhaseInfo(this.u).phase.index;
    this.u = Math.max(0, Math.min(1, newU));
    const nextPhaseObj = this.getPhaseInfo(this.u).phase;

    if (isManualScrub && nextPhaseObj.index !== prevPhase && nextPhaseObj.safeLandingReset && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
  }

  step(realDt) {
    if (this.warp === 0 || this.u >= 1) return;

    const prevInfo = this.getPhaseInfo(this.u);
    const phaseIdx = prevInfo.phase.index;

    /**
     * Phase-calibrated progression rate so that:
     * 1) In Cruise (u span = 0.25 = 6 months), warp 10,000x completes 6 months in ~30 seconds (du/dt = 0.25 / 30 = 0.008333/s),
     *    matching spec requirement: `cruise = 6 mies. w ~30 s przy 10 000×`.
     * 2) Log steps 1x..10000x give smooth responsive progression across both orbital wait phases and dynamic maneuvers.
     */
    let duPerSec = 0;
    if (phaseIdx === 2 || phaseIdx === 4) {
      // Long multi-month phases (Cruise = 180d, Surface ISRU = 550d)
      // Log-assisted scaling so 10,000x = 30s for Cruise, 1,000x = 60s, 100x = 120s, 10x = 240s, 1x = real-feel slow drift
      const rateTable = {
        1: 0.25 / 600,
        10: 0.25 / 210,
        100: 0.25 / 100,
        1000: 0.25 / 52,
        10000: 0.25 / 30
      };
      duPerSec = rateTable[this.warp] || (0.25 / 600) * this.warp;
    } else {
      // Dynamic maneuver phases (Launch/Refuel, TMI, Mars EDL, Return Landing)
      // At 1x each maneuver takes ~22s of smooth real-time choreography
      const span = prevInfo.phase.uEnd - prevInfo.phase.uStart;
      const multTable = {
        1: 1,
        10: 2.5,
        100: 5.0,
        1000: 9.0,
        10000: 14.0
      };
      duPerSec = (span / 22) * (multTable[this.warp] || 1);
    }

    this.u = Math.min(1, this.u + duPerSec * realDt);

    // Auto-drop dangerous high warp (>1x) when entering Mars EDL or Return Landing
    const nextInfo = this.getPhaseInfo(this.u);
    if (nextInfo.phase.index !== phaseIdx && nextInfo.phase.safeLandingReset && this.warp > 1) {
      this.setWarp(1);
      if (this.onWarpAutoReset) this.onWarpAutoReset(1);
    }
  }

  /**
   * Computes complete instantaneous mission telemetry, clock, fuel, ISRU, and active 3D fail state.
   */
  getSnapshot() {
    const { phase, localT } = this.getPhaseInfo(this.u);
    const ev = this.eval;
    const surfaceStayDays = 550 + ev.windowSlipDays; // 550d nominal + 780d if ISRU too slow

    // Mission Elapsed Days (D+NNN)
    let missionDays = 0;
    if (phase.index === 0) {
      missionDays = localT * 5.0; // D+0 to D+5 (LEO launch + 5 tanker flights)
    } else if (phase.index === 1) {
      missionDays = 5.0 + localT * 0.4; // TMI burn day 5
    } else if (phase.index === 2) {
      missionDays = 5.4 + localT * 179.6; // 180-day Hohmann transfer -> D+185
    } else if (phase.index === 3) {
      missionDays = 185.0 + localT * 0.25; // Mars EDL (~6 hours capture to pad)
    } else if (phase.index === 4) {
      missionDays = 185.25 + localT * surfaceStayDays; // Surface Ops + Sabatier ISRU
    } else {
      missionDays = 185.25 + surfaceStayDays + localT * 180.0; // Return 180d transfer + landing
    }

    // Check if primary fail state has already been triggered at current timeline point
    let activeFail = null;
    if (ev.primaryFail) {
      const f = ev.primaryFail;
      if (phase.index > f.triggerPhase || (phase.index === f.triggerPhase && localT >= f.triggerLocalT)) {
        activeFail = f;
      }
    }

    // If destroyed at Mars EDL, freeze mission progress metrics appropriately on Mars wreck/skip
    const isDestroyedOnMars =
      activeFail && (activeFail.code === 'STEEP_BURNUP' || activeFail.code === 'LOW_THRUST_CRASH');
    const isSkippedIntoSpace = activeFail && activeFail.code === 'SHALLOW_SKIP';
    const isStrandedReturn = activeFail && activeFail.code === 'NO_RETURN_FUEL';

    // Telemetry calculations: Velocity (km/s), Delta-v (km/s), Propellant (%), ISRU (%), Distance label
    let velocityKms = 0;
    let deltaVKms = 0;
    let fuelPct = 100;
    let isruPct = 0;
    let distanceLabel = '0 km';
    let burnIntensity = 0; // 0..1 for Raptor plume & audio

    const cargoPenalty = Math.max(0, (this.settings.cargoTons - 100) * 0.35);
    const thrustPenalty = Math.max(0, (100 - this.settings.thrustPct) * 0.55);

    switch (phase.index) {
      case 0: {
        // Ascent (0..0.32), stage sep (0.32..0.48), tanker docking & refuel (0.48..1.0)
        if (localT < 0.35) {
          const p = localT / 0.35;
          velocityKms = p * 7.8;
          deltaVKms = p * 9.3;
          fuelPct = Math.round(Math.max(14, 100 - p * 84));
          distanceLabel = `${Math.round(p * 220)} km (Wznoszenie)`;
          burnIntensity = 1.0;
        } else if (localT < 0.52) {
          velocityKms = 7.8;
          deltaVKms = 9.3;
          fuelPct = 16;
          distanceLabel = '280 km (LEO · Separacja)';
          burnIntensity = 0.35;
        } else {
          const refuelP = (localT - 0.52) / 0.48;
          const tankerNum = Math.min(5, Math.floor(refuelP * 5) + 1);
          velocityKms = 7.78;
          deltaVKms = 0.12;
          fuelPct = Math.round(16 + refuelP * 84);
          distanceLabel = `380 km (LEO · Tanker ${tankerNum}/5)`;
          burnIntensity = 0.0;
        }
        break;
      }
      case 1: {
        // Trans-Mars Injection
        const burnP = Math.min(1, localT / 0.72);
        velocityKms = 7.78 + burnP * 3.62;
        deltaVKms = burnP * 3.62;
        fuelPct = Math.max(18, Math.round(100 - burnP * (62 + cargoPenalty * 0.35)));
        distanceLabel = `${Math.round(400 + localT * localT * 68000).toLocaleString('pl-PL')} km od Ziemi`;
        burnIntensity = localT < 0.72 ? 0.95 : 0.0;
        break;
      }
      case 2: {
        // Hohmann Cruise (heliocentric speed ~32.7 km/s near Earth -> ~21.5 km/s near Mars)
        velocityKms = 32.7 - localT * 11.2;
        deltaVKms = 0.05; // Mid-course correction
        fuelPct = Math.max(10, Math.round(38 - cargoPenalty * 0.35 - thrustPenalty * 0.25));
        const mlnKm = (0.1 + localT * 224.9).toFixed(1);
        distanceLabel = `${mlnKm} mln km (Heliocentr.)`;
        burnIntensity = 0.0;
        break;
      }
      case 3: {
        // Mars Capture & EDL
        if (isSkippedIntoSpace) {
          velocityKms = 6.4;
          deltaVKms = 0.0;
          fuelPct = Math.max(5, Math.round(32 - cargoPenalty * 0.3));
          distanceLabel = 'Ucieczka heliocentryczna!';
          burnIntensity = 0.0;
        } else if (isDestroyedOnMars) {
          velocityKms = 0.0;
          deltaVKms = 0.65;
          fuelPct = 0;
          distanceLabel = '0 km (Wrak na Marsie)';
          burnIntensity = 0.0;
        } else if (localT < 0.68) {
          // Aero entry & belly-flop
          const aeroP = localT / 0.68;
          velocityKms = 7.5 - aeroP * 6.85;
          deltaVKms = 0.0;
          fuelPct = Math.max(12, Math.round(36 - cargoPenalty * 0.3));
          distanceLabel = `${Math.round((1 - aeroP) * 115 + 4)} km nad Marsem`;
          burnIntensity = 0.0;
        } else {
          // Flip-and-burn landing
          const landP = (localT - 0.68) / 0.32;
          velocityKms = Math.max(0, (1 - landP) * 0.65);
          deltaVKms = landP * 0.68;
          fuelPct = Math.max(2, Math.round((36 - cargoPenalty * 0.3) * (1 - landP * 0.85) - thrustPenalty * 0.4));
          distanceLabel = landP > 0.96 ? '0.0 km (Arcadia Planitia)' : `${((1 - landP) * 4.0).toFixed(1)} km nad Marsem`;
          burnIntensity = landP < 0.96 ? 0.9 : 0.0;
        }
        break;
      }
      case 4: {
        // Surface Ops + Sabatier ISRU
        if (isDestroyedOnMars) {
          velocityKms = 0;
          deltaVKms = 0;
          fuelPct = 0;
          isruPct = 0;
          distanceLabel = 'Misja przerwana (Wrak)';
        } else if (isSkippedIntoSpace) {
          velocityKms = 19.8;
          deltaVKms = 0;
          fuelPct = 5;
          isruPct = 0;
          distanceLabel = 'Dryf poza orbitą Marsa';
        } else {
          velocityKms = 0;
          deltaVKms = 0;
          // At nominal window (550d), ISRU reaches 100% if rate >= 75%. If slowIsru, extra synodic stay completes fill.
          const rawIsru = ev.slowIsru
            ? Math.min(100, localT * (this.settings.isruRatePct / 75) * 1.45 * 100)
            : Math.min(100, localT * (this.settings.isruRatePct / 75) * 100);
          isruPct = Math.round(rawIsru);
          fuelPct = isruPct;
          distanceLabel = 'Baza Mars · Arcadia Planitia';
        }
        burnIntensity = 0;
        break;
      }
      case 5: {
        // Return & Earth Landing
        isruPct = isDestroyedOnMars || isSkippedIntoSpace ? 0 : 100;
        if (isDestroyedOnMars) {
          velocityKms = 0;
          deltaVKms = 0;
          fuelPct = 0;
          distanceLabel = 'Misja zakończona na Marsie';
          burnIntensity = 0;
        } else if (isSkippedIntoSpace) {
          velocityKms = 18.4;
          deltaVKms = 0;
          fuelPct = 0;
          distanceLabel = 'Dryf heliocentryczny';
          burnIntensity = 0;
        } else if (isStrandedReturn) {
          velocityKms = 3.9;
          deltaVKms = 3.8;
          fuelPct = 0;
          distanceLabel = 'Dryf bez paliwa (Orbita)';
          burnIntensity = 0;
        } else if (localT < 0.22) {
          // Mars Ascent + TEI
          const ascP = localT / 0.22;
          velocityKms = ascP * 5.8;
          deltaVKms = ascP * 5.8;
          fuelPct = Math.max(14, Math.round(100 - ascP * (76 + cargoPenalty * 0.5)));
          distanceLabel = `${Math.round(ascP * 1800)} km od Marsa (TEI)`;
          burnIntensity = 0.92;
        } else if (localT < 0.82) {
          // Return Cruise
          const retP = (localT - 0.22) / 0.60;
          velocityKms = 21.8 + retP * 11.0;
          deltaVKms = 5.8;
          fuelPct = Math.max(10, Math.round(24 - cargoPenalty * 0.25));
          distanceLabel = `${((1 - retP) * 210).toFixed(1)} mln km do Ziemi`;
          burnIntensity = 0;
        } else {
          // Earth EDL & Tower Catch / Landing
          const edlP = (localT - 0.82) / 0.18;
          velocityKms = Math.max(0, (1 - edlP) * 11.1);
          deltaVKms = 5.8 + edlP * 0.55;
          fuelPct = Math.max(3, Math.round((14 - cargoPenalty * 0.15) * (1 - edlP * 0.78)));
          distanceLabel = edlP > 0.95 ? '0.0 km (Starbase · Ziemia)' : `${((1 - edlP) * 95).toFixed(1)} km nad Ziemią`;
          burnIntensity = edlP > 0.55 && edlP < 0.96 ? 0.88 : 0;
        }
        break;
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
      localT,
      missionDays,
      metClock,
      currentDate,
      velocityKms,
      deltaVKms,
      fuelPct,
      isruPct,
      distanceLabel,
      burnIntensity,
      daysToReturn,
      returnWindowDay,
      activeFail,
      eval: ev,
      settings: this.settings
    };
  }
}
