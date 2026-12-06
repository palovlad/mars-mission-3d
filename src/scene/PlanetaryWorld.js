import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EARTH, MARS, VEHICLE, clamp } from '../sim/constants.js';
import { createSoftGlowTexture } from '../procedural/NoiseTextures.js';

/**
 * PlanetaryWorld — Full-scale (1 unit = 1 m) Earth & Mars worlds with GLSL sky/atmosphere/planet shaders,
 * high-detail regional terrain caps, Starbase Boca Chica (OLM + Mechazilla Chopsticks), Mars Arcadia Planitia ISRU Base,
 * and Float64 Floating Origin translation so GPU Float32 precision stays sub-millimeter everywhere.
 *
 * Adapted directly from palovlad/studious-doodle/src/gfx/scene.ts & earth.ts.
 */

const NOISE_GLSL = /* glsl */ `
  vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
      i.y + vec4(0.0, i1.y, i2.y, 1.0)) +
      i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  float fbm(vec3 p, float octaves) {
    float sum = 0.0;
    float amp = 0.5;
    float freq = 1.0;
    for (int i = 0; i < 6; i++) {
      if (float(i) >= octaves) break;
      sum += amp * snoise(p * freq);
      freq *= 2.05;
      amp *= 0.5;
    }
    return sum;
  }
`;

const SKY_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDir = wp.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }
`;

const SKY_FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uUp;
  uniform vec3 uSun;
  uniform vec3 uZenithDay;
  uniform vec3 uHorizonDay;
  uniform vec3 uHorizonSpace;
  uniform float uSpace;
  uniform float uHorizon;
  varying vec3 vDir;
  void main() {
    #include <logdepthbuf_fragment>
    vec3 dir = normalize(vDir);
    float e = dot(dir, uUp) - uHorizon;
    vec3 zenith = mix(uZenithDay, vec3(0.0, 0.0, 0.005), smoothstep(0.0, 1.0, pow(uSpace, 0.55)));
    vec3 horizon = mix(uHorizonDay, uHorizonSpace, smoothstep(0.0, 1.0, uSpace));
    float band = mix(0.55, 0.038, uSpace);
    vec3 col = mix(horizon, zenith, smoothstep(0.0, band, max(e, 0.0)));
    if (e < 0.0) col = mix(horizon, horizon * 0.48, smoothstep(0.0, -0.22, e));
    float sd = max(dot(dir, uSun), 0.0);
    col += vec3(1.0, 0.94, 0.84) * (pow(sd, 900.0) * 5.0 + pow(sd, 55.0) * 0.32 + pow(sd, 6.0) * 0.16 * (1.0 - uSpace));
    gl_FragColor = vec4(col, 1.0);
  }
`;

