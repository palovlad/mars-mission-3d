import * as THREE from 'three';

/**
 * WebGL2 Logarithmic-Depth Renderer + 4,000-Star Skybox with M7 Fallback Guarantee.
 * Matches studious-doodle setup: 1 unit = 1 meter, logarithmicDepthBuffer: true, far = 4.5e7 m.
 */
export function createSceneContext(canvas) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 4.5e7);
  camera.position.set(160, 80, 220);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: window.innerWidth >= 768,
    logarithmicDepthBuffer: true,
    powerPreference: 'high-performance',
    stencil: false
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Diagnostic hook required by spec Section 5
  window.__MARS_RENDERER__ = renderer;

  // 4,000 procedural stars placed at r = 1.8e7 m (renderOrder = -5, opacity controlled by altitude)
  const starCount = 4000;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  const tmp = new THREE.Vector3();

  for (let i = 0; i < starCount; i++) {
    tmp.randomDirection().multiplyScalar(1.8e7);
    positions[i * 3] = tmp.x;
    positions[i * 3 + 1] = tmp.y;
    positions[i * 3 + 2] = tmp.z;

    const tint = Math.random();
    const b = 0.55 + Math.random() * 0.45;
    if (tint < 0.22) {
      colors[i * 3] = 0.75 * b;
      colors[i * 3 + 1] = 0.88 * b;
      colors[i * 3 + 2] = 1.0 * b;
    } else if (tint > 0.82) {
      colors[i * 3] = 1.0 * b;
      colors[i * 3 + 1] = 0.84 * b;
      colors[i * 3 + 2] = 0.65 * b;
    } else {
      colors[i * 3] = b;
      colors[i * 3 + 1] = b;
      colors[i * 3 + 2] = b;
    }
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const starMat = new THREE.PointsMaterial({
    size: 1.55,
    vertexColors: true,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    depthTest: false,
    fog: false
  });
  const starfield = new THREE.Points(starGeo, starMat);
  starfield.frustumCulled = false;
  starfield.renderOrder = -5;
  scene.add(starfield);

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  return { scene, camera, renderer, starfield, starMat };
}

export function activateEmergencyFallbackScene(scene, camera) {
  const light = new THREE.DirectionalLight(0xffffff, 2.0);
  light.position.set(100, 80, 120);
  scene.add(light);
  scene.add(new THREE.AmbientLight(0x405070, 0.8));

  const fallbackEarth = new THREE.Mesh(
    new THREE.SphereGeometry(22, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65 })
  );
  scene.add(fallbackEarth);
  camera.position.set(0, 15, 80);
  camera.lookAt(0, 0, 0);

  const banner = document.getElementById('fallback-notice');
  if (banner) {
    banner.textContent = 'Tryb awaryjny M7: wyświetlono zapasową scenę Ziemia + gwiazdy.';
    banner.classList.remove('hidden');
  }
}
