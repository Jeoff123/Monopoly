class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  tone(freq, type = 'sine', duration = 0.11, gainVal = 0.11, delay = 0) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  diceRoll() {
    for (let i = 0; i < 6; i++) {
      this.tone(190 + Math.random() * 230, 'triangle', 0.055, 0.1, i * 0.05);
    }
  }

  step() {
    this.tone(440, 'sine', 0.06, 0.08);
  }

  cash() {
    this.tone(587.33, 'triangle', 0.11, 0.12, 0);
    this.tone(880, 'triangle', 0.2, 0.13, 0.08);
  }

  build() {
    this.tone(330, 'square', 0.08, 0.07, 0);
    this.tone(440, 'square', 0.08, 0.07, 0.07);
    this.tone(660, 'square', 0.14, 0.09, 0.14);
  }

  alert() {
    this.tone(240, 'sawtooth', 0.16, 0.09, 0);
    this.tone(185, 'sawtooth', 0.22, 0.09, 0.12);
  }
}

window.sfx = new SoundEngine();
