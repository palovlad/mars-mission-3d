import { createSceneContext, activateEmergencyFallbackScene } from './core/Renderer.js';
import { QualityGovernor } from './core/QualityGovernor.js';
import { CameraRig } from './core/CameraRig.js';
import { SoundSynth } from './core/SoundSynth.js';
import { SolarSystem } from './scene/SolarSystem.js';
import { StarshipMesh } from './scene/StarshipMesh.js';
import { EffectsSystem } from './scene/EffectsSystem.js';
import { MissionEngine } from './sim/MissionEngine.js';
import { HUDController } from './ui/HUDController.js';

function bootstrap() {
  const canvas = document.getElementById('webgl-canvas');
  const { scene, camera, renderer } = createSceneContext(canvas);

  let engine = null;
  let solar = null;
  let starship = null;
  let effects = null;
  let cameraRig = null;
  let hud = null;
  let governor = null;
  const sound = new SoundSynth();

  try {
    engine = new MissionEngine();
    solar = new SolarSystem(scene);
    starship = new StarshipMesh(scene, solar);
    effects = new EffectsSystem(scene);

    cameraRig = new CameraRig(camera, canvas, (mode) => {
      if (hud) hud.syncCameraButtons(mode);
    });

    governor = new QualityGovernor(renderer, (tier) => {
      if (effects) effects.setQualityTier(tier);
      if (solar && solar.dirLight) {
        solar.dirLight.castShadow = tier === 2;
      }
    });

    hud = new HUDController(engine, cameraRig, starship, sound);

    // Initial state evaluation & camera snap so frame 0 is immediately populated
    const initialSnap = engine.getSnapshot();
    solar.update(initialSnap, 0.016);
    starship.update(initialSnap, 0);
    cameraRig.setMode('mission', initialSnap, starship);
    hud.update(initialSnap);

    // Expose controller hook for diagnostics
    window.__MARS_APP__ = { engine, solar, starship, cameraRig, governor };
  } catch (err) {
    console.error('Initialization error, engaging M7 fallback scene:', err);
    activateEmergencyFallbackScene(scene, camera);
  }

  let lastTime = performance.now();
  let totalSec = 0;

  function animate(now) {
    requestAnimationFrame(animate);
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(0.1, Math.max(0.0005, rawDt));
    totalSec += dt;

    if (engine && solar && starship && effects && cameraRig && hud) {
      engine.step(dt);
      const snap = engine.getSnapshot();

      solar.update(snap, dt);
      starship.update(snap, totalSec);
      effects.update(snap, starship, dt);
      cameraRig.update(snap, starship);
      hud.update(snap);
      sound.update(snap.burnIntensity, snap.activeFail ? snap.activeFail.code : '');
    }

    if (governor) {
      governor.tick(rawDt);
    }

    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

bootstrap();
