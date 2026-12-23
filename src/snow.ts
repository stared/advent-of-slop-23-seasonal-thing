// What has walked in the snow of a room. Seen from above, a map of how deep it is trodden.
export const TROD = 192; // cells each way

export type Step = { x: number; z: number; way: number; foot: number; at: number; answered: boolean };

export class Snow {
  map = new Uint8Array(TROD * TROD);
  version = 0;
  steps: Step[] = [];

  constructor(private w: number, private d: number) {}

  // One foot, pointing where one goes
  tread(x: number, z: number, way: number, foot: number, size = 1): void {
    const [sin, cos] = [-Math.sin(way), Math.cos(way)];
    x += cos * foot * 0.1 * size;
    z -= sin * foot * 0.1 * size;
    const [cw, cd] = [(2 * this.w) / TROD, (2 * this.d) / TROD];
    const [long, wide, reach] = [0.17 * size, 0.078 * size, 0.3 * size];
    const at = (v: number, half: number, cell: number): number => Math.floor((v + half) / cell);
    for (let j = at(z - reach, this.d, cd); j <= at(z + reach, this.d, cd); j++)
      for (let i = at(x - reach, this.w, cw); i <= at(x + reach, this.w, cw); i++) {
        if (i < 1 || j < 1 || i >= TROD - 1 || j >= TROD - 1) continue;
        const [ex, ez] = [(i + 0.5) * cw - this.w - x, (j + 0.5) * cd - this.d - z];
        const [along, across] = [(ex * sin + ez * cos) / long, (ex * cos - ez * sin) / wide];
        const deep = Math.min(1, Math.max(0, 1.6 - Math.hypot(along, across * (1 - 0.18 * along)))) * 255;
        const n = j * TROD + i;
        if (deep > (this.map[n] ?? 0)) this.map[n] = deep;
      }
    this.version++;
  }

  // Of whoever came
  walk(x: number, z: number, way: number, foot: number, at: number): void {
    this.tread(x, z, way, foot);
    this.steps.push({ x, z, way, foot, at, answered: false });
    if (this.steps.length > 400) this.steps.shift();
  }

  // Beside those that are a while old, and that nobody is looking at, there are others, smaller
  answer(now: number, hidden: (x: number, z: number) => boolean): void {
    for (const s of this.steps) {
      if (s.answered || now - s.at < 9) continue;
      const [x, z] = [s.x + Math.cos(s.way) * 0.52, s.z + Math.sin(s.way) * 0.52];
      if (Math.abs(x) > this.w - 0.3 || Math.abs(z) > this.d - 0.3 || !hidden(x, z)) continue;
      s.answered = true;
      this.tread(x - Math.sin(s.way) * 0.2, z + Math.cos(s.way) * 0.2, s.way + (Math.random() - 0.5) * 0.25, s.foot, 0.72);
    }
  }
}
