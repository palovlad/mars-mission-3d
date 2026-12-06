/**
 * QualityGovernor — enforces M2 (>= 10 FPS floor) and Faza 5 mobile auto-degradation.
 * Monitors rolling frame times, updates the HUD FPS counter, and adjusts renderer/effect tiers.
 */
export class QualityGovernor {
  constructor(renderer, onTierChange) {
    this.renderer = renderer;
    this.onTierChange = onTierChange;

    const gl = renderer.getContext();
    this.isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

    // Tiers: 2 = HIGH, 1 = MEDIUM, 0 = LOW (AUTO-DEGRADED)
    this.tier = window.innerWidth < 768 ? 1 : 2;
    this.degradedByFps = false;

    this.fps = 60;
    this.frameCount = 0;
    this.accumTime = 0;
    this.lowFpsStreak = 0;
    this.warmupSeconds = 1.5;
    this.elapsedTotal = 0;

    this.elFps = document.getElementById('fps-value');
    this.elBadge = document.getElementById('quality-badge');

    this.applyTierSettings();
    this.updateDom();
  }

  applyTierSettings() {
    const dpr = window.devicePixelRatio || 1;
    if (this.tier === 2) {
      this.renderer.setPixelRatio(Math.min(dpr, 1.75));
      this.renderer.shadowMap.enabled = true;
    } else if (this.tier === 1) {
      this.renderer.setPixelRatio(Math.min(dpr, 1.25));
      this.renderer.shadowMap.enabled = false;
    } else {
      this.renderer.setPixelRatio(1.0);
      this.renderer.shadowMap.enabled = false;
    }

    if (this.onTierChange) {
      this.onTierChange(this.tier, this.degradedByFps);
    }
  }

  tick(dtSeconds) {
    // Ignore tab-switch spikes > 0.5s
    if (dtSeconds <= 0 || dtSeconds > 0.5) return;

    this.elapsedTotal += dtSeconds;
    this.frameCount += 1;
    this.accumTime += dtSeconds;

    if (this.accumTime >= 0.5) {
      const sampleFps = this.frameCount / this.accumTime;
      this.fps = Math.round(this.fps * 0.35 + sampleFps * 0.65);
      this.frameCount = 0;
      this.accumTime = 0;

      // Auto-degrade before or at the 10 FPS hard floor
      if (this.elapsedTotal > this.warmupSeconds) {
        if (this.fps < 13 && this.tier > 0) {
          this.lowFpsStreak += 1;
          if (this.lowFpsStreak >= 2) {
            this.tier = Math.max(0, this.tier - 1);
            this.degradedByFps = true;
            this.lowFpsStreak = 0;
            this.applyTierSettings();
          }
        } else {
          this.lowFpsStreak = 0;
        }
      }

      this.updateDom();
    }
  }

  updateDom() {
    if (this.elFps) {
      this.elFps.textContent = `${this.fps} FPS`;
    }
    if (!this.elBadge) return;

    const apiTag = this.isWebGL2 ? 'WebGL2' : 'WebGL1';
    if (this.degradedByFps || this.fps < 10) {
      this.elBadge.textContent = `DEGRADED · ${apiTag}`;
      this.elBadge.className = this.fps < 10 ? 'quality-low' : 'quality-warn';
    } else if (this.tier === 1) {
      this.elBadge.textContent = `MOBILE · ${apiTag}`;
      this.elBadge.className = 'quality-ok';
    } else {
      this.elBadge.textContent = apiTag;
      this.elBadge.className = 'quality-ok';
    }
  }
}
