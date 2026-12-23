// The row of rooms: what stands in each, and what becomes of it.
import { CELLS, SPOTS } from './shader';
import { clamp, type Mind } from './mind';

export const L = 7;

export type Room = {
  id: number;
  x: number;
  z: number; // from the middle of the room
  facing: number;
  ice: number;
  fir: number;
  figure: number;
  branch: number;
  lights: number;
  window: number;
  kind: number;
  where: number;
  bulb: number;
  dice: number;
  other: number; // grown, not built
  many: number; // how many more of it, before and behind
  what: number; // see uWhat in shader.ts
  wide: number; // half the width
  high: number;
  known: number; // seconds it has been looked at
};

export type Spot = { x: number; y: number; z: number; w: number };

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export class World {
  thaw = 0;
  rooms = new Map<number, Room>();
  spots: Spot[] = Array.from({ length: SPOTS }, () => ({ x: 0, y: -99, z: 0, w: 0 }));

  private lately: number[] = [];
  constructor(private mind: Mind, private first: boolean) {}

  // Never what the last rooms had
  private choose(): number {
    const all = [0, 1, 2, 3, 4, 5].filter((w) => !this.lately.includes(w));
    const what = all[Math.floor(Math.random() * all.length)] ?? 0;
    this.lately = [what, ...this.lately].slice(0, 3);
    return what;
  }

  bend(z: number): number {
    return this.crooked * (Math.sin(z * 0.21) * 1.4 + Math.sin(z * 0.083 + 1) * 2 - Math.sin(1) * 2);
  }
  crooked = 0;

  get water(): number {
    const t = this.thaw;
    if (t < 0.14) return mix(-0.06, 0.02, t / 0.14);
    if (t < 0.78) return mix(0.02, 0.8, ((t - 0.14) / 0.64) ** 1.3);
    return mix(0.8, 3.1, clamp((t - 0.78) / 0.16));
  }

  room(id: number): Room {
    const found = this.rooms.get(id);
    if (found) return found;
    const made = this.make(id);
    this.rooms.set(id, made);
    return made;
  }

  private make(id: number): Room {
    const { longing, dread, unrest, stillness, seen } = this.mind;
    const r = Math.random;
    const window = r() < 0.5 ? 1 : -1;
    const opening = id === 0 && this.thaw < 0.2;
    let what = this.choose();
    if (opening && this.first) what = 0;
    if (opening && what === 5) what = 1;
    const wide = opening ? 2.5 : mix(2.05, 3.4, r());
    const room: Room = {
      id,
      // The light falls on the side away from the window.
      what,
      wide,
      high: opening ? 3.3 : mix(2.7, 4.9, r() ** 1.5),
      x: -window * mix(0.95, 1.25, r()) * Math.min(1.15, wide / 2.5),
      z: mix(-1.4, 1.2, r()),
      facing: r() * 6,
      ice: r() < 0.35 ? 0 : clamp(1.05 - this.thaw * 1.25 + r() * 0.1),
      fir: clamp(1 - seen * 0.75 + stillness * 0.3 - r() * 0.25),
      figure: 0,
      branch: 0,
      dice: r(),
      other: 0,
      many: 0,
      lights: clamp(0.35 + stillness * 0.6 + longing * 0.3 - dread * 0.4),
      window: r() < seen * 0.4 ? 0 : window,
      kind: r() < 0.8 ? 1 + Math.floor(r() * 3) : 0,
      where: window * mix(0.2, 0.95, r()),
      bulb: r() < 0.15 + stillness * 0.3 + longing * 0.4 ? 0.8 : 0,
      known: 0,
    };
    if (room.kind > 0 && r() < seen * 0.7 + unrest * 0.2) room.kind += 3;
    Object.assign(room, this.becoming(room));
    if (what === 5) Object.assign(room, { ice: 0, fir: 0, lights: 0 });
    if (what === 0 && !opening && r() < 0.6) Object.assign(room, { many: 2, ice: 0, z: 0 }); // a small wood, indoors
    if (opening) Object.assign(room, { x: -1.0, z: 0.75, ice: 1, fir: what === 4 ? 0 : 1, lights: 0.9, figure: what === 4 ? 0.9 : 0, branch: 0, kind: this.first ? 1 : room.kind, where: 0.88, bulb: 0, window: 1 });
    return room;
  }

  // What a room nobody has looked into holds, for this mind.
  private becoming({ dice, what }: { dice: number; what: number }): { figure: number; branch: number } {
    if (what === 5) return { figure: 0, branch: 0 };
    if (what === 4) return { figure: 0.9, branch: 0 };
    const { longing, dread, unrest, seen } = this.mind;
    return {
      figure: dice < 0.25 + longing + dread * 0.7 ? clamp(longing * 1.1 + dread * 0.6 + seen * 0.3) : 0,
      // Nearly a person, or nearly a tree, and rarely both
      branch: clamp((unrest * 0.95 + seen * 0.3 * dice - 0.08) * (dice < 0.25 + longing + dread * 0.7 ? 0.45 : 1)),
    };
  }

  // Everything that happens to a room in a moment: under the gaze, and out of it.
  live(dt: number, camera: { x: number; z: number }, looked: number | null, inView: (r: Room) => boolean, shut: boolean): void {
    const { longing, dread, unrest, stillness, seen } = this.mind;
    const here = Math.floor(camera.z / L);
    this.crooked += (seen * 0.55 + unrest * 0.25 - this.crooked) * dt * 0.012;
    for (const id of this.rooms.keys()) if (Math.abs(id - here) > 5) this.rooms.delete(id);
    for (let id = here - 3; id <= here + 3; id++) {
      const room = this.room(id);
      const on = looked === id && !shut;
      room.ice = clamp(room.ice - dt * (0.0035 + (on ? 0.022 : 0)) * (this.thaw > 0.03 ? 1 : 0.6));
      if (on) {
        room.known += dt;
        const near = 0.03 * dt;
        // Whatever it is taken for, it becomes, and is less of what it was.
        room.figure = clamp(room.figure + near * (0.75 + longing * 1.6 + dread * 0.4 - unrest * 0.9));
        room.branch = clamp(room.branch + near * (unrest * 1.8 + dread * 0.8 - longing * 0.2));
        room.lights = clamp(room.lights + near * (stillness + longing * 0.6 - dread * 1.5));
        if (room.known < 24) {
          if (room.known > 5) room.fir = clamp(room.fir - near * (0.6 + longing + unrest));
        } else {
          // Looked at for too long, it stops being anyone.
          room.figure = clamp(room.figure - near * 2.6);
          room.branch = clamp(room.branch + near * 0.9, 0, 0.8);
          room.fir = clamp(room.fir + near * 0.9, 0, 0.75);
          if (room.ice < 0.75 - this.thaw) room.ice = clamp(room.ice + dt * 0.045);
        }
      }
      if (!inView(room) || shut || Math.abs(id - here) > 1) {
        const goal = clamp((seen * 1.5 + dread * 0.5 + this.thaw * 0.4 - 0.55) * (0.5 + room.dice));
        room.other += (goal - room.other) * (1 - Math.exp(-dt / 6));
      }
      const drowned = this.water > 1.7;
      if (Math.abs(id - here) > 1 || (id !== here && !inView(room))) {
        // Late, and where nobody was looking, there is more than one.
        const crowd = (this.thaw - 0.45) * 2.2 + seen * 0.5 + dread * 0.5 - room.dice * 0.9;
        if (room.figure > 0.35) room.many = room.ice < 0.3 && crowd > 0.35 ? (crowd > 0.8 ? 2 : 1) : 0;
        if (room.many > 0) room.z = clamp(room.z, -0.5, 0.5);
      }
      if (drowned) {
        room.figure = clamp(room.figure + dt * 0.05);
        room.fir = clamp(room.fir - dt * 0.03);
        room.x -= (room.x - Math.sign(room.x) * 0.8) * (1 - Math.exp(-dt / 9));
      }
      if (room.known === 0 && id !== here) {
        const goal = this.becoming(room);
        room.figure = mix(room.figure, goal.figure, 1 - Math.exp(-dt / 12));
        room.branch = mix(room.branch, goal.branch, 1 - Math.exp(-dt / 12));
      }
      if (room.what !== 5 && (shut || !inView(room))) {
        // Not looked at, it comes a little closer.
        const z = (id + 0.5) * L + room.z;
        const pull = Math.sign(camera.z - z) * dt * dread * (shut ? 0.45 : 0.14);
        if (Math.abs(camera.z - z) > 1.5) room.z = clamp(room.z + pull, -2.3, 2.3);
        room.branch = clamp(room.branch + dt * 0.006 * unrest);
        room.fir = clamp(room.fir + dt * 0.006 * stillness);
        room.figure = clamp(room.figure + dt * 0.012 * dread);
      }
      // It is always seen from the back.
      const away = Math.atan2(room.x + this.bend((id + 0.5) * L) - camera.x, (id + 0.5) * L + room.z - camera.z);
      const turn = Math.atan2(Math.sin(-away - room.facing), Math.cos(-away - room.facing));
      room.facing += turn * (1 - Math.exp(-dt * (inView(room) && !shut ? 0.3 : 4)));
    }
    for (const spot of this.spots) if (spot.w !== 0) spot.w = clamp(spot.w * (1 + dt * 0.012), -1, 1);
  }

  // After the eyes have been closed for an instant, not all of it is where it was.
  slip(id: number): void {
    const room = this.room(id);
    const { longing, dread, unrest } = this.mind;
    room.z = clamp(room.z + (Math.random() - 0.5) * 0.9, -2, 2);
    room.x = Math.sign(room.x) * clamp(Math.abs(room.x) - 0.12 * dread, 0.85, 1.3);
    if (room.what === 5) return;
    room.figure = clamp(room.figure + 0.2 * longing + 0.12 * dread);
    room.branch = clamp(room.branch + 0.2 * unrest);
    room.fir = clamp(room.fir - 0.12);
    if (Math.random() < 0.4) room.where = -room.where;
  }

  // Where one can stand: out of the walls, and out of what is in the room.
  stand(from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number } {
    const id = Math.floor(from.z / L);
    const room = this.room(id);
    const mid = (id + 0.5) * L;
    let x = to.x - this.bend(to.z);
    let z = to.z - mid;
    const out = (cx: number, cz: number, r: number): void => {
      const d = Math.hypot(x - cx, z - cz);
      if (d >= r) return;
      const k = d > 1e-3 ? r / d : 1;
      x = cx + (d > 1e-3 ? (x - cx) * k : -Math.sign(cx) * r);
      z = cz + (z - cz) * k;
    };
    if (this.water < 1.5) {
      if (room.ice > 0.04 || room.fir + room.figure + room.branch > 0.1)
        for (let k = -room.many; k <= room.many; k++) out(room.x, room.z + k * 0.95, room.ice > 0.04 ? 0.75 + 0.3 * room.ice : 0.55);
      const [fx, fz] = [Math.sign(room.where) * 1.35, (Math.abs(room.where) - 0.5) * 4];
      if (room.kind === 1) out(fx, fz, 0.5);
      if (room.kind === 2) for (const k of [-0.7, 0, 0.7]) out(fx, fz + k, 0.72);
      if (room.kind === 3) out(fx, fz, 0.8);
    }
    const side = room.wide - 0.32;
    x = clamp(x, -side, side);
    const wall = L / 2 - 0.45;
    if (Math.abs(z) > wall) {
      const fromX = from.x - this.bend(from.z);
      const inDoor = Math.abs(from.z - mid) >= wall - 1e-3 && Math.abs(fromX) <= 0.47;
      if (inDoor || Math.abs(x) < 0.62) x = clamp(x, -0.46, 0.46);
      else z = Math.sign(z) * wall;
    }
    return { x: x + this.bend(z + mid), z: z + mid };
  }

  touch(at: { x: number; y: number; z: number }, dt: number): void {
    const { longing, stillness, dread, unrest } = this.mind;
    const near = this.spots.find((s) => s.w !== 0 && Math.hypot(s.x - at.x, s.y - at.y, s.z - at.z) < 0.9);
    if (near) {
      near.w = clamp(near.w + Math.sign(near.w) * dt * 0.09, -1, 1);
      return;
    }
    const weakest = this.spots.reduce((a, b) => (Math.abs(b.w) < Math.abs(a.w) ? b : a));
    Object.assign(weakest, at, { w: longing + stillness >= dread + unrest ? 0.06 : -0.06 });
  }

  freeze(): void {
    this.thaw = 0;
    for (const room of this.rooms.values()) Object.assign(room, { ice: room.what === 5 ? 0 : 1, known: 0 });
  }

  pack(base: number): { a: Float32Array; b: Float32Array; c: Float32Array; spots: Float32Array; other: Float32Array; many: Float32Array; size: Float32Array; what: Float32Array } {
    const a = new Float32Array(CELLS * 4);
    const b = new Float32Array(CELLS * 4);
    const c = new Float32Array(CELLS * 4);
    for (let i = 0; i < CELLS; i++) {
      const r = this.room(base + i);
      a.set([r.x, r.z, r.facing, r.ice], i * 4);
      b.set([r.fir, r.figure, r.branch, r.lights], i * 4);
      c.set([r.window, r.kind, r.where, r.bulb * (1 - 0.9 * clamp((this.water - 1.4) / 0.9))], i * 4);
    }
    const other = Float32Array.from({ length: CELLS }, (_, i) => this.room(base + i).other);
    const many = Float32Array.from({ length: CELLS }, (_, i) => this.room(base + i).many);
    const size = new Float32Array(CELLS * 2);
    const what = new Float32Array(CELLS);
    for (let i = 0; i < CELLS; i++) {
      const r = this.room(base + i);
      size.set([r.wide, r.high], i * 2);
      what[i] = r.what;
    }
    return { a, b, c, other, many, size, what, spots: Float32Array.from(this.spots.flatMap((s) => [s.x, s.y, s.z, s.w])) };
  }
}
