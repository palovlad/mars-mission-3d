/**
 * Procedural Web Audio synthesizer for Raptor engine rumble & alert tones.
 * Strictly muted on load (autoplay OFF per Phase 4 spec).
 */
export class SoundSynth {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.gainNode = null;
    this.filterNode = null;
    this.lastAlertKey = '';
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled && !this.ctx) {
      this.initAudio();
    }
    if (this.ctx) {
      if (this.enabled && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      } else if (!this.enabled && this.gainNode) {
        this.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      }
    }
    return this.enabled;
  }

  initAudio() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      // Generate 2s looping brown noise buffer for rocket thrust rumble
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.025 * white) / 1.025;
        lastOut = data[i];
        data[i] *= 3.2;
      }

      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      this.filterNode = this.ctx.createBiquadFilter();
      this.filterNode.type = 'lowpass';
      this.filterNode.frequency.value = 140;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 0;

      source.connect(this.filterNode);
      this.filterNode.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);
      source.start(0);
    } catch {
      this.enabled = false;
    }
  }

  update(burnIntensity, failKey) {
    if (!this.enabled || !this.ctx || !this.gainNode) return;

    const targetGain = Math.min(0.16, Math.max(0, burnIntensity) * 0.13);
    const targetFreq = 95 + burnIntensity * 220;
    this.gainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.08);
    this.filterNode.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);

    if (failKey && failKey !== this.lastAlertKey) {
      this.playFailBeep();
    }
    this.lastAlertKey = failKey || '';
  }

  playFailBeep() {
    if (!this.enabled || !this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(150, this.ctx.currentTime + 0.28);
      g.gain.setValueAtTime(0.08, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.3);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.31);
    } catch {
      // Ignore audio failures
    }
  }
}
