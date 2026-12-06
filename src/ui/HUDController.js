import { ALLOWED_WARPS } from '../sim/MissionEngine.js';

/**
 * HUDController — SpaceX webcast telemetry + trajectory 2D plot + 5 camera modes + mobile drawer + fail alerts.
 */
export class HUDController {
  constructor(engine, cameraRig, soundSynth, effects) {
    this.engine = engine;
    this.cameraRig = cameraRig;
    this.sound = soundSynth;
    this.effects = effects;
    this.isScrubbing = false;
    this.lastEventCode = '';
    this.lastPlotHash = '';

    this.cacheDom();
    this.bindEvents();
    this.syncSettingsControls();
    this.syncWarpButtons(this.engine.warp);

    this.engine.onWarpAutoReset = (newWarp) => {
      this.syncWarpButtons(newWarp);
    };
  }

  cacheDom() {
    this.el = {
      statusDot: document.getElementById('mission-status-dot'),
      hudPhaseLabel: document.getElementById('hud-phase-label'),
      hudWindowDate: document.getElementById('hud-window-date'),
      camBtns: Array.from(document.querySelectorAll('[data-cam]')),
      btnAudio: document.getElementById('btn-audio'),
      audioLabel: document.getElementById('audio-label'),

      eventToast: document.getElementById('event-toast'),
      eventToastText: document.getElementById('event-toast-text'),

      btnDrawerToggle: document.getElementById('btn-drawer-toggle'),
      btnDrawerClose: document.getElementById('btn-drawer-close'),
      drawerGrabber: document.getElementById('drawer-grabber'),
      sidePanel: document.getElementById('side-panel'),

      tabBtns: Array.from(document.querySelectorAll('.panel-tab')),
      tabPanels: {
        telemetry: document.getElementById('panel-telemetry'),
        settings: document.getElementById('panel-settings'),
        arch: document.getElementById('panel-arch')
      },

      failBanner: document.getElementById('fail-banner'),
      failTitle: document.getElementById('fail-title'),
      failDesc: document.getElementById('fail-desc'),
      btnBannerReset: document.getElementById('btn-banner-reset'),
      btnResetMission: document.getElementById('btn-reset-mission'),

      telPhaseNum: document.getElementById('tel-phase-num'),
      telOutcomeChip: document.getElementById('tel-outcome-chip'),
      telPhaseName: document.getElementById('tel-phase-name'),
      telPhaseDesc: document.getElementById('tel-phase-desc'),

      telManeuverT: document.getElementById('tel-maneuver-t'),
      telAltitude: document.getElementById('tel-altitude'),
      telVelocity: document.getElementById('tel-velocity'),
      telMachQ: document.getElementById('tel-mach-q'),
      telGForce: document.getElementById('tel-gforce'),
      telApoPeri: document.getElementById('tel-apoperi'),
      telDeltaV: document.getElementById('tel-deltav'),
      telDistance: document.getElementById('tel-distance'),

      telBoosterStatus: document.getElementById('tel-booster-status'),
      plotCanvas: document.getElementById('trajectory-canvas'),
      plotCtx: document.getElementById('trajectory-canvas').getContext('2d'),

      telBoosterPct: document.getElementById('tel-booster-pct'),
      barBooster: document.getElementById('bar-booster-fuel'),
      telFuelPct: document.getElementById('tel-fuel-pct'),
      barFuel: document.getElementById('bar-fuel'),
      telIsruPct: document.getElementById('tel-isru-pct'),
      barIsru: document.getElementById('bar-isru'),
      telReturnCountdown: document.getElementById('tel-return-countdown'),
      selectWindow: document.getElementById('select-launch-window'),

      sliderThrust: document.getElementById('slider-thrust'),
      valThrust: document.getElementById('val-thrust'),
      sliderCargo: document.getElementById('slider-cargo'),
      valCargo: document.getElementById('val-cargo'),
      sliderIsru: document.getElementById('slider-isru'),
      valIsru: document.getElementById('val-isru'),
      sliderAngle: document.getElementById('slider-angle'),
      valAngle: document.getElementById('val-angle'),
      chkSpin: document.getElementById('chk-spin'),

      btnPlayToggle: document.getElementById('btn-play-toggle'),
      dockClock: document.getElementById('dock-clock'),
      dockTClock: document.getElementById('dock-tclock'),
      dockWarpLabel: document.getElementById('dock-warp-label'),
      warpBtns: Array.from(document.querySelectorAll('.warp-btn')),
      scrubber: document.getElementById('timeline-scrubber'),
      phaseStepBtns: Array.from(document.querySelectorAll('.phase-step'))
    };
  }

