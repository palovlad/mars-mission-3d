/**
 * FailureEvaluator — maps user settings sliders to physical mission outcomes & 3D fail states.
 * Defaults (thrust=100%, cargo=100t, isru=100%, entryAngle=-12.5°) guarantee a nominal happy path.
 */
export const DEFAULT_SETTINGS = Object.freeze({
  thrustPct: 100,
  cargoTons: 100,
  isruRatePct: 100,
  entryAngleDeg: -12.5,
  spinGravity: true,
  windowIndex: 0
});

export const LAUNCH_WINDOWS = [
  { label: 'Listopad 2026', startDate: '2026-11-18', epochMs: Date.UTC(2026, 10, 18, 14, 0, 0) },
  { label: 'Styczeń 2029', startDate: '2029-01-06', epochMs: Date.UTC(2029, 0, 6, 9, 30, 0) },
  { label: 'Marzec 2031', startDate: '2031-02-25', epochMs: Date.UTC(2031, 1, 25, 18, 15, 0) },
  { label: 'Maj 2033', startDate: '2033-04-16', epochMs: Date.UTC(2033, 3, 16, 6, 45, 0) }
];

export function evaluateMissionSettings(settings) {
  const { thrustPct, cargoTons, isruRatePct, entryAngleDeg } = settings;

  const lowThrust = thrustPct < 65;
  const steepEntry = entryAngleDeg < -16.5;
  const shallowEntry = entryAngleDeg > -9.0;
  // Rocket equation margin: heavy cargo (>125t) or moderately heavy cargo with reduced engine efficiency
  const overweightReturn = cargoTons > 125 || (cargoTons > 112 && thrustPct < 78);
  const slowIsru = isruRatePct < 75;

  const warnings = [];
  let primaryFail = null; // null | 'STEEP_BURNUP' | 'SHALLOW_SKIP' | 'LOW_THRUST_CRASH' | 'NO_RETURN_FUEL'

  // Chronological failure precedence along mission timeline:
  // In Phase 4 (Mars EDL), entry angle happens first, then terminal landing burn (thrust).
  if (steepEntry) {
    primaryFail = {
      code: 'STEEP_BURNUP',
      triggerPhase: 3, // Phase index 3 = Mars EDL (0-based)
      triggerLocalT: 0.32,
      title: 'SPALENIE W ATMOSFERZE MARSA',
      desc: `Zbyt stromy kąt wejścia (${entryAngleDeg.toFixed(1)}° < -16.5°) — przeciążenie cieplne niszczy osłonę termiczną podczas EDL.`
    };
  } else if (shallowEntry) {
    primaryFail = {
      code: 'SHALLOW_SKIP',
      triggerPhase: 3,
      triggerLocalT: 0.38,
      title: 'ODBICIE OD ATMOSFERY (SKIP-OUT)',
      desc: `Zbyt płytki kąt wejścia (${entryAngleDeg.toFixed(1)}° > -9.0°) — Starship odbija się od górnych warstw atmosfery w przestrzeń kosmiczną.`
    };
  } else if (lowThrust) {
    primaryFail = {
      code: 'LOW_THRUST_CRASH',
      triggerPhase: 3,
      triggerLocalT: 0.78,
      title: 'KATASTROFA PRZY LĄDOWANIU — MARSJAŃSKI ZŁOM',
      desc: `Za niska siła ciągu (${thrustPct}% < 65%) — brak ciągu na wyhamowanie flip-and-burn; statek rozbija się o regolit.`
    };
  } else if (overweightReturn) {
    primaryFail = {
      code: 'NO_RETURN_FUEL',
      triggerPhase: 5, // Phase index 5 = Return & Landing
      triggerLocalT: 0.24,
      title: 'BRAK PALIWA NA POWRÓT (DRY ORBIT)',
      desc: `Zbyt duża masa cargo (${cargoTons} t) wyczerpuje budżet Δv podczas ucieczki z Marsa — statek dryfuje bez paliwa.`
    };
  }

  const windowSlipDays = slowIsru ? 780 : 0; // +25.6 months synodic penalty
  if (slowIsru) {
    warnings.push({
      code: 'SLOW_ISRU_DELAY',
      title: 'OPÓŹNIENIE OKNA POWROTNEGO (+26 MIES.)',
      desc: `Zbyt wolne tempo ISRU (${isruRatePct}% < 75%) — produkcja Sabatiera nie zdąży na pierwsze okno; przymusowe czekanie kolejnej synodyki (+780 dni).`
    });
  }

  const isSettingsDefault =
    thrustPct === DEFAULT_SETTINGS.thrustPct &&
    cargoTons === DEFAULT_SETTINGS.cargoTons &&
    isruRatePct === DEFAULT_SETTINGS.isruRatePct &&
    Math.abs(entryAngleDeg - DEFAULT_SETTINGS.entryAngleDeg) < 0.01;

  return {
    isNominal: !primaryFail && !slowIsru,
    isSettingsDefault,
    lowThrust,
    steepEntry,
    shallowEntry,
    overweightReturn,
    slowIsru,
    windowSlipDays,
    primaryFail,
    warnings
  };
}
