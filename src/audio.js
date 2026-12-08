// Storm sound, all synthesised: rain bed, transformer hum, thunder and the zap of a jar filling.
export class Sound {
  constructor() { this.ctx = null; this.on = false; }

  start() {
    if (this.ctx) { this.ctx.resume(); this.setOn(true); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.3;
    this.master.connect(comp).connect(c.destination);

    const len = c.sampleRate * 3;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // rain: a hiss and a lower patter
    const rain = this.src(true);
    const hp = this.filter('highpass', 1500), lp = this.filter('lowpass', 8000);
    const rg = c.createGain(); rg.gain.value = 0.07;
    rain.connect(hp).connect(lp).connect(rg).connect(this.master);
    const pat = this.src(true, 0.7);
    const bp = this.filter('bandpass', 520, 0.6);
    const pg = c.createGain(); pg.gain.value = 0.09;
    pat.connect(bp).connect(pg).connect(this.master);

    // transformer hum
    this.hum = c.createGain(); this.hum.gain.value = 0.012;
    const hl = this.filter('lowpass', 260);
    for (const f of [50, 100.4, 150.2]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(hl); o.start(); }
    hl.connect(this.hum).connect(this.master);
    this.setOn(true);
  }

  src(loop, rate = 1) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.loop = loop; s.playbackRate.value = rate;
    s.start(this.ctx.currentTime, Math.random() * 2);
    return s;
  }

  filter(type, f, q = 0.7) {
    const b = this.ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q;
    return b;
  }

  setOn(on) {
    this.on = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? 0.9 : 0, t, 0.08);
  }

  thunder(strength = 1) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime;
    // the crack
    const cr = this.src(false, 1.6), ch = this.filter('highpass', 1700), cg = c.createGain();
    cg.gain.setValueAtTime(0.0001, t);
    cg.gain.exponentialRampToValueAtTime(0.55 * strength, t + 0.004);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    cr.connect(ch).connect(cg).connect(this.master); cr.stop(t + 0.3);
    // the roll
    const b = this.src(false, 0.5), bl = this.filter('lowpass', 2600), bg = c.createGain();
    bl.frequency.setValueAtTime(2600, t);
    bl.frequency.exponentialRampToValueAtTime(110, t + 1.1);
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.7 * strength, t + 0.03);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    b.connect(bl).connect(bg).connect(this.master); b.stop(t + 2.6);
    // the thump
    const o = c.createOscillator(), og = c.createGain();
    o.frequency.setValueAtTime(62, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.9);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 1.5);
  }

  rumble() {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime;
    const b = this.src(false, 0.35), bl = this.filter('lowpass', 300), bg = c.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.22, t + 0.25);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    b.connect(bl).connect(bg).connect(this.master); b.stop(t + 2.4);
  }

  zap(k = 0) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(520 + k * 140, t);
    o.frequency.exponentialRampToValueAtTime(1500 + k * 260, t + 0.07);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.15);
  }

  surge() {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime;
    this.hum.gain.cancelScheduledValues(t);
    this.hum.gain.setValueAtTime(0.06, t);
    this.hum.gain.exponentialRampToValueAtTime(0.012, t + 1.6);
  }
}
