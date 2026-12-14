// All sound is synthesized with WebAudio — no files, no network. A soft
// dawn pad under everything, water noises for casts and splashes, a bright
// plink for the bite, and a little arpeggio when a fish lands in the net.

export class LakeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.padNodes = null;
  }

  // Browsers insist on a user gesture before audio; call this from input.
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(this.ctx.destination);
    this.startPad();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }

  // Two detuned triangles through a slow filter: morning air, barely there.
  startPad() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    for (const freq of [196, 294, 392]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (freq % 7) - 3;
      osc.connect(filter);
      osc.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
    filter.connect(gain);
    gain.connect(this.master);
    this.padNodes = { gain, filter };
  }

  tone(freq, { type = 'sine', dur = 0.2, vol = 0.2, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // Filtered noise burst: splashes, casts, thrashing.
  noise({ dur = 0.3, vol = 0.25, from = 1600, to = 300, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
  }

  cast() { this.noise({ dur: 0.35, vol: 0.12, from: 700, to: 2400 }); }
  splash(big = false) {
    this.noise({ dur: big ? 0.55 : 0.3, vol: big ? 0.4 : 0.22, from: 1900, to: 260 });
    this.tone(big ? 220 : 330, { dur: 0.18, vol: 0.08, slideTo: 110 });
  }
  bite() {
    this.tone(1320, { type: 'triangle', dur: 0.14, vol: 0.22 });
    this.tone(1760, { type: 'triangle', dur: 0.2, vol: 0.18, delay: 0.07 });
    this.splash(false);
  }
  hook() { this.tone(520, { type: 'square', dur: 0.12, vol: 0.07, slideTo: 880 }); }
  reelTick() { this.tone(2100, { type: 'square', dur: 0.03, vol: 0.03 }); }
  strain() { this.tone(140, { type: 'sawtooth', dur: 0.16, vol: 0.05, slideTo: 190 }); }
  snap() {
    this.noise({ dur: 0.12, vol: 0.3, from: 3200, to: 900 });
    this.tone(880, { dur: 0.3, vol: 0.12, slideTo: 220 });
  }
  escape() { this.tone(660, { dur: 0.35, vol: 0.1, slideTo: 330 }); this.splash(false); }
  caught(rare = false) {
    const notes = rare ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047];
    notes.forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.32, vol: 0.16, delay: i * 0.09 }));
    this.splash(true);
  }
  bird() {
    const base = 2400 + Math.random() * 900;
    this.tone(base, { dur: 0.09, vol: 0.035, slideTo: base * 1.25 });
    this.tone(base * 1.1, { dur: 0.08, vol: 0.03, slideTo: base * 0.9, delay: 0.12 });
  }
}
