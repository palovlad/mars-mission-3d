/**
 * Planetary constants, atmospheric models, aerodynamics, and full-scale Starship Block 2 / Raptor 3 parameters.
 * Adapted from palovlad/studious-doodle (1 unit = 1 meter) and extended to Earth + Mars + Interplanetary scales.
 */

export const G0 = 9.80665;
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export const EARTH = Object.freeze({
  name: 'EARTH',
  R: 6_371_000,
  mu: 3.986004418e14,
  rho0: 1.225,
  scaleHeight: 8_500,
  pScaleHeight: 8_400,
  maxAtmoAlt: 150_000,
  omega: 7.2921159e-5
});

export const MARS = Object.freeze({
  name: 'MARS',
  R: 3_389_500,
  mu: 4.282837e13,
  rho0: 0.020,
  scaleHeight: 11_100,
  pScaleHeight: 11_100,
  maxAtmoAlt: 130_000,
  omega: 7.088218e-5
});

export const VEHICLE = Object.freeze({
  superHeavy: {
    height: 71,
    radius: 4.5,
    dryMass: 200_000,
    propMass: 3_600_000,
    engines: 33,
    thrustSL: 92_000_000,   // ~92 MN (33x Raptor 3 sea-level)
    thrustVac: 98_500_000,  // ~98.5 MN
    ispSL: 330,
    ispVac: 350,
    minThrottle: 0.35
  },
  starship: {
    height: 50,
    radius: 4.5,
    dryMass: 115_000,
    propMass: 1_500_000,
    engines: 6,
    slEngines: 3,
    thrustSL: 14_200_000,   // ~14.2 MN
    thrustVac: 15_800_000,  // ~15.8 MN
    ispSL: 335,
    ispVac: 382,
    areaAxial: Math.PI * 4.5 * 4.5,
    areaBelly: 50 * 9.8,
    minThrottle: 0.25
  },
  starbase: {
    padHeight: 18,     // OLM ring surface above ground
    catchHeight: 92,   // Chopsticks catch pin height above ground
    towerHeight: 146,  // OLIT Mechazilla lattice tower height
    towerX: -19,
    catchX: -8         // Catch alignment offset from OLM center (0, R_EARTH)
  },
  targetLeoAlt: 200_000
});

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

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function airDensity(body, h) {
  if (h > body.maxAtmoAlt) return 0;
  return body.rho0 * Math.exp(-Math.max(h, 0) / body.scaleHeight);
}

export function pressureRatio(body, h) {
  if (h > body.maxAtmoAlt) return 0;
  return Math.exp(-Math.max(h, 0) / body.pScaleHeight);
}

export function speedOfSound(body, h) {
  const hc = Math.max(0, h);
  if (body.name === 'MARS') {
    const T = Math.max(145, 214 - 0.0009 * Math.min(hc, 80_000));
    return Math.sqrt(1.29 * 188.92 * T);
  }
  let T;
  if (hc < 11_000) T = 288.15 - 0.0065 * hc;
  else if (hc < 20_000) T = 216.65;
  else if (hc < 47_000) T = 216.65 + 0.0012 * (hc - 20_000);
  else if (hc < 51_000) T = 270.65;
  else if (hc < 86_000) T = Math.max(186.9, 270.65 - 0.0024 * (hc - 51_000));
  else T = 186.9;
  return Math.sqrt(1.4 * 287.05 * T);
}

export function dragCoefficient(mach, bellyFlop = false) {
  if (bellyFlop) {
    // Broadside cylinder + 4 aerodynamic flaps crossflow drag
    if (mach < 0.8) return 1.15;
    if (mach < 1.4) return 1.15 + ((mach - 0.8) / 0.6) * 0.35;
    if (mach < 4.0) return 1.50 - ((mach - 1.4) / 2.6) * 0.15;
    return 1.35;
  }
  // Axial rocket transonic wave-drag curve (ported from studious-doodle)
  if (mach < 0.8) return 0.28;
  if (mach < 1.1) return 0.28 + ((mach - 0.8) / 0.3) * 0.47;
  if (mach < 2.0) return 0.75 - ((mach - 1.1) / 0.9) * 0.32;
  if (mach < 5.0) return 0.43 - ((mach - 2.0) / 3.0) * 0.18;
  return 0.25;
}

export function liftCoefficient(aoaRad, mach, bellyFlop = false) {
  if (!bellyFlop) return 0;
  // Hypersonic Newtonian / flap-modulated crossflow lift-to-drag (~0.42 L/D at 70° pitch)
  const eff = Math.sin(aoaRad) * Math.cos(aoaRad);
  const machFactor = mach > 2.5 ? 0.52 : 0.38;
  return machFactor * (0.85 + 0.35 * Math.abs(eff));
}

export function gravityAt(body, r) {
  return body.mu / (r * r);
}

export function localFrame(pos) {
  const r = Math.hypot(pos.x, pos.y);
  const up = { x: pos.x / r, y: pos.y / r };
  const east = { x: up.y, y: -up.x };
  return { up, east, r };
}

export function attitudeVector(pos, pitch) {
  const { up, east } = localFrame(pos);
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  return { x: east.x * c + up.x * s, y: east.y * c + up.y * s };
}

export function orbitApsides(body, pos, vel) {
  const r = Math.hypot(pos.x, pos.y);
  const v2 = vel.x * vel.x + vel.y * vel.y;
  const energy = v2 / 2 - body.mu / r;
  const h = pos.x * vel.y - pos.y * vel.x;
  const e = Math.sqrt(Math.max(0, 1 + (2 * energy * h * h) / (body.mu * body.mu)));
  if (energy >= 0) {
    return { apo: Infinity, peri: (h * h) / body.mu / (1 + e) - body.R, energy, ecc: e };
  }
  const a = -body.mu / (2 * energy);
  return { apo: a * (1 + e) - body.R, peri: a * (1 - e) - body.R, energy, ecc: e };
}
