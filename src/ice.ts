// Ice, as an amount in each small cell of a block. It melts where something warms it, falls when nothing holds it up,
// and is drawn from the distances to its surface.
export const GX = 22;
export const GY = 28;
export const GZ = 22;
const N = GX * GY * GZ;
const at = (i: number, j: number, k: number): number => i + GX * (j + GY * k);

const smooth = (t: number): number => t * t * (3 - 2 * t);
// Some of it is harder than the rest: one grain for all blocks, read from different places.
const GRAIN = 32;
const grain = (() => {
  const make = (step: number): Float32Array => {
    const m = GRAIN / step;
    const v = Float32Array.from({ length: m ** 3 }, Math.random);
    const out = new Float32Array(GRAIN ** 3);
    const get = (x: number, y: number, z: number): number => v[(x % m) + m * ((y % m) + m * (z % m))] ?? 0;
    for (let z = 0; z < GRAIN; z++)
      for (let y = 0; y < GRAIN; y++)
        for (let x = 0; x < GRAIN; x++) {
          const [a, b, c] = [x / step, y / step, z / step];
          const [i, j, k] = [Math.floor(a), Math.floor(b), Math.floor(c)];
          const [u, w, t] = [smooth(a - i), smooth(b - j), smooth(c - k)];
          const line = (jj: number, kk: number): number => get(i, jj, kk) * (1 - u) + get(i + 1, jj, kk) * u;
          out[x + GRAIN * (y + GRAIN * z)] =
            (line(j, k) * (1 - w) + line(j + 1, k) * w) * (1 - t) + (line(j, k + 1) * (1 - w) + line(j + 1, k + 1) * w) * t;
        }
    return out;
  };
  const [wide, fine] = [make(8), make(4)];
  return wide.map((v, i) => v * 0.6 + (fine[i] ?? 0) * 0.4);
})();
export const grainAt = (x: number, y: number, z: number): number =>
  grain[(Math.floor(x) & 31) + GRAIN * ((Math.floor(y) & 31) + GRAIN * (Math.floor(z) & 31))] ?? 0;

export type Heat = {
  air: number;
  sun: ((x: number, y: number, z: number) => number) | null;
  toSun: [number, number, number];
  lamp: { x: number; y: number; z: number; w: number } | null;
  // Warmth from what is inside, wherever it is
  within: ((x: number, y: number, z: number) => number) | null;
  water: number; // its level, from the floor
  gaze: { x: number; y: number; z: number; w: number } | null;
  holds: (x: number, y: number, z: number) => boolean; // ice frozen to what is inside does not fall
};
export type Fall = { size: number; x: number; z: number };

export class Ice {
  amount = new Float32Array(N);
  far = new Float32Array(N); // distance to the surface, in cells, below zero inside
  version = 0;
  start = 0;
  left = 0;
  private loose = new Uint8Array(N);
  private falling = 0; // speed, cells per second, 0 if nothing falls
  private offset = 0;
  private wait = Math.random();
  private every = this.wait;
  private seed = Math.floor(Math.random() * 1000);

  // shape: below zero where there is ice, in metres
  constructor(public s: number, public x: number, public z: number, shape: (x: number, y: number, z: number) => number) {
    this.each((n, x, y, z, i, j, k) => {
      const bump = (grainAt(i * 0.8 + this.seed, j * 0.45, k * 0.8) - 0.5) * Math.min(3.4, 0.42 / s);
      const edge = i === 0 || k === 0 || j === GY - 1 || i === GX - 1 || k === GZ - 1;
      const v = 0.5 - shape(x, y, z) / s - bump;
      this.amount[n] = Math.min(edge && s < 0.2 ? 0 : 1, Math.max(0, v));
    });
    this.measure();
    this.start = this.left;
  }

  private each(f: (n: number, x: number, y: number, z: number, i: number, j: number, k: number) => void): void {
    let n = 0;
    for (let k = 0; k < GZ; k++)
      for (let j = 0; j < GY; j++)
        for (let i = 0; i < GX; i++) f(n++, (i + 0.5 - GX / 2) * this.s + this.x, (j + 0.5) * this.s, (k + 0.5 - GZ / 2) * this.s + this.z, i, j, k);
  }