const ATMO_FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uCamRel;
  uniform vec3 uSun;
  uniform vec3 uDayCol;
  uniform vec3 uDuskCol;
  uniform float uR;
  uniform float uThickness;
  uniform float uStrength;
  varying vec3 vDir;
  void main() {
    #include <logdepthbuf_fragment>
    vec3 dir = normalize(vDir);
    float tc = -dot(uCamRel, dir);
    vec3 closest = uCamRel + dir * max(tc, 0.0);
    float d = length(closest);
    float glow = d < uR ? 0.11 : pow(clamp(1.0 - (d - uR) / uThickness, 0.0, 1.0), 1.85);
    float sunAng = dot(normalize(closest), uSun);
    float lit = smoothstep(-0.32, 0.18, sunAng);
    vec3 col = mix(uDuskCol, uDayCol, smoothstep(-0.06, 0.36, sunAng));
    float edge = d > uR ? pow(clamp(1.0 - (d - uR) / (uThickness * 0.25), 0.0, 1.0), 3.0) : 0.0;
    col = col * glow * lit * uStrength + (uDayCol * 1.3) * edge * lit * uStrength * 0.55;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const PLANET_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vDir;
  varying vec3 vRel;
  void main() {
    vDir = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vRel = wp.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }
`;

const PLANET_FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uSun;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uCapCos;
  uniform float uTime;
  uniform float uIsMars;
  varying vec3 vDir;
  varying vec3 vRel;
  ${NOISE_GLSL}

  float lodOctaves(vec3 dir, float baseFreq, float maxOct) {
    float fp = max(length(fwidth(dir)), 1e-6);
    return clamp(log2(0.5 / (baseFreq * fp)) + 1.0, 2.0, maxOct);
  }

  void main() {
    #include <logdepthbuf_fragment>
    vec3 dir = normalize(vDir);
    // Pad sits at +Y pole (0,1,0) of sphere
    if (dir.y > uCapCos) discard;

    float dist = length(vRel);
    vec3 V = -vRel / max(dist, 1.0);
    float oct = lodOctaves(dir, 1.8, 6.0);
    float lat = abs(dir.y);

    vec3 col;
    float specAmt = 0.0;

    if (uIsMars < 0.5) {
      // Procedural Earth: oceans, continents, clouds, polar ice
      float warp = fbm(dir * 1.4, min(oct, 3.0)) * 0.22;
      float h = fbm(dir * 2.2 + vec3(warp, 1.3, -warp), oct) + 0.04;
      // Keep Boca Chica coast (near +Y, x>0 ocean, x<0 land) continuous with RegionCap
      float capCoastBias = smoothstep(0.95, 0.999, dir.y) * (-dir.x * 8.0);
      h += capCoastBias;

      float aa = max(fwidth(h), 1e-3);
      float land = smoothstep(-aa, aa, h);
      float moist = fbm(dir * 3.1 + vec3(7.0), min(oct, 3.0)) * 0.5 + 0.5 - lat * 0.25;
      float depth = clamp(-h * 3.0, 0.0, 1.0);
      vec3 sea = mix(vec3(0.05, 0.34, 0.44), vec3(0.01, 0.06, 0.20), sqrt(depth));

      float e = clamp(h * 2.2, 0.0, 1.0);
      vec3 forest = vec3(0.06, 0.19, 0.05);
      vec3 grass = vec3(0.22, 0.34, 0.10);
      vec3 desert = vec3(0.72, 0.56, 0.34);
      vec3 rock = vec3(0.38, 0.34, 0.30);
      float dry = smoothstep(0.54, 0.34, moist) * (1.0 - smoothstep(0.55, 0.75, lat));
      vec3 landCol = mix(grass, forest, smoothstep(0.45, 0.7, moist));
      landCol = mix(landCol, desert, dry);
      landCol = mix(landCol, rock, smoothstep(0.38, 0.65, e));
      landCol = mix(vec3(0.74, 0.68, 0.52), landCol, smoothstep(0.0, 0.018, h));
      col = mix(sea, landCol, land);

      float ice = lat > 0.80 ? smoothstep(0.84, 0.91, lat + snoise(dir * 10.0) * 0.04) : 0.0;
      col = mix(col, vec3(0.93, 0.95, 0.98), ice);
      specAmt = (1.0 - land) * (1.0 - ice);

      // Drifting clouds (clear near Starbase cap)
      float cn = fbm(dir * 4.2 + vec3(uTime * 0.004, 0.0, 0.0), min(oct, 4.0)) * 0.5 + 0.5;
      float cloud = smoothstep(0.56, 0.82, cn) * smoothstep(0.996, 0.96, dir.y);
      col = mix(col, vec3(0.96, 0.97, 0.99), cloud * 0.78);
      specAmt *= (1.0 - cloud * 0.85);
    } else {
      // Procedural Mars: ferric regolith, dark basaltic plains, craters, polar caps
      float terr = fbm(dir * 2.5 + vec3(4.2, -1.5, 2.1), oct);
      float basalt = fbm(dir * 3.8 + vec3(-3.1, 5.2, 0.8), min(oct, 4.0));
      vec3 ochre = mix(vec3(0.56, 0.24, 0.13), vec3(0.82, 0.42, 0.23), terr * 0.5 + 0.5);
      vec3 darkBasalt = vec3(0.34, 0.17, 0.12);
      col = mix(darkBasalt, ochre, smoothstep(-0.18, 0.16, basalt));
      float ice = lat > 0.86 ? smoothstep(0.88, 0.94, lat + snoise(dir * 12.0) * 0.03) : 0.0;
      col = mix(col, vec3(0.93, 0.88, 0.84), ice);
    }

    // Sunlight + Fresnel ocean reflection + atmospheric distance fog
    float ndl = dot(dir, uSun);
    float diff = smoothstep(-0.08, 0.2, ndl) * max(ndl, 0.0) + 0.07;
    vec3 H = normalize(uSun + V);
    float spec = pow(max(dot(dir, H), 0.0), 48.0) * specAmt * 0.55;
    col = col * diff + vec3(1.0, 0.96, 0.90) * spec;

    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.35));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function box(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function latticeTower(width, height, level) {
  const parts = [];
  const t = 0.65;
  const hw = width / 2;
  for (const [x, z] of [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]]) {
    parts.push(box(t, height, t, x, height / 2, z));
  }
  const diagLen = Math.hypot(width, level);
  const diagAng = Math.atan2(level, width);
  for (let y = level; y <= height + 0.01; y += level) {
    parts.push(box(width, t * 0.65, t * 0.65, 0, y, -hw));
    parts.push(box(width, t * 0.65, t * 0.65, 0, y, hw));
    parts.push(box(t * 0.65, t * 0.65, width, -hw, y, 0));
    parts.push(box(t * 0.65, t * 0.65, width, hw, y, 0));
    for (const z of [-hw, hw]) {
      const d = new THREE.BoxGeometry(diagLen, 0.32, 0.32);
      d.rotateZ(((Math.round(y / level) % 2 === 0) ? 1 : -1) * diagAng);
      d.translate(0, y - level / 2, z);
      parts.push(d);
    }
    for (const x of [-hw, hw]) {
      const d = new THREE.BoxGeometry(0.32, 0.32, diagLen);
      d.rotateX(((Math.round(y / level) % 2 === 0) ? 1 : -1) * diagAng);
      d.translate(x, y - level / 2, 0);
      parts.push(d);
    }
  }
  return mergeGeometries(parts);
}

function makeEdgeFadeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 56, 128, 128, 126);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(1, '#000000');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function makeEarthCapTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  // West (-X) coastal flats, East (+X) Gulf of Mexico ocean, shoreline near u = 0.506
  const grd = g.createLinearGradient(0, 0, 512, 0);
  grd.addColorStop(0.0, '#36542b');
  grd.addColorStop(0.47, '#4d6636');
  grd.addColorStop(0.498, '#b8a982');
  grd.addColorStop(0.510, '#1f6a82');
  grd.addColorStop(0.56, '#0d3f5e');
  grd.addColorStop(1.0, '#07243d');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);

  // Subtle coastal lagoons & sand dunes
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 250;
    const y = Math.random() * 512;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(130, 122, 82, 0.25)' : 'rgba(34, 62, 28, 0.28)';
    g.fillRect(x, y, 6 + Math.random() * 14, 3 + Math.random() * 9);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMarsCapTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#9a492a';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 2 + Math.random() * 16;
    g.fillStyle = Math.random() > 0.45 ? 'rgba(168, 88, 52, 0.22)' : 'rgba(64, 28, 18, 0.22)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PlanetaryWorld {
  constructor(scene) {
    this.scene = scene;
    this.sunDir = new THREE.Vector3(0.48, 0.52, 0.70).normalize();

    this.fog = new THREE.FogExp2(0xb8d6f5, 1.3e-5);
    scene.fog = this.fog;

    // Directional Sun + Hemisphere + Ambient fill
    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 2.75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const sc = this.sunLight.shadow.camera;
    sc.left = -140;
    sc.right = 140;
    sc.top = 140;
    sc.bottom = -140;
    sc.near = 10;
    sc.far = 1200;
    this.sunLight.shadow.bias = -0.0004;
    scene.add(this.sunLight, this.sunLight.target);

    this.hemi = new THREE.HemisphereLight(0xbcd6ff, 0x52463a, 0.85);
    scene.add(this.hemi);
    scene.add(new THREE.AmbientLight(0xffffff, 0.1));

    // Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uUp: { value: new THREE.Vector3(0, 1, 0) },
        uSun: { value: this.sunDir },
        uZenithDay: { value: new THREE.Color(0.15, 0.38, 0.82) },
        uHorizonDay: { value: new THREE.Color(0.70, 0.84, 0.96) },
        uHorizonSpace: { value: new THREE.Color(0.015, 0.025, 0.05) },
        uSpace: { value: 0 },
        uHorizon: { value: 0 }
      },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2.5e7, 40, 24), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // Earth Group (Globe + Atmo + RegionCap + Starbase)
    this.earthGlobeGroup = new THREE.Group();
    this.earthPadGroup = new THREE.Group();
    this.buildPlanetGlobe(this.earthGlobeGroup, EARTH.R, false);
    this.buildRegionCap(this.earthPadGroup, EARTH.R, makeEarthCapTexture());
    this.buildStarbaseComplex(this.earthPadGroup);
    scene.add(this.earthGlobeGroup, this.earthPadGroup);

    // Mars Group (Globe + Atmo + RegionCap + Arcadia ISRU Base)
    this.marsGlobeGroup = new THREE.Group();
    this.marsPadGroup = new THREE.Group();
    this.buildPlanetGlobe(this.marsGlobeGroup, MARS.R, true);
    this.buildRegionCap(this.marsPadGroup, MARS.R, makeMarsCapTexture());
    this.buildArcadiaComplex(this.marsPadGroup);
    scene.add(this.marsGlobeGroup, this.marsPadGroup);

    // Deep-Space Distant Planet Beacons (visible during 1:1 Starship Cruise)
    const glowTex = createSoftGlowTexture();
    this.beaconEarth = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, color: 0x38bdf8, transparent: true, opacity: 0.95, fog: false })
    );
    this.beaconEarth.scale.set(4.5e5, 4.5e5, 1);
    this.beaconMars = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, color: 0xe06336, transparent: true, opacity: 0.95, fog: false })
    );
    this.beaconMars.scale.set(3.8e5, 3.8e5, 1);
    scene.add(this.beaconEarth, this.beaconMars);

    this.elapsed = 0;
  }

  buildPlanetGlobe(group, R, isMars) {
    const planetMat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERT,
      fragmentShader: PLANET_FRAG,
      uniforms: {
        uSun: { value: this.sunDir },
        uFogColor: { value: new THREE.Color(0.7, 0.84, 0.96) },
        uFogDensity: { value: 0 },
        uCapCos: { value: Math.cos(0.044) },
        uTime: { value: 0 },
        uIsMars: { value: isMars ? 1.0 : 0.0 }
      },
      fog: false
    });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(R * 0.9992, 96, 64), planetMat);
    globe.frustumCulled = false;
    group.add(globe);

    const atmoMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: ATMO_FRAG,
      uniforms: {
        uCamRel: { value: new THREE.Vector3() },
        uSun: { value: this.sunDir },
        uDayCol: { value: isMars ? new THREE.Color(0.86, 0.48, 0.30) : new THREE.Color(0.32, 0.58, 1.0) },
        uDuskCol: { value: isMars ? new THREE.Color(0.95, 0.35, 0.20) : new THREE.Color(1.0, 0.44, 0.14) },
        uR: { value: R },
        uThickness: { value: isMars ? 72_000 : 95_000 },
        uStrength: { value: 0 }
      },
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false
    });
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(R + (isMars ? 80_000 : 105_000), 96, 48), atmoMat);
    atmo.frustumCulled = false;
    group.add(atmo);

    if (isMars) {
      this.marsPlanetMat = planetMat;
      this.marsAtmoMat = atmoMat;
    } else {
      this.earthPlanetMat = planetMat;
      this.earthAtmoMat = atmoMat;
    }
  }

  buildRegionCap(padGroup, R, tex) {
    const capAngle = 0.045;
    const capGeo = new THREE.SphereGeometry(R, 128, 80, 0, Math.PI * 2, 0, capAngle);
    // Translate on CPU before upload so pad sits at local (0, 0, 0)
    capGeo.translate(0, -R, 0);
    const regionSize = 2 * R * Math.sin(capAngle);
    const p = capGeo.attributes.position;
    const uv = capGeo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, p.getX(i) / regionSize + 0.5, 0.5 - p.getZ(i) / regionSize);
    }
    uv.needsUpdate = true;

    const cap = new THREE.Mesh(
      capGeo,
      new THREE.MeshStandardMaterial({
        map: tex,
        alphaMap: makeEdgeFadeTexture(),
        transparent: true,
        roughness: 0.94
      })
    );
    cap.receiveShadow = true;
    padGroup.add(cap);
  }

  buildStarbaseComplex(padGroup) {
    const concrete = new THREE.MeshStandardMaterial({ color: 0x90928d, roughness: 0.92 });
    const darkConcrete = new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.95 });
    const greySteel = new THREE.MeshStandardMaterial({ color: 0x646970, roughness: 0.55, metalness: 0.65 });
    const towerSteel = new THREE.MeshStandardMaterial({ color: 0x4b525c, roughness: 0.6, metalness: 0.65 });
    const cryoWhite = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.45, metalness: 0.15 });
    const armMat = new THREE.MeshStandardMaterial({ color: 0x383e46, roughness: 0.5, metalness: 0.7 });

    // Octagonal Launch Apron & Flame Deflector Trench
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(130, 136, 1.4, 8), concrete);
    apron.position.y = 0.7;
    apron.rotation.y = Math.PI / 8;
    apron.receiveShadow = true;
    padGroup.add(apron);

    const trench = new THREE.Mesh(new THREE.BoxGeometry(16, 0.25, 160), darkConcrete);
    trench.position.set(0, 1.42, 0);
    trench.receiveShadow = true;
    padGroup.add(trench);

    // Orbital Launch Mount (OLM): height = 18 m, 10 pillars + heavy ring
    const olmParts = [];
    const olmH = VEHICLE.starbase.padHeight;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const pGeo = new THREE.CylinderGeometry(0.9, 1.35, olmH - 2, 8);
      pGeo.translate(Math.cos(a) * 6.8, (olmH - 2) / 2, Math.sin(a) * 6.8);
      olmParts.push(pGeo);
    }
    const ringGeo = new THREE.CylinderGeometry(7.6, 8.2, 3.0, 20, 1, true);
    ringGeo.translate(0, olmH - 1.5, 0);
    olmParts.push(ringGeo);
    const olm = new THREE.Mesh(mergeGeometries(olmParts), greySteel);
    olm.castShadow = olm.receiveShadow = true;
    padGroup.add(olm);

    // 146 m Lattice Mechazilla Tower (OLIT) at towerX = -19 m
    const tx = VEHICLE.starbase.towerX;
    const tower = new THREE.Mesh(latticeTower(12, VEHICLE.starbase.towerHeight, 8), towerSteel);
    tower.position.set(tx, 1.4, 0);
    tower.castShadow = tower.receiveShadow = true;
    padGroup.add(tower);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(14, 5, 14), greySteel);
    topCap.position.set(tx, VEHICLE.starbase.towerHeight + 2.5, 0);
    padGroup.add(topCap);

    // Lightning mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.6, 22, 8), greySteel);
    mast.position.set(tx, VEHICLE.starbase.towerHeight + 14, 0);
    padGroup.add(mast);

    // Articulating Mechazilla Chopsticks Arms mounted on carriage at y = 108 m (catches pins at 108 m!)
    this.chopsticksCarriage = new THREE.Group();
    this.chopsticksCarriage.position.set(tx + 5, 108, 0);

    const armLen = 22;
    const leftGeo = new THREE.BoxGeometry(armLen, 3.2, 2.2);
    leftGeo.translate(armLen / 2, 0, -5.8);
    this.leftArm = new THREE.Mesh(leftGeo, armMat);
    this.leftArm.castShadow = true;

    const rightGeo = new THREE.BoxGeometry(armLen, 3.2, 2.2);
    rightGeo.translate(armLen / 2, 0, 5.8);
    this.rightArm = new THREE.Mesh(rightGeo, armMat);
    this.rightArm.castShadow = true;

    this.chopsticksCarriage.add(this.leftArm, this.rightArm);
    padGroup.add(this.chopsticksCarriage);

    // Water-Deluge Tower & Cryogenic Tank Farm (LOX / CH4 / LN2)
    const waterTank = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 14), cryoWhite);
    waterTank.position.set(-140, 66, -150);
    waterTank.castShadow = true;
    padGroup.add(waterTank);
    const wLegGeo = new THREE.CylinderGeometry(0.65, 0.65, 62, 6);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const leg = new THREE.Mesh(wLegGeo, greySteel);
      leg.position.set(-140 + Math.cos(a) * 5.5, 31, -150 + Math.sin(a) * 5.5);
      padGroup.add(leg);
    }

    // 6 vertical cryo tanks
    const cryoTankGeo = new THREE.CylinderGeometry(5.5, 5.5, 36, 16);
    for (let i = 0; i < 6; i++) {
      const tank = new THREE.Mesh(cryoTankGeo, cryoWhite);
      tank.position.set(-135 + (i % 3) * 18, 18, 105 + Math.floor(i / 3) * 20);
      tank.castShadow = tank.receiveShadow = true;
      padGroup.add(tank);
    }
  }

  buildArcadiaComplex(padGroup) {
    const sinterMat = new THREE.MeshStandardMaterial({ color: 0x5c3c31, roughness: 0.92 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.25 });
    const windowMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.72 });
    const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.25, metalness: 0.55 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5, roughness: 0.4 });

    // Sintered Mars Landing Pad at (0, 0, 0)
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(42, 46, 0.8, 12), sinterMat);
    pad.position.y = 0.4;
    pad.receiveShadow = true;
    padGroup.add(pad);

    // 3 Pressurized Geodesic Habitat Domes
    const domePositions = [
      [-115, -55, 16],
      [-155, -20, 12],
      [-125, 25, 14]
    ];
    for (const [x, z, r] of domePositions) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
      dome.position.set(x, 0, z);
      dome.castShadow = dome.receiveShadow = true;
      padGroup.add(dome);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 2.2, 20), windowMat);
      band.position.set(x, 2.5, z);
      padGroup.add(band);
    }

    // Sabatier ISRU Reactor & Cryogenic Methalox Tank Farm
    const tankGeo = new THREE.CylinderGeometry(4.2, 4.2, 22, 14);
    tankGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const tank = new THREE.Mesh(tankGeo, tankMat);
      tank.position.set(-92, 4.5, 65 + i * 12);
      tank.castShadow = true;
      padGroup.add(tank);
    }
    const reactor = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 18, 12), pipeMat);
    reactor.position.set(-122, 9, 82);
    reactor.castShadow = true;
    padGroup.add(reactor);

    // Propellant transfer pipeline toward pad
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 76, 8), pipeMat);
    pipe.rotation.z = Math.PI / 2;
    pipe.rotation.y = -0.62;
    pipe.position.set(-56, 1.0, 42);
    padGroup.add(pipe);

    // Solar Farm Array
    const panelGeo = new THREE.BoxGeometry(16, 0.4, 9);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const panel = new THREE.Mesh(panelGeo, solarMat);
        panel.position.set(-195 - row * 22, 3.2, -75 + col * 16);
        panel.rotation.x = 0.25;
        panel.castShadow = true;
        padGroup.add(panel);
      }
    }
  }

  update(snapshot, originSim, camera, starfield, starMat, dt) {
    this.elapsed += dt;
    const { regime, body, chopsticksClosed, cruiseT, returnCruiseT } = snapshot;

    this.sky.position.copy(camera.position);
    starfield.position.copy(camera.position);

    if (regime === 'helio') {
      this.earthGlobeGroup.visible = false;
      this.earthPadGroup.visible = false;
      this.marsGlobeGroup.visible = false;
      this.marsPadGroup.visible = false;
      this.beaconEarth.visible = true;
      this.beaconMars.visible = true;

      this.skyMat.uniforms.uSpace.value = 1.0;
      this.skyMat.uniforms.uUp.value.set(0, 1, 0);
      this.skyMat.uniforms.uHorizon.value = -1.0;
      starMat.opacity = 1.0;
      this.fog.density = 0;
      this.hemi.intensity = 0.22;
      this.sunLight.intensity = 3.2;

      const cProgress = snapshot.phase.index === 2 ? cruiseT : 1 - returnCruiseT;
      this.beaconEarth.position.set(-2.2e7 * (0.2 + cProgress * 0.8), 2.5e6, -1.6e7);
      this.beaconMars.position.set(2.2e7 * (1.1 - cProgress * 0.8), -1.8e6, 1.4e7);

      this.sunLight.target.position.set(0, 0, 0);
      this.sunLight.position.copy(this.sunDir).multiplyScalar(600);
      this.sunLight.target.updateMatrixWorld();
      return;
    }

    this.beaconEarth.visible = false;
    this.beaconMars.visible = false;

    const isMars = body.name === 'MARS';
    this.earthGlobeGroup.visible = !isMars;
    this.earthPadGroup.visible = !isMars;
    this.marsGlobeGroup.visible = isMars;
    this.marsPadGroup.visible = isMars;

    // Place planet center & surface pad relative to Float64 Floating Origin
    const globeGroup = isMars ? this.marsGlobeGroup : this.earthGlobeGroup;
    const padGroup = isMars ? this.marsPadGroup : this.earthPadGroup;
    const planetMat = isMars ? this.marsPlanetMat : this.earthPlanetMat;
    const atmoMat = isMars ? this.marsAtmoMat : this.earthAtmoMat;

    globeGroup.position.set(-originSim.x, -originSim.y, 0);
    padGroup.position.set(-originSim.x, body.R - originSim.y, 0);

    // Hide local pad complex once > 450 km away to save draw calls
    const camRelX = camera.position.x + originSim.x;
    const camRelY = camera.position.y + originSim.y;
    const camRelZ = camera.position.z;
    const camR = Math.hypot(camRelX, camRelY, camRelZ);
    const camAlt = Math.max(0, camR - body.R);
    padGroup.visible = camAlt < 450_000;

    const up = new THREE.Vector3(camRelX / camR, camRelY / camR, camRelZ / camR);
    const spaceFadeAlt = isMars ? 65_000 : 85_000;
    const space = THREE.MathUtils.smoothstep(camAlt, 0, spaceFadeAlt);
    const horizonDip = -Math.sqrt(Math.max(0, 1 - Math.pow(body.R / Math.max(camR, body.R), 2)));

    if (isMars) {
      this.skyMat.uniforms.uZenithDay.value.setRGB(0.52, 0.25, 0.14);
      this.skyMat.uniforms.uHorizonDay.value.setRGB(0.86, 0.54, 0.34);
      this.skyMat.uniforms.uHorizonSpace.value.setRGB(0.16, 0.07, 0.04);
      this.fog.color.setRGB(0.86, 0.54, 0.34).lerp(new THREE.Color(0.03, 0.015, 0.01), space);
      this.fog.density = 9.5e-6 * Math.exp(-camAlt / 9_000);
      starMat.opacity = clamp(0.18 + space * 0.82, 0, 1);
    } else {
      this.skyMat.uniforms.uZenithDay.value.setRGB(0.15, 0.38, 0.82);
      this.skyMat.uniforms.uHorizonDay.value.setRGB(0.70, 0.84, 0.96);
      this.skyMat.uniforms.uHorizonSpace.value.setRGB(0.015, 0.025, 0.05);
      this.fog.color.setRGB(0.70, 0.84, 0.96).lerp(new THREE.Color(0.01, 0.015, 0.03), space);
      this.fog.density = 1.4e-5 * Math.exp(-camAlt / 7_500);
      starMat.opacity = THREE.MathUtils.smoothstep(camAlt, 22_000, 68_000);
    }

    this.skyMat.uniforms.uUp.value.copy(up);
    this.skyMat.uniforms.uSpace.value = space;
    this.skyMat.uniforms.uHorizon.value = horizonDip;

    this.hemi.intensity = (isMars ? 0.55 : 0.90) * (1 - space) + 0.18;
    this.sunLight.intensity = (isMars ? 2.15 : 2.8) + space * 0.5;

    planetMat.uniforms.uTime.value = this.elapsed;
    planetMat.uniforms.uFogColor.value.copy(this.fog.color);
    planetMat.uniforms.uFogDensity.value = this.fog.density;

    atmoMat.uniforms.uCamRel.value.set(camRelX, camRelY, camRelZ);
    atmoMat.uniforms.uStrength.value = THREE.MathUtils.smoothstep(camAlt, 30_000, 130_000) * (isMars ? 1.05 : 1.45);

    // Animate Mechazilla Chopsticks arms closing during booster or ship catch!
    if (this.leftArm && this.rightArm) {
      const openAngle = 0.24;
      const closedAngle = 0.025;
      const ang = THREE.MathUtils.lerp(openAngle, closedAngle, chopsticksClosed || 0);
      this.leftArm.rotation.y = ang;
      this.rightArm.rotation.y = -ang;
    }

    // Shadow frustum follows camera focus around (0, 0, 0)
    this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(550);
    this.sunLight.target.updateMatrixWorld();
  }
}
