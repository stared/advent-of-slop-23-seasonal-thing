// All sound is made here: ice, water, a wind that has got indoors, and a carol that nobody quite remembers.
import { clamp, type Mind } from './mind';

export type Ground = 'snow' | 'wood' | 'stone' | 'water';
type Heard = { size: number; rain: number; hiss: number; thaw: number; near: number; under: boolean; shut: boolean; stare: number; home: number; side: number; power: number; mind: Mind };

// "Stille Nacht", F. X. Gruber, 1818. Semitones from the first note, and beats.
const carol: [number, number][] = [
  [0, 3], [2, 1], [0, 2], [-3, 6], [0, 3], [2, 1], [0, 2], [-3, 6],
  [7, 4], [7, 2], [4, 6], [5, 4], [5, 2], [0, 6],
];

export class Sound {
  private ctx = new AudioContext();
  private out = this.ctx.createGain();
  private wet = this.ctx.createGain();
  private lid = this.ctx.createBiquadFilter();
  private wind: { gain: GainNode; filter: BiquadFilterNode };
  private breath: GainNode;
  private drone: OscillatorNode[] = [];
  private hum: GainNode;
  private rain: GainNode;
  private hiss: GainNode;
  private noise: AudioBuffer;
  private next = { drip: 0, crack: 0, note: 0, beat: 0 };
  private place = 0;

  constructor() {
    const { ctx } = this;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const room = ctx.createConvolver();
    const tail = ctx.createBuffer(2, ctx.sampleRate * 6, ctx.sampleRate);
    for (const side of [0, 1]) {
      const d = tail.getChannelData(side);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        low += (Math.random() * 2 - 1 - low) * (0.65 * (1 - t) ** 2 + 0.03);
        d[i] = low * (1 - t) ** 3.2;
      }
    }
    room.buffer = tail;
    this.lid.type = 'lowpass';
    this.lid.frequency.value = 9000;
    const limit = ctx.createDynamicsCompressor();
    this.wet.connect(room).connect(this.lid);
    this.lid.connect(this.out).connect(limit).connect(ctx.destination);
    this.out.gain.value = 0;
    this.out.gain.setTargetAtTime(1.1, ctx.currentTime, 2.5);

