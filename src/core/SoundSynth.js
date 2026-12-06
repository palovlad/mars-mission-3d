/**
 * Procedural Web Audio synthesizer for Raptor 3 engine rumble, Mach crackle waveshaper, and milestone chimes.
 * Strictly muted on load (autoplay OFF per spec).
 */
export class SoundSynth {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.gainNode = null;
    this.filterNode = null;
    this.crackleGain = null;
    this.lastEventCode = '';
    this.lastFailKey = '';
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
        if (this.crackleGain) this.crackleGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      }
    }
    return this.enabled;
  }

  initAudio() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.028 * white) / 1.028;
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

      // Crackle waveshaper for near-pad Raptor shock-wave snap (inspired by studious-doodle sfx.ts)
      const shaper = this.ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = Math.tanh(x * 4.5);
      }
      shaper.curve = curve;
      this.crackleGain = this.ctx.createGain();
      this.crackleGain.gain.value = 0;

      source.connect(this.filterNode);
      this.filterNode.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);

      this.filterNode.connect(shaper);
      shaper.connect(this.crackleGain);
      this.crackleGain.connect(this.ctx.destination);

      source.start(0);
    } catch {
      this.enabled = false;
    }
  }

  update(snapshot) {
    if (!this.enabled || !this.ctx || !this.gainNode) return;

    const burn = snapshot.warp === 0 ? 0 : snapshot.burnIntensity;
    const airRatio = Math.exp(-Math.max(0, snapshot.ship.alt) / 8500);
    const plasma = snapshot.ship.plasmaLevel || 0;

    const targetGain = Math.min(0.18, burn * 0.14 + plasma * 0.05);
    const targetFreq = 95 + burn * 230 + plasma * 420;
    this.gainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.08);
    this.filterNode.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
    this.crackleGain.gain.setTargetAtTime(burn * airRatio * 0.05, this.ctx.currentTime, 0.08);

    const failKey = snapshot.activeFail ? snapshot.activeFail.code : '';
    if (failKey && failKey !== this.lastFailKey) {
      this.playTone(320, 140, 0.3, 'sawtooth');
    }
    this.lastFailKey = failKey;

    const evCode = snapshot.activeEvent ? snapshot.activeEvent.code : '';
    if (evCode && evCode !== this.lastEventCode && (evCode.includes('CAUGHT') || evCode.includes('LANDED'))) {
      this.playTone(587, 880, 0.18, 'sine');
    }
    this.lastEventCode = evCode;
  }

  playTone(f0, f1, dur, type) {
    if (!this.enabled || !this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(f1, this.ctx.currentTime + dur);
      g.gain.setValueAtTime(0.07, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + dur + 0.02);
    } catch {
      // Ignore audio failures
    }
  }
}
