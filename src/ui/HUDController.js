import { ALLOWED_WARPS } from '../sim/MissionEngine.js';

/**
 * HUDController — binds Vanilla DOM controls (scrubber, logarithmic Time Warp, settings sliders,
 * camera pills, mobile drawer, and Reset to Success) to MissionEngine & CameraRig.
 */
export class HUDController {
  constructor(engine, cameraRig, starship, soundSynth) {
    this.engine = engine;
    this.cameraRig = cameraRig;
    this.starship = starship;
    this.sound = soundSynth;
    this.isScrubbing = false;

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
      telMet: document.getElementById('tel-met'),
      telVelocity: document.getElementById('tel-velocity'),
      telDeltaV: document.getElementById('tel-deltav'),
      telDistance: document.getElementById('tel-distance'),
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
      dockWarpLabel: document.getElementById('dock-warp-label'),
      warpBtns: Array.from(document.querySelectorAll('.warp-btn')),
      scrubber: document.getElementById('timeline-scrubber'),
      phaseStepBtns: Array.from(document.querySelectorAll('.phase-step'))
    };
  }

  bindEvents() {
    // Camera modes
    for (const btn of this.el.camBtns) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cam;
        this.cameraRig.setMode(mode, this.engine.getSnapshot(), this.starship);
        this.syncCameraButtons(mode);
      });
    }

    // Audio toggle
    this.el.btnAudio.addEventListener('click', () => {
      const on = this.sound.toggle();
      this.el.btnAudio.setAttribute('aria-pressed', String(on));
      this.el.audioLabel.textContent = on ? 'DŹWIĘK: WŁ' : 'DŹWIĘK: WYŁ';
    });

    // Mobile drawer open / close + swipe-down gesture
    const setDrawer = (open) => {
      this.el.sidePanel.classList.toggle('drawer-open', open);
      this.el.btnDrawerToggle.setAttribute('aria-expanded', String(open));
    };
    this.el.btnDrawerToggle.addEventListener('click', () => {
      const isOpen = this.el.sidePanel.classList.contains('drawer-open');
      setDrawer(!isOpen);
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
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (dy > 40) setDrawer(false);
      },
      { passive: true }
    );

    // Side panel tabs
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

    // Settings sliders
    this.el.sliderThrust.addEventListener('input', (e) => {
      this.engine.updateSetting('thrustPct', Number(e.target.value));
      this.syncSettingsControls();
    });
    this.el.sliderCargo.addEventListener('input', (e) => {
      this.engine.updateSetting('cargoTons', Number(e.target.value));
      this.syncSettingsControls();
    });
    this.el.sliderIsru.addEventListener('input', (e) => {
      this.engine.updateSetting('isruRatePct', Number(e.target.value));
      this.syncSettingsControls();
    });
    this.el.sliderAngle.addEventListener('input', (e) => {
      this.engine.updateSetting('entryAngleDeg', Number(e.target.value));
      this.syncSettingsControls();
    });
    this.el.chkSpin.addEventListener('change', (e) => {
      this.engine.updateSetting('spinGravity', e.target.checked);
    });
    this.el.selectWindow.addEventListener('change', (e) => {
      this.engine.updateSetting('windowIndex', Number(e.target.value));
    });

    // Reset to Happy Path Mission
    const doReset = () => {
      this.engine.resetToSuccess();
      this.syncSettingsControls();
    };
    this.el.btnResetMission.addEventListener('click', doReset);
    this.el.btnBannerReset.addEventListener('click', doReset);

    // Logarithmic TIME WARP buttons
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

    // Keyboard shortcuts (Space = pause/resume, 1-6 = jump phase)
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        const w = this.engine.togglePause();
        this.syncWarpButtons(w);
      }
    });

    // Timeline Scrubber & Phase Quick-Jump Buttons
    this.el.scrubber.addEventListener('pointerdown', () => {
      this.isScrubbing = true;
    });
    window.addEventListener('pointerup', () => {
      this.isScrubbing = false;
    });
    this.el.scrubber.addEventListener('input', (e) => {
      const norm = Number(e.target.value) / 1000;
      this.engine.setNormalizedProgress(norm, true);
    });

    for (const stepBtn of this.el.phaseStepBtns) {
      stepBtn.addEventListener('click', () => {
        const idx = Number(stepBtn.dataset.phase);
        this.engine.jumpToPhase(idx);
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

  update(snapshot) {
    const {
      u,
      phase,
      metClock,
      currentDate,
      velocityKms,
      deltaVKms,
      fuelPct,
      isruPct,
      distanceLabel,
      daysToReturn,
      activeFail,
      eval: ev
    } = snapshot;

    // Scrubber position
    if (!this.isScrubbing) {
      this.el.scrubber.value = String(Math.round(u * 1000));
    }

    for (const stepBtn of this.el.phaseStepBtns) {
      stepBtn.classList.toggle('active', Number(stepBtn.dataset.phase) === phase.index);
    }

    // Header & Clock
    this.el.hudPhaseLabel.textContent = `FAZA ${phase.index + 1}/6 · ${phase.shortLabel}`;
    this.el.hudWindowDate.textContent = currentDate;
    this.el.dockClock.textContent = metClock;

    // Telemetry card
    this.el.telPhaseNum.textContent = `FAZA ${phase.index + 1} / 6`;
    this.el.telPhaseName.textContent = phase.title;
    this.el.telPhaseDesc.textContent = phase.desc;
    this.el.telMet.textContent = metClock;
    this.el.telVelocity.textContent = `${velocityKms.toFixed(2)} km/s`;
    this.el.telDeltaV.textContent = `${deltaVKms.toFixed(2)} km/s`;
    this.el.telDistance.textContent = distanceLabel;

    this.el.telFuelPct.textContent = `${fuelPct}%`;
    this.el.barFuel.style.width = `${fuelPct}%`;
    this.el.barFuel.classList.toggle('low', fuelPct < 20);

    this.el.telIsruPct.textContent = `${isruPct}%`;
    this.el.barIsru.style.width = `${isruPct}%`;

    if (ev.slowIsru) {
      this.el.telReturnCountdown.textContent =
        `OPÓŹNIENIE +26 MIES. (+780 dni) · Okno powrotne za: ${daysToReturn} dni`;
    } else if (phase.index < 5) {
      this.el.telReturnCountdown.textContent =
        `Okno powrotne Ziemia–Mars za: ${daysToReturn} dni`;
    } else {
      this.el.telReturnCountdown.textContent =
        activeFail ? 'Lot powrotny przerwany (awaria)' : 'Okno powrotne aktywne — kurs na Ziemię';
    }

    // Status indicators & 3D Fail-State Banner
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