    const air = (type: BiquadFilterType, frequency: number, q: number): { gain: GainNode; filter: BiquadFilterNode } => {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.lid);
      source.start();
      return { gain, filter };
    };
    this.wind = air('bandpass', 320, 2.2);
    this.breath = air('bandpass', 700, 0.8).gain;
    this.rain = air('highpass', 1500, 0.3).gain;
    this.hiss = air('bandpass', 5200, 0.5).gain;

    this.hum = ctx.createGain();
    this.hum.gain.value = 0.05;
    this.hum.connect(this.lid);
    for (const [f, type] of [[36.7, 'sine'], [55.1, 'triangle'], [73.7, 'sine'], [110.9, 'sine']] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(this.hum);
      o.start();
      this.drone.push(o);
    }
    this.next = { drip: ctx.currentTime + 2, crack: ctx.currentTime + 4, note: ctx.currentTime + 9, beat: ctx.currentTime };
  }

  private tone(at: number, from: number, to: number, slide: number, length: number, loud: number, pan: number, dry = 0.2, type: OscillatorType = 'sine'): void {
    const { ctx } = this;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + slide);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + Math.min(0.012, length / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    p.pan.value = pan;
    const straight = ctx.createGain();
    straight.gain.value = dry;
    o.connect(g).connect(p);
    p.connect(this.wet);
    p.connect(straight).connect(this.lid);
    o.start(at);
    o.stop(at + length + 0.05);
  }

  // A short piece of noise
  private brush(at: number, frequency: number, q: number, length: number, loud: number, pan: number, dry: number): void {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + length * 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    const straight = ctx.createGain();
    straight.gain.value = dry;
    source.connect(filter).connect(g).connect(p);
    p.connect(this.wet);
    p.connect(straight).connect(this.lid);
    source.start(at, Math.random() * 3, length + 0.05);
  }

  // One foot
  step(on: Ground, deep: number, foot: number): void {
    const now = this.ctx.currentTime + 0.005;
    const r = Math.random;
    const pan = foot * 0.12;
    const brush = (at: number, f: number, q: number, length: number, loud: number, side: number, dry: number): void => this.brush(at, f, q, length, loud * 2.6, side, dry);
    const tone = (at: number, from: number, to: number, slide: number, length: number, loud: number, side: number, dry: number, type?: OscillatorType): void => this.tone(at, from, to, slide, length, loud * 1.8, side, dry, type);
    if (on === 'snow') {
      for (let i = 0; i < 6; i++) brush(now + i * 0.024 + r() * 0.012, 900 + r() * 1900, 1.6, 0.05 + r() * 0.05, 0.1 + r() * 0.1, pan, 0.9);
      tone(now, 95, 60, 0.05, 0.1, 0.05, pan, 0.8);
    } else if (on === 'water') {
      brush(now, 420 + r() * 200, 0.9, 0.42, 0.2 + 0.1 * deep, pan, 0.6);
      brush(now + 0.09, 1300 + r() * 700, 1.2, 0.3, 0.08, -pan, 0.4);
      for (let i = 0; i < 3; i++) { const f = 300 + r() * 600; tone(now + 0.08 + r() * 0.3, f, f * 1.8, 0.05, 0.09, 0.03, r() - 0.5, 0.3); }
    } else if (on === 'wood') {
      tone(now, 120 + r() * 25, 62, 0.05, 0.13, 0.17, pan, 0.6);
      brush(now, 620, 1.2, 0.05, 0.1, pan, 0.5);
      if (r() < 0.13) { const f = 210 + r() * 160; tone(now + 0.08, f, f * (1.15 + r() * 0.3), 0.25, 0.34, 0.022, pan, 0.4, 'sawtooth'); }
    } else {
      brush(now, 1700 + r() * 500, 1.4, 0.035, 0.12, pan, 0.4);
      tone(now, 105, 70, 0.04, 0.08, 0.09, pan, 0.5);
    }
  }

  // One step more than were taken
  after(): void {
    const at = this.ctx.currentTime + 0.42 + Math.random() * 0.25;
    this.tone(at, 112, 58, 0.06, 0.16, 0.3, Math.random() - 0.5, 0.05);
    this.brush(at, 480, 1, 0.07, 0.25, 0, 0.03);
  }

  // Not in this room. What it is goes by who is listening
  elsewhere(mind: Mind): void {
    const r = Math.random;
    const now = this.ctx.currentTime + 0.1;
    const side = r() < 0.5 ? -0.7 : 0.7;
    const { longing, unrest, stillness } = mind;
    let at = r() * (longing ** 2 + unrest ** 2 + stillness ** 2);
    if ((at -= longing ** 2) < 0) {
      if (r() < 0.5) {
        // A cup is put down, and a spoon
        this.tone(now, 1240, 1190, 0.05, 0.22, 0.08, side, 0.02, 'triangle');
        this.tone(now, 240, 170, 0.04, 0.09, 0.2, side, 0.02);
        this.tone(now + 0.5 + r() * 0.5, 2130, 2110, 0.05, 0.4, 0.035, side, 0.02);
      } else {
        // A chair is drawn up
        for (let i = 0; i < 9; i++) this.brush(now + i * 0.045 + r() * 0.015, 260 + i * 9, 5, 0.06, 0.5, side, 0.02);
        this.tone(now + 0.6, 98, 64, 0.05, 0.14, 0.3, side, 0.03);
      }
    } else if ((at -= unrest ** 2) < 0) {
      // Somebody hurries past
      const n = 7 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) this.tone(now + i * 0.29 + r() * 0.03, 104 + (i % 2) * 9, 60, 0.05, 0.12, 0.32 * Math.sin(((i + 0.7) / n) * Math.PI), side * (1 - (2 * i) / n), 0.03);
    } else {
      // Breath
      this.brush(now, 620, 1.4, 1.5, 0.22, side * 0.5, 0.12);
      this.brush(now + 1.9, 420, 1.4, 2.1, 0.26, side * 0.5, 0.12);
    }
  }

  // Ice coming down
  fall(size: number, near: number): void {
    const now = this.ctx.currentTime;
    const loud = Math.min(1, 0.25 + size * 1.6) * near;
    this.tone(now, 88, 30, 0.3, 1.1, 0.5 * loud, Math.random() - 0.5, 0.5);
    for (let i = 0; i < 9; i++) this.tone(now + Math.random() * 0.5 * (0.4 + size), 1400 + Math.random() * 3800, 300 + Math.random() * 500, 0.06, 0.1 + Math.random() * 0.2, 0.09 * loud, Math.random() * 1.6 - 0.8, 0.35, 'triangle');
  }

  shift(): void {
    // Something heavy, a few rooms away
    this.tone(this.ctx.currentTime, 62, 28, 0.9, 2.4, 0.35, Math.random() - 0.5, 0.3);
  }

  // The electricity
  relay(on: boolean): void {
    const now = this.ctx.currentTime;
    this.brush(now, 1500, 1.2, 0.03, 0.5, 0.2, 0.5);
    this.tone(now, on ? 58 : 100, on ? 100 : 36, on ? 0.4 : 1.3, on ? 0.9 : 2, 0.22, 0.2, 0.3, 'triangle');
  }

  // Only while something is being pressed may it begin
  wake(): void {
    if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume().catch(() => {});
  }

  pause(quiet: boolean): void {
    void (quiet ? this.ctx.suspend() : this.ctx.resume());
  }

  hear({ size, rain, hiss, thaw, near, under, shut, stare, home, side, power, mind }: Heard): void {
    const { ctx, next } = this;
    const now = ctx.currentTime;
    const r = Math.random;
    const ease = (p: AudioParam, v: number, s = 0.6): unknown => p.setTargetAtTime(v, now, s);
    ease(this.lid.frequency, under ? 380 + 900 * home : shut ? 900 : 9000 * 0.12 ** stare, under ? 1 : 0.2);
    // Snow swallows a sound, and a hall gives it back
    ease(this.wet.gain, 0.08 + 0.95 * size, 0.5);
    ease(this.rain.gain, rain * 0.075, 0.5);
    ease(this.hiss.gain, hiss * 0.022 * power, 0.05);
    // It goes away for a while, and that is worse.
    const swell = Math.max(0.06, Math.sin(now * 0.11) * 0.6 + Math.sin(now * 0.047 + 1) * 0.6);
    const gust = 0.5 + 0.5 * Math.sin(now * 0.23) * Math.sin(now * 0.071 + 2);
    ease(this.wind.gain.gain, (0.03 + 0.12 * gust) * (1 - thaw * 0.7) * (0.15 + 0.85 * power));
    ease(this.wind.filter.frequency, 230 + 260 * gust);
    ease(this.breath.gain, shut || under ? 0.11 * Math.max(0, Math.sin(now * 1.45)) ** 2 : 0, 0.15);
    ease(this.hum.gain, (0.012 + 0.03 * near + 0.028 * mind.dread) * swell * power + (shut ? 0.03 : 0), power < 0.5 ? 0.12 : 1.5);
    this.drone.forEach((o, i) => ease(o.detune, Math.sin(now * (0.05 + i * 0.017)) * (8 + 60 * mind.unrest) + i * 45 * mind.dread, 1));

    if (now > next.drip) {
      const f = 500 + r() * 1500;
      if (!under) this.tone(now, f, f * 1.7, 0.05, 0.12, 0.07 + 0.11 * r(), r() * 1.8 - 0.9);
      else this.tone(now, 120 + r() * 200, 420, 0.16, 0.2, 0.16, r() - 0.5);
      next.drip = now + (0.15 + r() * 3.4) * (1.5 - thaw * 1.15);
    }
    if (now > next.crack) {
      // A lake settling: high sounds run through ice faster than low ones, so a crack arrives as a falling note.
      const pan = r() * 1.6 - 0.8;
      if (r() < 0.6) for (let i = 0; i < 1 + r() * 3; i++) this.tone(now + i * (0.1 + r() * 0.25), 2600 + r() * 1500, 90 + r() * 60, 0.24, 0.5, 0.15, pan, 0.1);
      else this.tone(now, 95 + r() * 40, 41, 2.6, 3.2, 0.2, pan, 0.15, 'triangle');
      next.crack = now + 5 + r() * 15 + thaw * 14;
    }
    const beat = Math.max(near, shut ? 0.8 : 0) * (0.4 + mind.dread);
    if (now > next.beat) {
      if (beat > 0.12) {
        this.tone(now, 52, 34, 0.12, 0.26, 0.18 * beat, 0, 0.7);
        this.tone(now + 0.27, 47, 32, 0.12, 0.24, 0.11 * beat, 0, 0.7);
      }
      next.beat = now + 1.35 - 0.35 * clamp(beat);
    }
    if (power < 0.5) next.note = Math.max(next.note, now + 3); // nor does anyone sing
    if (now > next.note) {
      const [step, beats] = carol[this.place % carol.length] ?? [0, 3];
      // By the lit house it is remembered as it was, and comes from there
      const lost = mind.seen * 0.75 * (1 - home);
      if (r() > lost * 0.4) {
        const wrong = r() < lost ? (r() < 0.5 ? -1 : 1) : 0;
        const f = 392 * 2 ** ((step + wrong) / 12) * (1 + (r() - 0.5) * 0.02 * (0.4 + mind.unrest * 2) * (1 - home));
        const loud = (0.05 + 0.05 * Math.max(mind.longing, mind.stillness)) * (1 + 0.9 * home);
        const from = -0.3 + (side + 0.3) * home;
        const dry = 0.03 + 0.3 * home;
        this.tone(now, f, f * (0.994 + 0.006 * home), 3, 3.6, loud, from, dry);
        this.tone(now, f * 2.76, f * 2.75, 1, 1.1, loud * 0.25, from, dry);
      }
      this.place++;
      next.note = now + beats * 0.62 + ((this.place % 4 === 0 ? 2 + r() * 7 : 0) + (this.place % carol.length === 0 ? 25 : 0)) * (1 - 0.8 * home);
    }
  }
}
