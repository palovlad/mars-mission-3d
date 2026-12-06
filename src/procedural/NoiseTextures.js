import * as THREE from 'three';

/**
 * Deterministic 2D hash & Fractal Brownian Motion (FBM) for offline procedural planet textures.
 * Zero external assets, < 35 ms total generation time on mobile CPUs.
 */
function hash2(x, y, seed = 42) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x, y, periodX, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;

  const a = hash2(x0, yi, seed);
  const b = hash2(x1, yi, seed);
  const c = hash2(x0, yi + 1, seed);
  const d = hash2(x1, yi + 1, seed);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmPeriodic(u, v, octaves = 5, baseFreq = 6, seed = 42) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;

  for (let i = 0; i < octaves; i++) {
    sum += amp * smoothNoise(u * freq, v * (freq * 0.5), freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function makeFallbackDataTexture(r, g, b) {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createEarthTextures() {
  try {
    const w = 512;
    const h = 256;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = w;
    colorCanvas.height = h;
    const ctx = colorCanvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d = img.data;

    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = w;
    cloudCanvas.height = h;
    const cCtx = cloudCanvas.getContext('2d');
    const cImg = cCtx.createImageData(w, h);
    const cd = cImg.data;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const lat = Math.abs(v - 0.5) * 2; // 0 equator -> 1 poles
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const idx = (y * w + x) * 4;

        const warp = fbmPeriodic(u, v, 3, 4, 101) * 0.12;
        const elev = fbmPeriodic((u + warp) % 1, v, 5, 6, 17) - lat * 0.08;
        const moisture = fbmPeriodic(u, v, 4, 8, 89);

        let r, g, b;
        // Polar ice caps
        if (lat > 0.84 + (elev - 0.5) * 0.16) {
          r = 236;
          g = 244;
          b = 252;
        } else if (elev < 0.49) {
          // Deep to shallow ocean
          const depth = Math.max(0, Math.min(1, elev / 0.49));
          r = Math.round(8 + depth * 22);
          g = Math.round(32 + depth * 72);
          b = Math.round(78 + depth * 105);
        } else {
          // Land biomes
          const landH = (elev - 0.49) / 0.51;
          if (landH > 0.58) {
            // High mountains / snow peaks
            r = 158;
            g = 154;
            b = 148;
          } else if (moisture < 0.42 && lat < 0.55) {
            // Subtropical desert (Sahara / Outback tones)
            r = 194;
            g = 166;
            b = 112;
          } else {
            // Forests & plains
            r = Math.round(38 + landH * 65);
            g = Math.round(98 + moisture * 46 - landH * 22);
            b = Math.round(42 + landH * 28);
          }
        }

        d[idx] = r;
        d[idx + 1] = g;
        d[idx + 2] = b;
        d[idx + 3] = 255;

        // Procedural swirling cloud bands
        const cloudN = fbmPeriodic((u + Math.sin(v * Math.PI * 3) * 0.06 + 1) % 1, v, 4, 8, 313);
        const cloudAlpha = cloudN > 0.52 ? Math.min(220, Math.round(((cloudN - 0.52) / 0.35) * 235)) : 0;
        cd[idx] = 255;
        cd[idx + 1] = 255;
        cd[idx + 2] = 255;
        cd[idx + 3] = cloudAlpha;
      }
    }

    ctx.putImageData(img, 0, 0);
    cCtx.putImageData(cImg, 0, 0);

    const map = new THREE.CanvasTexture(colorCanvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;

    const clouds = new THREE.CanvasTexture(cloudCanvas);
    clouds.colorSpace = THREE.SRGBColorSpace;
    clouds.wrapS = THREE.RepeatWrapping;

    return { map, clouds };
  } catch {
    return {
      map: makeFallbackDataTexture(38, 110, 190),
      clouds: makeFallbackDataTexture(255, 255, 255)
    };
  }
}

export function createMarsTextures() {
  try {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d = img.data;

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = w;
    bumpCanvas.height = h;
    const bCtx = bumpCanvas.getContext('2d');
    const bImg = bCtx.createImageData(w, h);
    const bd = bImg.data;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const lat = Math.abs(v - 0.5) * 2;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const idx = (y * w + x) * 4;

        const terrain = fbmPeriodic(u, v, 5, 6, 509);
        const basalt = fbmPeriodic(u, v, 4, 10, 733);
        const detail = fbmPeriodic(u, v, 3, 24, 911);

        let r, g, b;
        if (lat > 0.88 + (terrain - 0.5) * 0.1) {
          // Polar CO2 & water ice cap
          r = 238;
          g = 228;
          b = 220;
        } else if (basalt < 0.41) {
          // Dark basaltic regions (Syrtis Major / Mare Erythraeum)
          r = Math.round(108 + terrain * 42);
          g = Math.round(56 + terrain * 26);
          b = Math.round(42 + terrain * 18);
        } else {
          // Ferric oxide ochre regolith & bright dust plains
          r = Math.round(176 + terrain * 64 + (detail - 0.5) * 18);
          g = Math.round(84 + terrain * 48 + (detail - 0.5) * 12);
          b = Math.round(48 + terrain * 28);
        }

        d[idx] = Math.max(0, Math.min(255, r));
        d[idx + 1] = Math.max(0, Math.min(255, g));
        d[idx + 2] = Math.max(0, Math.min(255, b));
        d[idx + 3] = 255;

        const hVal = Math.max(0, Math.min(255, Math.round((terrain * 0.75 + detail * 0.25) * 255)));
        bd[idx] = hVal;
        bd[idx + 1] = hVal;
        bd[idx + 2] = hVal;
        bd[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    bCtx.putImageData(bImg, 0, 0);

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;

    const bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;

    return { map, bumpMap };
  } catch {
    return {
      map: makeFallbackDataTexture(198, 92, 52),
      bumpMap: null
    };
  }
}

export function createSoftGlowTexture() {
  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.28, 'rgba(255, 245, 225, 0.75)');
    grad.addColorStop(0.65, 'rgba(255, 200, 140, 0.22)');
    grad.addColorStop(1.0, 'rgba(255, 160, 100, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  } catch {
    return makeFallbackDataTexture(255, 255, 255);
  }
}
