// audio.js — procedural WebAudio: a puttering radial engine whose pitch
// follows the throttle, wind that rises with airspeed, a warm chime for
// each lantern ring, and the thump or splash of arrival. No audio files.

export class LanternAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Browsers want a user gesture first; main.js calls this on Enter/click.
  wake() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch set per frame.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();

    // Wind: looping filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.wind = ctx.createBufferSource();
    this.wind.buffer = buffer;
    this.wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.wind.start();
  }

  // Called every frame while flying.
  updateFlight(throttle, speed, boost, stalled) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 46 + throttle * 74 + (boost ? 16 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 1.5 + 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(320 + throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.05 + throttle * 0.075, t, 0.1);
    this.windGain.gain.setTargetAtTime(
      this.muted ? 0 : Math.min(0.16, Math.max(0, (speed - 34)) * 0.0022), t, 0.15);
    this.windFilter.frequency.setTargetAtTime(520 + speed * 9, t, 0.2);
    if (stalled && !this.muted) this.stallHorn();
  }

  // A short two-tone horn, throttled so it warns rather than screams.
  stallHorn() {
    const now = performance.now();
    if (this.lastHorn && now - this.lastHorn < 650) return;
    this.lastHorn = now;
    this.tone(880, 0.09, 'square', 0.05);
    setTimeout(() => this.tone(880, 0.09, 'square', 0.05), 130);
  }

  tone(freq, dur, type = 'sine', vol = 0.12, when = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + when;
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  // Each ring chimes a step up a pentatonic ladder — the run sings.
  ringChime(index) {
    const ladder = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5, 1568, 1760];
    const base = ladder[Math.min(index, ladder.length - 1)];
    this.tone(base, 0.7, 'sine', 0.16);
    this.tone(base * 2, 0.45, 'sine', 0.06, 0.02);
    this.tone(base * 1.5, 0.55, 'triangle', 0.08, 0.09);
  }

  gearClunk() { this.tone(120, 0.16, 'triangle', 0.18); this.tone(84, 0.22, 'sine', 0.2, 0.05); }
  splash() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.wind.buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(240, ctx.currentTime + 0.7);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    src.stop(ctx.currentTime + 0.85);
  }
  thump() { this.tone(58, 0.4, 'sine', 0.32); this.tone(96, 0.25, 'triangle', 0.16, 0.02); }
  fanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      this.tone(f, 0.6, 'triangle', 0.14, i * 0.13));
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
