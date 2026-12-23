// All sound is made here: ice, water, a wind that has got indoors, and a carol that nobody quite remembers.
import { clamp, type Mind } from './mind';

type Heard = { thaw: number; near: number; under: boolean; shut: boolean; stare: number; mind: Mind };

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

  pause(quiet: boolean): void {
    void (quiet ? this.ctx.suspend() : this.ctx.resume());
  }

  hear({ thaw, near, under, shut, stare, mind }: Heard): void {
    const { ctx, next } = this;
    const now = ctx.currentTime;
    const r = Math.random;
    const ease = (p: AudioParam, v: number, s = 0.6): unknown => p.setTargetAtTime(v, now, s);
    ease(this.lid.frequency, under ? 380 : shut ? 900 : 9000 * 0.12 ** stare, under ? 1 : 0.2);
    // It goes away for a while, and that is worse.
    const swell = Math.max(0.06, Math.sin(now * 0.11) * 0.6 + Math.sin(now * 0.047 + 1) * 0.6);
    const gust = 0.5 + 0.5 * Math.sin(now * 0.23) * Math.sin(now * 0.071 + 2);
    ease(this.wind.gain.gain, (0.03 + 0.12 * gust) * (1 - thaw * 0.7));
    ease(this.wind.filter.frequency, 230 + 260 * gust);
    ease(this.breath.gain, shut || under ? 0.11 * Math.max(0, Math.sin(now * 1.45)) ** 2 : 0, 0.15);
    ease(this.hum.gain, (0.012 + 0.03 * near + 0.028 * mind.dread) * swell + (shut ? 0.03 : 0), 1.5);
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
    if (now > next.note) {
      const [step, beats] = carol[this.place % carol.length] ?? [0, 3];
      const lost = mind.seen * 0.75;
      if (r() > lost * 0.4) {
        const wrong = r() < lost ? (r() < 0.5 ? -1 : 1) : 0;
        const f = 392 * 2 ** ((step + wrong) / 12) * (1 + (r() - 0.5) * 0.02 * (0.4 + mind.unrest * 2));
        const loud = 0.05 + 0.05 * Math.max(mind.longing, mind.stillness);
        this.tone(now, f, f * 0.994, 3, 3.6, loud, -0.3, 0.03);
        this.tone(now, f * 2.76, f * 2.75, 1, 1.1, loud * 0.25, -0.3, 0.03);
      }
      this.place++;
      next.note = now + beats * 0.62 + (this.place % 4 === 0 ? 2 + r() * 7 : 0) + (this.place % carol.length === 0 ? 25 : 0);
    }
  }
}