  // Metres to the surface, below zero inside
  distance(x: number, y: number, z: number): number {
    const i = (x - this.x) / this.s + GX / 2 - 0.5;
    const j = y / this.s - 0.5;
    const k = (z - this.z) / this.s + GZ / 2 - 0.5;
    const out = Math.hypot(Math.max(-i, i - GX + 1, 0), Math.max(j - GY + 1, 0), Math.max(-k, k - GZ + 1, 0));
    const c = (v: number, m: number): number => Math.min(m - 1.001, Math.max(0, v));
    const [a, b, d] = [c(i, GX), c(j, GY), c(k, GZ)];
    const [i0, j0, k0] = [Math.floor(a), Math.floor(b), Math.floor(d)];
    let sum = 0;
    for (let q = 0; q < 8; q++) {
      const [u, v, w] = [q & 1, (q >> 1) & 1, q >> 2];
      sum += (this.far[at(i0 + u, j0 + v, k0 + w)] ?? 9) * (u ? a - i0 : 1 - a + i0) * (v ? b - j0 : 1 - b + j0) * (w ? d - k0 : 1 - d + k0);
    }
    return (sum + out) * this.s;
  }

  // Returns what has come down
  live(dt: number, heat: Heat, every = 0.25): Fall | null {
    const fall = this.falling > 0 ? this.drop(dt) : null;
    this.wait -= dt;
    if (this.wait > 0 || this.left <= 0) return fall;
    const step = this.every - this.wait;
    this.wait = this.every = every;
    this.melt(step, heat);
    if (this.falling === 0) this.support(heat);
    this.measure();
    return fall;
  }

  private melt(dt: number, heat: Heat): void {
    const { amount, s } = this;
    const [lx, ly, lz] = heat.toSun;
    const level = heat.water;
    const pace = (0.0042 / s) * dt; // the same metres for coarse cells
    this.each((n, x, y, z, i, j, k) => {
      const a = amount[n] ?? 0;
      if (a <= 0) return;
      const free = (ii: number, jj: number, kk: number): boolean =>
        ii < 0 || kk < 0 || ii >= GX || kk >= GZ || jj >= GY || (jj >= 0 && (amount[at(ii, jj, kk)] ?? 0) < 0.45);
      const bare = a < 0.97 || free(i + 1, j, k) || free(i - 1, j, k) || free(i, j + 1, k) || free(i, j - 1, k) || free(i, j, k + 1) || free(i, j, k - 1);
      let h = heat.within ? heat.within(x, y, z) : 0;
      if (!bare && h < 0.01) return;
      if (bare) {
        // What runs down the sides cuts grooves
        const groove = 0.4 + 1.2 * grainAt(i * 1.9 + this.seed, 3, k * 1.9 + this.seed);
        h += heat.air * groove;
        if (heat.sun) {
          const b = heat.sun(x, y, z);
          if (b > 0.02) {
            let clear = 1;
            for (let t = 1.5; t < 12; t += 1) {
              const [u, v, w] = [Math.round(i + lx * t), Math.round(j + ly * t), Math.round(k + lz * t)];
              if (u < 0 || w < 0 || u >= GX || w >= GZ || v >= GY) break;
              if ((amount[at(u, v, w)] ?? 0) > 0.5) {
                clear = 0.06;
                break;
              }
            }
            h += b * clear;
          }
        }
        if (heat.lamp) {
          const r2 = (x - heat.lamp.x) ** 2 + (y - heat.lamp.y) ** 2 + (z - heat.lamp.z) ** 2;
          h += (0.5 * heat.lamp.w) / (0.35 + r2);
        }
        if (y < level) h += 0.35 + 1.5 * Math.exp(-(((level - y) / (1.3 * s)) ** 2));
        if (heat.gaze) {
          const r2 = (x - heat.gaze.x) ** 2 + (y - heat.gaze.y) ** 2 + (z - heat.gaze.z) ** 2;
          h += heat.gaze.w * Math.exp(-r2 / 0.05);
        }
      }
      if (h > 0) amount[n] = Math.max(0, a - h * pace * (0.45 + 1.1 * grainAt(i + this.seed, j, k)));
    });
  }

  private support(heat: Heat): void {
    const { amount, loose } = this;
    const held = new Uint8Array(N);
    const queue: number[] = [];
    this.each((n, x, y, z, _i, j) => {
      if ((amount[n] ?? 0) > 0.4 && (j === 0 || heat.holds(x, y, z))) {
        held[n] = 1;
        queue.push(n);
      }
    });
    for (let n = queue.pop(); n !== undefined; n = queue.pop()) {
      const i = n % GX;
      const j = Math.floor(n / GX) % GY;
      const k = Math.floor(n / (GX * GY));
      const go = (ok: boolean, m: number): void => {
        if (ok && !held[m] && (amount[m] ?? 0) > 0.4) {
          held[m] = 1;
          queue.push(m);
        }
      };
      go(i > 0, n - 1);
      go(i < GX - 1, n + 1);
      go(j > 0, n - GX);
      go(j < GY - 1, n + GX);
      go(k > 0, n - GX * GY);
      go(k < GZ - 1, n + GX * GY);
    }
    let count = 0;
    loose.fill(0);
    for (let n = 0; n < N; n++) if ((amount[n] ?? 0) > 0.4 && !held[n]) count += loose[n] = 1;
    if (count === 0) return;
    if (count < 7) for (let n = 0; n < N; n++) loose[n] && (amount[n] = 0);
    else {
      // What clings to it goes with it
      for (let n = 0; n < N; n++) if (!held[n] && (amount[n] ?? 0) > 0) loose[n] = 1;
      this.falling = 0.5;
      this.offset = 0;
    }
  }

