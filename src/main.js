import { createSceneContext, activateEmergencyFallbackScene } from './core/Renderer.js';
import { QualityGovernor } from './core/QualityGovernor.js';
import { CameraRig } from './core/CameraRig.js';
import { SoundSynth } from './core/SoundSynth.js';
import { PlanetaryWorld } from './scene/PlanetaryWorld.js';
import { SolarSystem } from './scene/SolarSystem.js';
import { StarshipMesh } from './scene/StarshipMesh.js';
import { EffectsSystem } from './scene/EffectsSystem.js';
import { MissionEngine } from './sim/MissionEngine.js';
import { HUDController } from './ui/HUDController.js';

function bootstrap() {
  const canvas = document.getElementById('webgl-canvas');
  const { scene, camera, renderer, starfield, starMat } = createSceneContext(canvas);

  let engine = null;
  let world = null;
  let solar = null;
  let starship = null;
  let effects = null;
  let cameraRig = null;
  let hud = null;
  let governor = null;
  const sound = new SoundSynth();

  try {
    engine = new MissionEngine();
    world = new PlanetaryWorld(scene);
    solar = new SolarSystem(scene);
    starship = new StarshipMesh(scene);
    effects = new EffectsSystem(scene);

    cameraRig = new CameraRig(camera, canvas, (mode) => {
      if (hud) hud.syncCameraButtons(mode);
    });

    governor = new QualityGovernor(renderer, (tier) => {
      if (effects) effects.setQualityTier(tier);
      if (world && world.sunLight) {
        world.sunLight.castShadow = tier === 2;
      }
    });

    hud = new HUDController(engine, cameraRig, sound, effects);

    const initSnap = engine.getSnapshot();
    const initOrigin = cameraRig.getFocusSimPos(initSnap);
    world.update(initSnap, initOrigin, camera, starfield, starMat, 0.016);
    starship.update(initSnap, initOrigin, 0);
    cameraRig.setMode('mission', initSnap);
    hud.update(initSnap);

    window.__MARS_APP__ = { engine, world, solar, starship, cameraRig, governor };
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

    if (engine && world && solar && starship && effects && cameraRig && hud) {
      engine.step(dt);
      const snap = engine.getSnapshot();
      const inSystemMode = cameraRig.mode === 'system';

      cameraRig.update(snap);
      const originSim = cameraRig.getFocusSimPos(snap);

      if (inSystemMode) {
        // Show full Heliocentric Solar System map cleanly
        world.earthGlobeGroup.visible = false;
        world.earthPadGroup.visible = false;
        world.marsGlobeGroup.visible = false;
        world.marsPadGroup.visible = false;
        world.beaconEarth.visible = false;
        world.beaconMars.visible = false;
        world.skyMat.uniforms.uSpace.value = 1.0;
        world.sky.position.copy(camera.position);
        starfield.position.copy(camera.position);
        starMat.opacity = 1.0;
        world.fog.density = 0;
        starship.shipGroup.visible = false;
        starship.boosterGroup.visible = false;
        starship.tankerGroup.visible = false;
        effects.shipChannel.group.visible = false;
        effects.boosterChannel.group.visible = false;
        solar.update(snap, true);
      } else {
        solar.update(snap, false);
        world.update(snap, originSim, camera, starfield, starMat, dt);
        starship.update(snap, originSim, totalSec);
        effects.update(snap, starship, originSim, snap.warp === 0 ? 0.001 : dt);
      }

      hud.update(snap);
      sound.update(snap);
    }

    if (governor) {
      governor.tick(rawDt);
    }

    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

bootstrap();