  bindEvents() {
    for (const btn of this.el.camBtns) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cam;
        this.cameraRig.setMode(mode, this.engine.getSnapshot());
        this.syncCameraButtons(mode);
      });
    }

    this.el.btnAudio.addEventListener('click', () => {
      const on = this.sound.toggle();
      this.el.btnAudio.setAttribute('aria-pressed', String(on));
      this.el.audioLabel.textContent = on ? 'DŹWIĘK: WŁ' : 'DŹWIĘK: WYŁ';
    });

    const setDrawer = (open) => {
      this.el.sidePanel.classList.toggle('drawer-open', open);
      this.el.btnDrawerToggle.setAttribute('aria-expanded', String(open));
    };
    this.el.btnDrawerToggle.addEventListener('click', () => {
      setDrawer(!this.el.sidePanel.classList.contains('drawer-open'));
    });
    this.el.btnDrawerClose.addEventListener('click', () => setDrawer(false));

    let touchStartY = 0;
    this.el.drawerGrabber.addEventListener(
      'touchstart',
      (e) => {
        touchStartY = e.touches[0].clientY;
      },
      { passive: true }
    );
    this.el.drawerGrabber.addEventListener(
      'touchend',
      (e) => {
        if (e.changedTouches[0].clientY - touchStartY > 40) setDrawer(false);
      },
      { passive: true }
    );

    for (const btn of this.el.tabBtns) {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        for (const b of this.el.tabBtns) {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        }
        for (const [key, panel] of Object.entries(this.el.tabPanels)) {
          panel.classList.toggle('active', key === target);
        }
      });
    }

    const onSliderChange = () => {
      if (this.effects) this.effects.clearDebris();
      this.syncSettingsControls();
    };
    this.el.sliderThrust.addEventListener('input', (e) => {
      this.engine.updateSetting('thrustPct', Number(e.target.value));
      onSliderChange();
    });
    this.el.sliderCargo.addEventListener('input', (e) => {
      this.engine.updateSetting('cargoTons', Number(e.target.value));
      onSliderChange();
    });
    this.el.sliderIsru.addEventListener('input', (e) => {
      this.engine.updateSetting('isruRatePct', Number(e.target.value));
      onSliderChange();
    });
    this.el.sliderAngle.addEventListener('input', (e) => {
      this.engine.updateSetting('entryAngleDeg', Number(e.target.value));
      onSliderChange();
    });
    this.el.chkSpin.addEventListener('change', (e) => {
      this.engine.updateSetting('spinGravity', e.target.checked);
    });
    this.el.selectWindow.addEventListener('change', (e) => {
      this.engine.updateSetting('windowIndex', Number(e.target.value));
    });

    const doReset = () => {
      this.engine.resetToSuccess();
      if (this.effects) this.effects.clearDebris();
      this.syncSettingsControls();
    };
    this.el.btnResetMission.addEventListener('click', doReset);
    this.el.btnBannerReset.addEventListener('click', doReset);

    for (const btn of this.el.warpBtns) {
      btn.addEventListener('click', () => {
        const w = Number(btn.dataset.warp);
        if (ALLOWED_WARPS.includes(w)) {
          this.engine.setWarp(w);
          this.syncWarpButtons(w);
        }
      });
    }

    this.el.btnPlayToggle.addEventListener('click', () => {
      if (this.engine.u >= 0.999) {
        this.engine.setNormalizedProgress(0, false);
      }
      const w = this.engine.togglePause();
      this.syncWarpButtons(w);
    });

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        const w = this.engine.togglePause();
        this.syncWarpButtons(w);
      }
    });

    this.el.scrubber.addEventListener('pointerdown', () => {
      this.isScrubbing = true;
    });
    window.addEventListener('pointerup', () => {
      this.isScrubbing = false;
    });
    this.el.scrubber.addEventListener('input', (e) => {
      if (this.effects) this.effects.clearDebris();
      const norm = Number(e.target.value) / 1000;
      this.engine.setNormalizedProgress(norm, true);
    });

    for (const stepBtn of this.el.phaseStepBtns) {
      stepBtn.addEventListener('click', () => {
        if (this.effects) this.effects.clearDebris();
        this.engine.jumpToPhase(Number(stepBtn.dataset.phase));
      });
    }
  }

  syncCameraButtons(mode) {
    for (const b of this.el.camBtns) {
      b.classList.toggle('active', b.dataset.cam === mode);
    }
  }

  syncWarpButtons(warp) {
    for (const b of this.el.warpBtns) {
      b.classList.toggle('active', Number(b.dataset.warp) === warp);
    }
    this.el.btnPlayToggle.textContent = warp === 0 ? '▶' : '⏸';
    this.el.dockWarpLabel.textContent =
      warp === 0 ? 'PAUZA' : `WARP ${warp.toLocaleString('pl-PL')}×`;
  }

  syncSettingsControls() {
    const s = this.engine.settings;
    const ev = this.engine.eval;

    this.el.sliderThrust.value = String(s.thrustPct);
    this.el.valThrust.textContent = `${s.thrustPct}%`;
    this.el.sliderThrust.closest('.slider-block').className =
      `slider-block ${ev.lowThrust ? 'danger' : ''}`;

    this.el.sliderCargo.value = String(s.cargoTons);
    this.el.valCargo.textContent = `${s.cargoTons} t`;
    this.el.sliderCargo.closest('.slider-block').className =
      `slider-block ${ev.overweightReturn ? 'danger' : ''}`;

    this.el.sliderIsru.value = String(s.isruRatePct);
    this.el.valIsru.textContent = `${s.isruRatePct}%`;
    this.el.sliderIsru.closest('.slider-block').className =
      `slider-block ${ev.slowIsru ? 'warning' : ''}`;

    this.el.sliderAngle.value = String(s.entryAngleDeg);
    this.el.valAngle.textContent = `${s.entryAngleDeg.toFixed(1)}°`;
    this.el.sliderAngle.closest('.slider-block').className =
      `slider-block ${ev.steepEntry || ev.shallowEntry ? 'danger' : ''}`;

    this.el.chkSpin.checked = Boolean(s.spinGravity);
    this.el.btnResetMission.classList.toggle('attention', !ev.isNominal);
  }

  drawTrajectoryPlot(snapshot) {
    const ctx = this.el.plotCtx;
    const w = this.el.plotCanvas.width;
    const h = this.el.plotCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();

    const samples = snapshot.trajectorySamples;
    if (!samples || samples.length < 2) {
      // Heliocentric Cruise Hohmann Arc Diagram
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(16, h - 14);
      ctx.quadraticCurveTo(w * 0.5, 10, w - 16, 18);
      ctx.stroke();
      const t = snapshot.phase.index === 2 ? snapshot.cruiseT : snapshot.returnCruiseT;
      const px = 16 + (w - 32) * t;
      const py = (1 - t) * (1 - t) * (h - 14) + 2 * (1 - t) * t * 10 + t * t * 18;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    let minAlt = 0;
    let maxAlt = 1000;
    for (let i = 0; i < samples.length; i += 4) {
      maxAlt = Math.max(maxAlt, samples[i].ship.alt);
    }

    const padX = 10;
    const padY = 10;
    const usableW = w - padX * 2;
    const usableH = h - padY * 2;

    // Draw Starship trajectory profile
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const step = Math.max(1, Math.floor(samples.length / 80));
    for (let i = 0; i < samples.length; i += step) {
      const x = padX + (i / (samples.length - 1)) * usableW;
      const y = h - padY - ((samples[i].ship.alt - minAlt) / (maxAlt - minAlt)) * usableH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Draw Super Heavy booster trajectory if in Phase 1
    if (snapshot.phase.index === 0) {
      ctx.strokeStyle = 'rgba(224, 99, 54, 0.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += step) {
        if (!samples[i].booster) continue;
        const x = padX + (i / (samples.length - 1)) * usableW;
        const y = h - padY - ((samples[i].booster.alt - minAlt) / (maxAlt - minAlt)) * usableH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Current Starship marker dot
    let curIdx = 0;
    const tCur = snapshot.maneuverClock;
    const altNorm = (snapshot.ship.alt - minAlt) / (maxAlt - minAlt);
    // Estimate normalized index along samples
    const t0 = samples[0].t;
    const t1 = samples[samples.length - 1].t;
    let frac = snapshot.localT;
    if (snapshot.phase.index === 5 && snapshot.localT < 0.32) frac = snapshot.localT / 0.32;
    else if (snapshot.phase.index === 5 && snapshot.localT > 0.64) frac = (snapshot.localT - 0.64) / 0.36;
    const mx = padX + Math.max(0, Math.min(1, frac)) * usableW;
    const my = h - padY - Math.max(0, Math.min(1, altNorm)) * usableH;

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  update(snapshot) {
    const {
      u,
      phase,
      subLabel,
      metClock,
      maneuverClock,
      currentDate,
      ship,
      booster,
      velocityKms,
      deltaVKms,
      fuelPct,
      boosterFuelPct,
      isruPct,
      distanceLabel,
      daysToReturn,
      activeFail,
      activeEvent,
      eval: ev
    } = snapshot;

    if (!this.isScrubbing) {
      this.el.scrubber.value = String(Math.round(u * 1000));
    }

    for (const stepBtn of this.el.phaseStepBtns) {
      stepBtn.classList.toggle('active', Number(stepBtn.dataset.phase) === phase.index);
    }

    this.el.hudPhaseLabel.textContent = `FAZA ${phase.index + 1}/6 · ${subLabel}`;
    this.el.hudWindowDate.textContent = currentDate;
    this.el.dockClock.textContent = metClock;
    this.el.dockTClock.textContent = maneuverClock;

    // Event callout banner
    if (activeEvent) {
      this.el.eventToast.classList.remove('hidden');
      this.el.eventToastText.textContent = activeEvent.label;
    } else {
      this.el.eventToast.classList.add('hidden');
    }

    // Telemetry webcast cells
    this.el.telPhaseNum.textContent = `FAZA ${phase.index + 1} / 6`;
    this.el.telPhaseName.textContent = phase.title;
    this.el.telPhaseDesc.textContent = phase.desc;
    this.el.telManeuverT.textContent = maneuverClock;
    this.el.telAltitude.textContent =
      ship.alt >= 10_000 ? `${(ship.alt / 1000).toFixed(1)} km` : `${Math.round(ship.alt)} m`;
    this.el.telVelocity.textContent = `${velocityKms.toFixed(2)} km/s`;
    this.el.telMachQ.textContent = `M ${ship.mach.toFixed(2)} · ${(ship.q / 1000).toFixed(1)} kPa`;
    this.el.telGForce.textContent = `${ship.gForce.toFixed(2)} G`;

    const fmtAp = Number.isFinite(ship.apo) ? `${Math.round(ship.apo / 1000)}` : '∞';
    const fmtPe = `${Math.round(ship.peri / 1000)}`;
    this.el.telApoPeri.textContent = `${fmtAp} × ${fmtPe} km`;

    this.el.telDeltaV.textContent = `${deltaVKms.toFixed(2)} km/s`;
    this.el.telDistance.textContent = distanceLabel;

    // Booster status
    const bLabelMap = {
      ATTACHED: 'POŁĄCZONY',
      COAST: 'SEPARACJA',
      FLIP: 'OBRÓT RTLS',
      BOOSTBACK_BURN: 'BOOSTBACK',
      COAST_ENTRY: 'POWRÓT',
      ENTRY_BURN: 'ENTRY BURN',
      DESCENT: 'GRID FINS',
      LANDING_BURN: 'LANDING BURN',
      CAUGHT: 'ZŁAPANY!',
      DESTROYED: 'UTRACONY',
      INACTIVE: 'NA WIEŻY'
    };
    this.el.telBoosterStatus.textContent = `BOOSTER: ${bLabelMap[booster.phase] || booster.phase}`;

    // Fuel & ISRU gauges
    this.el.telBoosterPct.textContent = `${boosterFuelPct}%`;
    this.el.barBooster.style.width = `${boosterFuelPct}%`;
    this.el.telFuelPct.textContent = `${fuelPct}%`;
    this.el.barFuel.style.width = `${fuelPct}%`;
    this.el.barFuel.classList.toggle('low', fuelPct < 20);
    this.el.telIsruPct.textContent = `${isruPct}%`;
    this.el.barIsru.style.width = `${isruPct}%`;

    this.drawTrajectoryPlot(snapshot);

    if (ev.slowIsru) {
      this.el.telReturnCountdown.textContent =
        `OPÓŹNIENIE +26 MIES. (+780 dni) · Okno powrotne za: ${daysToReturn} dni`;
    } else if (phase.index < 5) {
      this.el.telReturnCountdown.textContent =
        `Okno powrotne Ziemia–Mars za: ${daysToReturn} dni`;
    } else {
      this.el.telReturnCountdown.textContent =
        activeFail ? 'Lot powrotny przerwany (awaria)' : 'Powrót i lądowanie na Starbase Boca Chica';
    }

    if (activeFail) {
      this.el.statusDot.className = 'mission-dot fail';
      this.el.telOutcomeChip.className = 'mission-outcome-chip failed';
      this.el.telOutcomeChip.textContent = 'AWARIA W 3D';
      this.el.failBanner.classList.remove('hidden');
      this.el.failTitle.textContent = activeFail.title;
      this.el.failDesc.textContent = activeFail.desc;
    } else if (ev.primaryFail) {
      this.el.statusDot.className = 'mission-dot warn';
      this.el.telOutcomeChip.className = 'mission-outcome-chip delayed';
      this.el.telOutcomeChip.textContent = `RYZYKO (FAZA ${ev.primaryFail.triggerPhase + 1})`;
      this.el.failBanner.classList.remove('hidden');
      this.el.failTitle.textContent = `PROGNOZA AWARII: ${ev.primaryFail.title}`;
      this.el.failDesc.textContent = ev.primaryFail.desc;
    } else if (ev.slowIsru) {
      this.el.statusDot.className = 'mission-dot warn';
      this.el.telOutcomeChip.className = 'mission-outcome-chip delayed';
      this.el.telOutcomeChip.textContent = 'OPÓŹNIONA (+26M)';
      this.el.failBanner.classList.remove('hidden');
      this.el.failTitle.textContent = ev.warnings[0].title;
      this.el.failDesc.textContent = ev.warnings[0].desc;
    } else {
      this.el.statusDot.className = 'mission-dot';
      this.el.telOutcomeChip.className = 'mission-outcome-chip nominal';
      this.el.telOutcomeChip.textContent = u >= 0.995 ? 'SUKCES MISJI!' : 'NOMINALNA';
      this.el.failBanner.classList.add('hidden');
    }
  }
}