  private drop(dt: number): Fall | null {
    const { amount, loose, s } = this;
    this.falling += (9 / s) * dt;
    this.offset += this.falling * dt;
    let landed = false;
    while (this.offset >= 1 && !landed) {
      this.offset -= 1;
      for (let n = 0; n < N && !landed; n++)
        if (loose[n]) {
          const j = Math.floor(n / GX) % GY;
          if ((amount[n] ?? 0) > 0.4 && (j === 0 || (!loose[n - GX] && (amount[n - GX] ?? 0) > 0.5))) landed = true;
        }
      if (landed) break;
      for (let k = 0; k < GZ; k++)
        for (let j = 0; j < GY; j++)
          for (let i = 0; i < GX; i++) {
            const n = at(i, j, k);
            if (!loose[n]) continue;
            loose[n] = 0;
            if (j > 0) {
              amount[n - GX] = Math.max(amount[n - GX] ?? 0, amount[n] ?? 0);
              loose[n - GX] = 1;
            }
            amount[n] = 0;
          }
    }
    let fall: Fall | null = null;
    if (landed) {
      let [size, x, z] = [0, 0, 0];
      this.each((n, cx, _y, cz, i, j, k) => {
        if (!loose[n]) return;
        size++;
        x += cx;
        z += cz;
        // Broken: only some lumps of it are left
        if (grainAt(i * 2.3, j * 2.3 + this.seed, k * 2.3) < 0.56) amount[n] = 0;
      });
      loose.fill(0);
      this.falling = 0;
      fall = { size: size * s ** 3, x: x / Math.max(1, size), z: z / Math.max(1, size) };
    }
    this.measure();
    return fall;
  }

  private measure(): void {
    const { amount, far } = this;
    const [Y, Z] = [GX, GX * GY];
    let left = 0;
    for (let n = 0; n < N; n++) {
      left += amount[n] as number;
      far[n] = 40;
    }
    // Where it changes between two neighbours, the surface is somewhere between them
    const between = (n: number, m: number): void => {
      const a = (amount[n] as number) - 0.5;
      const b = (amount[m] as number) - 0.5;
      if (a > 0 === b > 0) return;
      const t = a / (a - b);
      if (t < (far[n] as number)) far[n] = t;
      if (1 - t < (far[m] as number)) far[m] = 1 - t;
    };
    for (let k = 0, n = 0; k < GZ; k++)
      for (let j = 0; j < GY; j++)
        for (let i = 0; i < GX; i++, n++) {
          if (i < GX - 1) between(n, n + 1);
          if (j < GY - 1) between(n, n + Y);
          if (k < GZ - 1) between(n, n + Z);
        }
    // Along each axis there and back, and once more for the corners: near enough
    const line = (from: number, step: number, count: number): void => {
      let d = 40;
      let n = from;
      for (let q = 0; q < count; q++, n += step) {
        const f = far[n] as number;
        d = f < d + 1 ? f : d + 1;
        far[n] = d;
      }
      d = 40;
      n -= step;
      for (let q = 0; q < count; q++, n -= step) {
        const f = far[n] as number;
        d = f < d + 1 ? f : d + 1;
        far[n] = d;
      }
    };
    for (let k = 0; k < GZ; k++) for (let j = 0; j < GY; j++) line(j * Y + k * Z, 1, GX);
    for (let k = 0; k < GZ; k++) for (let i = 0; i < GX; i++) line(i + k * Z, Y, GY);
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) line(i + j * Y, Z, GZ);
    // That is the way round by the streets; as the crow flies it is less
    for (let n = 0; n < N; n++) {
      const f = far[n] as number;
      const d = f < 1 ? f : 1 + (f - 1) * 0.62;
      far[n] = (amount[n] as number) > 0.5 ? -d : d;
    }
    this.left = left < 14 ? 0 : left;
    this.version++;
  }
}
