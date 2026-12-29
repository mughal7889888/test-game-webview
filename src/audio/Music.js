/** Generative soundtrack: slow pads, a low drone and a plucked flute-like line in D minor pentatonic. Nothing is recorded. */
const CHORDS = [[38, 57, 60, 65], [34, 53, 58, 62], [41, 57, 60, 64], [36, 55, 60, 62]];
const SCALE = [62, 65, 67, 69, 72, 74, 77];
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

export class Music {
  constructor(ctx, out, echo) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(out);
    const send = ctx.createGain(); send.gain.value = 0.6;
    this.bus.connect(send).connect(echo);
    this.next = ctx.currentTime + 0.2; this.bar = 0; this.note = 3;
    this.timer = setInterval(() => this.#schedule(), 250);
  }

  setLevel(v) { this.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.25); }

  #voice(type, freq, at, len, peak, attack, cutoff, pan = 0) {
    const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    o.type = type; o.frequency.value = freq; o.detune.value = (Math.random() - 0.5) * 9;
    f.type = 'lowpass'; f.frequency.value = cutoff; p.pan.value = pan;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    o.connect(f).connect(g).connect(p).connect(this.bus);
    o.start(at); o.stop(at + len + 0.05);
  }

  #schedule() {
    while (this.next < this.ctx.currentTime + 1) {
      const t = Math.max(this.next, this.ctx.currentTime), BAR = 7.2, chord = CHORDS[this.bar % CHORDS.length];
      chord.forEach((n, i) => { for (const s of [-1, 1]) this.#voice(i ? 'sawtooth' : 'triangle', hz(n) * (1 + s * 0.0022), t, BAR * 1.35, i ? 0.028 : 0.10, 2.6, i ? 620 : 300, s * 0.5); });
      if (this.bar % 8 > 1) for (let k = 0; k < 8; k++) {
        if (Math.random() > (k % 2 ? 0.35 : 0.62)) continue;
        this.note = Math.max(0, Math.min(SCALE.length - 1, this.note + Math.round((Math.random() - 0.5) * 4)));
        this.#voice('triangle', hz(SCALE[this.note]), t + (k * BAR) / 8, 2.4, 0.07, 0.03, 1900, (Math.random() - 0.5) * 0.7);
      }
      this.bar++; this.next = t + BAR;
    }
  }
}
