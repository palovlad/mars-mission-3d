import * as THREE from 'three';

/**
 * Core WebGL2 Renderer & Procedural Starfield with M7 Fallback Guarantee:
 * Even if downstream scene modules fail, starfield + fallback Earth render immediately (never a blank black screen).
 */
export function createSceneContext(canvas) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070b);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.08, 1200);
  camera.position.set(46, 2.5, 4);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: window.innerWidth >= 768,
    powerPreference: 'high-performance',
    stencil: false
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Expose reference for diagnostic check: window.__MARS_RENDERER__.getContext() instanceof WebGL2RenderingContext
  window.__MARS_RENDERER__ = renderer;

  // Build procedural 3,200-star sky dome immediately (M7 safety guarantee)
  const starCount = 3200;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);

  for (let i = 0; i < starCount; i++) {
    // Uniform distribution on sphere radius 340..520
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 340 + Math.random() * 180;

    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    // Subtle stellar color classes (blue-white, white, warm amber)
    const tint = Math.random();
    const brightness = 0.45 + Math.random() * 0.55;
    if (tint < 0.22) {
      colors[i * 3] = 0.72 * brightness;
      colors[i * 3 + 1] = 0.86 * brightness;
      colors[i * 3 + 2] = 1.0 * brightness;
    } else if (tint > 0.82) {
      colors[i * 3] = 1.0 * brightness;
      colors[i * 3 + 1] = 0.82 * brightness;
      colors[i * 3 + 2] = 0.64 * brightness;
    } else {
      colors[i * 3] = brightness;
      colors[i * 3 + 1] = brightness;
      colors[i * 3 + 2] = brightness;
    }
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const starMat = new THREE.PointsMaterial({
    size: 1.35,
    vertexColors: true,
    sizeAttenuation: false,
    depthWrite: false
  });
  const starfield = new THREE.Points(starGeo, starMat);
  scene.add(starfield);

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  return { scene, camera, renderer, starfield };
}

/**
 * M7 Emergency Fallback Scene — renders lit fallback Earth + stars if an unexpected runtime error occurs.
 */
export function activateEmergencyFallbackScene(scene, camera) {
  const light = new THREE.DirectionalLight(0xffffff, 2.0);
  light.position.set(10, 8, 12);
  scene.add(light);
  scene.add(new THREE.AmbientLight(0x405070, 0.8));

  const fallbackEarth = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65 })
  );
  scene.add(fallbackEarth);
  camera.position.set(0, 1.5, 8);
  camera.lookAt(0, 0, 0);

  const banner = document.getElementById('fallback-notice');
  if (banner) {
    banner.textContent = 'Tryb awaryjny M7: wyświetlono zapasową scenę Ziemia + gwiazdy.';
    banner.classList.remove('hidden');
  }
}
