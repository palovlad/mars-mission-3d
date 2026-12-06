import { DEFAULT_SETTINGS, LAUNCH_WINDOWS } from './constants.js';

export { DEFAULT_SETTINGS, LAUNCH_WINDOWS };

/**
 * FailureEvaluator — combines user slider settings with real physics tape outcomes.
 */
export function evaluateMissionSettings(settings, tapeOutcomes = null) {
  const { thrustPct, cargoTons, isruRatePct, entryAngleDeg } = settings;

  const lowThrust = thrustPct < 65;
  const steepEntry = entryAngleDeg < -16.5;
  const shallowEntry = entryAngleDeg > -9.0;
  const overweightReturn = cargoTons > 125 || (cargoTons > 112 && thrustPct < 78);
  const slowIsru = isruRatePct < 75;

  const warnings = [];
  let primaryFail = null;

  // Prefer actual physics integrator fail detections when tapes are supplied
  if (tapeOutcomes?.marsEdlFail) {
    primaryFail = {
      ...tapeOutcomes.marsEdlFail,
      triggerPhase: 3
    };
  } else if (steepEntry) {
    primaryFail = {
      code: 'STEEP_BURNUP',
      triggerPhase: 3,
      triggerLocalT: 0.30,
      title: 'SPALENIE W ATMOSFERZE MARSA',
      desc: `Zbyt stromy kąt wejścia (${entryAngleDeg.toFixed(1)}° < -16.5°) — przeciążenie cieplne niszczy osłonę TPS podczas EDL.`
    };
  } else if (shallowEntry) {
    primaryFail = {
      code: 'SHALLOW_SKIP',
      triggerPhase: 3,
      triggerLocalT: 0.38,
      title: 'ODBICIE OD ATMOSFERY (SKIP-OUT)',
      desc: `Zbyt płytki kąt wejścia (${entryAngleDeg.toFixed(1)}° > -9.0°) — Starship odbija się od atmosfery Marsa w kosmos.`
    };
  } else if (lowThrust) {
    primaryFail = {
      code: 'LOW_THRUST_CRASH',
      triggerPhase: 3,
      triggerLocalT: 0.78,
      title: 'KATASTROFA PRZY LĄDOWANIU — MARSJAŃSKI ZŁOM',
      desc: `Za niska siła ciągu (${thrustPct}% < 65%) — brak ciągu na wyhamowanie flip-and-burn; statek rozbija się o regolit.`
    };
  } else if (tapeOutcomes?.marsAscentFail) {
    primaryFail = {
      ...tapeOutcomes.marsAscentFail,
      triggerPhase: 5
    };
  } else if (overweightReturn) {
    primaryFail = {
      code: 'NO_RETURN_FUEL',
      triggerPhase: 5,
      triggerLocalT: 0.20,
      title: 'BRAK PALIWA NA POWRÓT (DRY ORBIT)',
      desc: `Zbyt duża masa cargo (${cargoTons} t) wyczerpuje budżet Δv podczas ucieczki z Marsa — statek dryfuje bez paliwa.`
    };
  }

  const windowSlipDays = slowIsru ? 780 : 0; // +25.6 months synodic penalty
  if (slowIsru) {
    warnings.push({
      code: 'SLOW_ISRU_DELAY',
      title: 'OPÓŹNIENIE OKNA POWROTNEGO (+26 MIES.)',
      desc: `Zbyt wolne tempo ISRU (${isruRatePct}% < 75%) — reaktor Sabatiera nie zdąży na pierwsze okno; przesunięcie powrotu o +780 dni.`
    });
  }

  if (tapeOutcomes?.boosterLost) {
    warnings.push({
      code: 'BOOSTER_LOST',
      title: 'SUPER HEAVY UTRACONY W ZATOCE',
      desc: `Niska siła ciągu (${thrustPct}%) zwiększyła straty grawitacyjne przy starcie — booster zużył rezerwę paliwa i nie wrócił na wieżę.`
    });
  }

  const isSettingsDefault =
    thrustPct === DEFAULT_SETTINGS.thrustPct &&
    cargoTons === DEFAULT_SETTINGS.cargoTons &&
    isruRatePct === DEFAULT_SETTINGS.isruRatePct &&
    Math.abs(entryAngleDeg - DEFAULT_SETTINGS.entryAngleDeg) < 0.01;

  return {
    isNominal: !primaryFail && !slowIsru && !tapeOutcomes?.boosterLost,
    isSettingsDefault,
    lowThrust,
    steepEntry,
    shallowEntry,
    overweightReturn,
    slowIsru,
    boosterLost: Boolean(tapeOutcomes?.boosterLost),
    windowSlipDays,
    primaryFail,
    warnings
  };
}
