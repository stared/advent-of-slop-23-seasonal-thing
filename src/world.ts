// The rooms together: what is behind which door, what becomes of it, and what of it can be seen.
import { Snow } from './snow';
import { type Fall, type Heat } from './ice';
import { clamp, seated, type Mind } from './mind';
import { beam, type Door, draft, hang, floorAt, home, inFurniture, kinds, type Kind, opening, pick, placeOf, type Room, sillOf, THICK, topOf, toSun } from './room';
import { COLUMNS, SLOTS, SPOTS } from './scene';

export type { Room } from './room';
export type Spot = { room: Room | null; x: number; y: number; z: number; w: number };
export type Point = { x: number; y: number; z: number };
// From the room one is in to another: quarters turned, and then moved
export type Way = { turn: number; x: number; z: number };
export type Sight = { room: Room; way: Way; depth: number; left: [number, number] | null; right: [number, number] | null };
export type Hit = { room: Room; x: number; y: number; z: number; what: 'ice' | 'wall' | 'none'; far: number };

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const quarter = (x: number, z: number, r: number): [number, number] => {
  const q = r & 3;
  return q === 0 ? [x, z] : q === 1 ? [-z, x] : q === 2 ? [-x, -z] : [z, -x];
};
export const go = (way: Way, x: number, z: number): [number, number] => {
  const [a, b] = quarter(x, z, way.turn);
  return [a + way.x, b + way.z];
};
export const back = (way: Way, x: number, z: number): [number, number] => quarter(x - way.x, z - way.z, -way.turn);

// Through a door: the space on the other side
export const through = (from: Room, d: Door): Way => {
  const other = d.to?.doors[d.back];
  if (!d.to || !other) return { turn: 0, x: 0, z: 0 };
  const a = placeOf(from, d);
  const b = placeOf(d.to, other);
  let turn = 0;
  for (; turn < 4; turn++) {
    const [x, z] = quarter(a.nx, a.nz, turn);
    if (Math.abs(x + b.nx) + Math.abs(z + b.nz) < 0.01) break;
  }
  const [x, z] = quarter(a.x, a.z, turn);
  return { turn, x: b.x - x, z: b.z - z };
};
const cross2 = (a: [number, number], b: [number, number]): number => a[0] * b[1] - a[1] * b[0];

const MARGIN = 0.46; // no nearer to a wall than this, but for a door
// A bed keeps the shape of whoever lay in it, a table those who have left it
const LATE = 0.92; // in the year
const remembers = (room: Room): boolean => room.furn.kind === 2 || room.furn.kind === 7;

export class World {
  private clock = 0;
  since = 0; // seconds in this room
  thaw = 0;
  here: Room;
  sights: Sight[] = [];
  spots: Spot[] = Array.from({ length: SPOTS }, () => ({ room: null, x: 0, y: -99, z: 0, w: 0 }));
  falls: (Fall & { room: Room })[] = [];
  crossed = 0; // doors gone through
  power = 1; // of the electric light. Once a year it fails for a while, and what has a light of its own keeps it
  private failing = -1; // seconds since it did, below zero if not yet
  private turns: [number, number][] = []; // where one looked, and when
  private looks = [0, 0, 0, 0, 0]; // seconds each kind of thing was looked at this year, and each piece of furniture stayed by
  private stays = [0, 0, 0, 0];
  private past: Room[] = [];
  private kindsLately: Kind[] = ['plain'];
  private whatsLately: number[] = [];
  private sat = 0; // when one was last at the table, in doors
  private tide = 0; // the height the water is reckoned from

  constructor(private mind: Mind, first: boolean) {
    this.here = opening(first, mind);
    this.whatsLately = [this.here.what];
    this.grow(9);
    this.look({ x: 0, y: 1.6, z: -2.4 }, [0, 0, 1], 1);
  }

  get water(): number {
    const t = this.thaw;
    const rise = t < 0.2 ? mix(-2.3, 0.02, (t / 0.2) ** 0.8) : t < 0.8 ? mix(0.02, 0.8, ((t - 0.2) / 0.6) ** 1.3) : mix(0.8, 3.3, clamp((t - 0.8) / 0.15));
    return this.tide + rise;
  }
  levelIn(room: Room): number {
    return Math.max(this.water, room.base + room.level);
  }

  // ---- What is behind a door
  private kindFor(from: Room): Kind {
    const { seen } = this.mind;
    const t = this.thaw;
    // It is what one is more than anything else that leads somewhere
    const traits = [this.mind.longing, this.mind.dread, this.mind.unrest, this.mind.stillness].map((x) => x * x);
    const all = Math.max(0.12, traits.reduce((a, b) => a + b));
    const [longing = 0, dread = 0, unrest = 0, stillness = 0] = traits.map((x) => (2 * x) / all);
    const deep = from.base < this.tide - 2.5;
    const want: Record<Kind, number> = {
      plain: 1.3,
      corridor: from.kind === 'corridor' ? 0.8 * unrest : 0.5 + 3 * unrest,
      hall: 0.5 + unrest * 0.8 + seen * 0.4,
      ice: t < 0.55 ? 1 + 0.6 * dread : 0,
      snow: 0.6 + 2.2 * stillness,
      attic: 0.35 + 2.8 * longing,
      dark: 0.3 + 2.2 * dread,
      stairs: deep || from.kind === 'stairs' ? 0 : 0.4 + 1.2 * t,
      dacha: 0.3 + 0.8 * stillness + 0.8 * longing,
      chairs: 0.4 + 0.8 * dread + 0.4 * unrest,
      pool: 0.45 + 0.8 * t + 0.6 * stillness,
      table: 0.3 + 1.8 * longing + clamp((this.crossed - this.sat - 4) / 3, 0, 4), // one always comes back to the table
      rain: 0.3 + 1.2 * longing + 0.8 * t,
      cell: 0.2 + 1.2 * dread + 0.8 * unrest,
    };
    // Out of the dark one sees where there is light
    if (from.kind === 'dark') for (const k of ['plain', 'hall', 'stairs', 'ice', 'chairs', 'pool', 'corridor'] as const) want[k] *= 0.15;
    let total = 0;
    const scale = kinds.map((k) => {
      const ago = this.kindsLately.indexOf(k);
      return (total += want[k] * (ago < 0 ? 1 : ago < 2 ? 0 : ago < 5 ? 0.3 : 0.8));
    });
    const at = Math.random() * total;
    return kinds[scale.findIndex((s) => s > at)] ?? 'plain';
  }

  private link(from: Room, i: number, to: Room, j: number): void {
    const [d, e] = [from.doors[i], to.doors[j]];
    if (!d || !e) return;
    to.base = from.base + sillOf(d) - sillOf(e);
    Object.assign(d, { to, back: j });
    Object.assign(e, { to: from, back: i, half: d.half });
    // Whichever is narrower
    if (e.side === 4 || d.side === 4) d.half = e.half = 0.4;
  }

  // A room one has been in, as it is remembered
  private again(room: Room): Room {
    const { dread, unrest } = this.mind;
    const copy: Room = { ...room, doors: room.doors.map((d) => ({ ...d, to: null, unseen: 0 })), window: { ...room.window }, furn: { ...room.furn }, lamp: { ...room.lamp }, trail: null, snow: null, ghost: null, echo: false, visited: false, known: 0, gone: 0 };
    const r = Math.random;
    if (r() < 0.5) {
      // The other way round
      copy.window.side *= -1;
      copy.window.z *= 1;
      copy.x *= -1;
      copy.furn.x *= -1;
      copy.lamp.x *= -1;
      for (const d of copy.doors) if (d.side < 2) d.side = 1 - d.side; else d.off *= -1;
      if (copy.ice) copy.ice = null;
      copy.furn.turn *= -1;
      if (copy.lamp.tv) copy.lamp.x = copy.furn.x + Math.sin(copy.furn.turn) * 0.26;
    }
    if (copy.furn.kind > 0 && copy.furn.kind < 4 && copy.shape === 0 && r() < 0.6) copy.furn.kind += 3;
    if (r() < 0.4) copy.window.side = 0;
    if (copy.kind === 'dacha') return copy;
    if (r() < 0.3 + dread * 0.4 && copy.what < 5) Object.assign(copy, { figure: clamp(copy.figure + 0.7), form: copy.form * 0.3 });
    else if (r() < 0.5) Object.assign(copy, { what: 5, figure: 0, form: 0, branch: 0, puddle: 0.9 });
    copy.grown = clamp(copy.grown + unrest * 0.5 + 0.15);
    return copy;
  }

  // What a picture is of: a room that is somewhere, and from which one is seen
  private paint(from: Room, i: number): void {
    for (let n = 0; n < 4; n++) {
      const of = draft(pick(['plain', 'table', 'chairs', 'dark', 'attic', 'hall'] as const), this.mind, this.thaw, []);
      of.doors = of.doors.filter((d) => !d.flat);
      const j = hang(of);
      if (j < 0) continue;
      this.link(from, i, of, j);
      this.past.push(of);
      return;
    }
    const d = from.doors[i];
    if (d) d.shut = true;
  }

  // The very room, if it can be had
  private same(room: Room): Room {
    if (!room.away) Object.assign(room, { away: true, times: room.times + 1 });
    this.past = this.past.filter((p) => p !== room);
    for (const e of room.doors) {
      // Neither leads to the other any more
      const other = e.to?.doors[e.back];
      if (other?.to === room) other.to = null;
      e.to = null;
    }
    return room;
  }

  private make(from: Room, i: number): void {
    const { dread, seen, unrest } = this.mind;
    const d = from.doors[i];
    if (!d || d.to || d.shut) return;
    if (d.flat) return this.paint(from, i);
    const open = from.doors.filter((e) => !e.shut && !e.flat).length;
    const old = this.past.filter((room) => (open > 2 || room.doors.filter((e) => !e.shut && !e.flat).length > 1) && room !== from && !room.home && !this.sights.some((s) => s.room === room) && room.doors.every((e) => e.to !== from));
    let next: Room;
    if (this.thaw > LATE && !from.home && from.kind !== 'dacha') {
      next = home();
      return this.link(from, i, next, pick([0, 1]));
    }
    // What remembers has to be met again
    const dear = old.filter((room) => room.visited && remembers(room));
    if (this.crossed > 3 && dear.length > 0 && from.kind !== 'dacha' && Math.random() < 0.22) next = this.same(pick(dear));
    else if (this.crossed > 2 && old.length > 0 && Math.random() < 0.08 + 0.25 * dread + 0.12 * seen) {
      const room = pick(old);
      if (Math.random() < 0.45) {
        next = this.same(room);
      } else next = this.again(room);
    } else {
      // The first time, what is seen through the first door is a bed in the snow
      const first = this.mind.visits === 0 && this.crossed === 0 && from === this.here && !this.shown && i === 0;
      const kind = first ? 'snow' : this.kindFor(from);
      this.kindsLately = [kind, ...this.kindsLately].slice(0, 8);
      next = draft(kind, this.mind, this.thaw, this.whatsLately);
      // A dead end only where there was another way to go
      const ways = (room: Room): number => room.doors.filter((e) => !e.shut && !e.flat).length;
      for (let n = 0; n < 12 && ways(next) < 2 && ways(from) < 3; n++) next = draft(n < 6 ? kind : 'corridor', this.mind, this.thaw, this.whatsLately);
      if (first) {
        this.shown = true;
        next.weather = 1;
        const way = next.doors.find((e) => e.side < 4 && !e.flat);
        if (way) {
          const p = placeOf(next, way);
          Object.assign(next, { what: 5, form: 0, figure: 0 });
          next.furn = { kind: 2, x: p.x - p.nx * 2.6 - p.nz * 0.5, z: p.z - p.nz * 2.6 + p.nx * 0.5, turn: Math.atan2(p.nx, p.nz) + 0.6 };
          next.doors = [way, ...next.doors.filter((e) => e !== way)];
        }
      }
      if (next.what < 5) this.whatsLately = [next.what, ...this.whatsLately].slice(0, 2);
      if (next.shape === 0 || next.shape === 6) next.grown = clamp((seen * 1.5 + unrest * 0.4 + this.thaw * 0.4 - 0.6) * (0.4 + next.dice));
    }
    const ways = next.doors.map((e, j) => ({ e, j })).filter(({ e }) => !e.shut && !e.flat && e.side !== 4 && !e.to);
    const way = next.kind === 'snow' && this.shown && this.crossed === 0 && ways[0]?.j === 0 && next.furn.kind === 2 ? ways[0] : next.kind === 'stairs' ? (from.base > this.tide - 1.2 || Math.random() < 0.6 ? ways[0] : ways[1]) : pick(ways);
    if (way) this.link(from, i, next, way.j);
  }

  // All that is needed two doors away
  private grow(most = 1): void {
    let made = 0;
    let edge = [this.here];
    const done = new Set<Room>(edge);
    for (let depth = 0; depth < 3; depth++) {
      const out: Room[] = [];
      for (const room of edge)
        room.doors.forEach((d, i) => {
          if (d.shut) return;
          if (!d.to && depth < 2 && (depth === 0 || made < most)) {
            this.make(room, i);
            made++;
          }
          if (d.to && !done.has(d.to)) {
            done.add(d.to);
            out.push(d.to);
          }
        });
      edge = out;
    }
  }

  // ---- Sight
  look(eye: Point, gaze: [number, number, number], wide: number): void {
    const found: Sight[] = [];
    const seen = new Set<Room>();
    const f = Math.hypot(gaze[0], gaze[2]) || 1;
    const half = Math.min(1.35, wide);
    const turned = (a: number): [number, number] => [(gaze[0] * Math.cos(a) - gaze[2] * Math.sin(a)) / f, (gaze[2] * Math.cos(a) + gaze[0] * Math.sin(a)) / f];
    const [l0, r0] = [turned(-half), turned(half)];
    const steep = Math.abs(gaze[1]) > 0.75;
    let edge: Sight[] = [{ room: this.here, way: { turn: 0, x: 0, z: 0 }, depth: 0, left: steep ? null : l0, right: steep ? null : r0 }];
    const later: Sight[] = [];
    for (const s of [this.here]) for (const d of s.doors) d.unseen += 0;
    while (edge.length > 0) {
      const next: Sight[] = [];
      for (const s of edge) {
        if (seen.has(s.room)) continue;
        seen.add(s.room);
        found.push(s);
        for (const d of s.room.doors) {
          if (d.shut || !d.to) continue;
          const on = through(s.room, d);
          const p = placeOf(s.room, d);
          const [cx, cz] = go(on, s.way.x, s.way.z);
          const way: Way = { turn: (s.way.turn + on.turn) & 3, x: cx, z: cz };
          const jamb = (k: number): [number, number] => {
            const [x, z] = back(s.way, p.x - p.nz * k * d.half, p.z + p.nx * k * d.half);
            return [x - eye.x, z - eye.z];
          };
          let [a, b] = [jamb(-1), jamb(1)];
          if (cross2(a, b) < 0) [a, b] = [b, a];
          const [mx, mz] = back(s.way, p.x, p.z);
          const close = Math.hypot(mx - eye.x, mz - eye.z) < 0.75;
          let [left, right] = [s.left, s.right];
          let open = true;
          if (!close) {
            left = left && cross2(a, left) > 0 && cross2(a, left) < 1e9 && cross2(left, b) > 0 ? left : a;
            right = right && cross2(a, right) > 0 && cross2(right, b) > 0 ? right : b;
            open = cross2(left, right) > 0;
            if (s.left && s.right) {
              // Wholly to one side of what is in view
              const out = (v: [number, number]): number => (cross2(s.left as [number, number], v) < 0 ? -1 : cross2(v, s.right as [number, number]) < 0 ? 1 : 0);
              const [u, v] = [out(a), out(b)];
              if (u !== 0 && u === v) open = false;
              const mid: [number, number] = [gaze[0], gaze[2]];
              if (a[0] * mid[0] + a[1] * mid[1] < 0 && b[0] * mid[0] + b[1] * mid[1] < 0) open = false;
            }
          }
          const to: Sight = { room: d.to, way, depth: s.depth + 1, left, right };
          if (open) {
            d.unseen = 0;
            if (s.depth < 5) next.push(to);
          } else if (s.depth < 2) later.push({ ...to, depth: 9 });
        }
      }
      edge = next;
    }
    // What cannot be seen still gives light
    for (const s of later) if (!seen.has(s.room) && found.length < SLOTS) {
      seen.add(s.room);
      found.push(s);
    }
    this.sights = found.slice(0, SLOTS);
  }

  // Which way its thing is, for whoever stands at eye, in the space of the room one is in
  toThing(s: Sight, eye: Point, gaze: [number, number, number]): { angle: number; far: number; open: boolean } {
    const [x, z] = back(s.way, s.room.x, s.room.z);
    const v = [x - eye.x, s.room.base + s.room.lift + 1.05 - eye.y, z - eye.z] as const;
    const far = Math.hypot(...v) || 1;
    const angle = Math.acos(clamp((v[0] * gaze[0] + v[1] * gaze[1] * 0.4 + v[2] * gaze[2]) / far, -1, 1));
    const flat: [number, number] = [v[0], v[2]];
    const pad = 0.5;
    const open = s.depth < 9 && (s.depth === 0 || ((!s.left || cross2(s.left, flat) > -pad * Math.hypot(...s.left)) && (!s.right || cross2(flat, s.right) > -pad * Math.hypot(...s.right))));
    return { angle, far, open };
  }

  // Where the gaze ends
  cast(eye: Point, gaze: [number, number, number]): Hit {
    let room = this.here;
    let [x, z] = [eye.x, eye.z];
    let [dx, dz] = [gaze[0], gaze[2]];
    let y = eye.y;
    for (let far = 0; far < 14; far += 0.07) {
      const h = y - room.base;
      if (room.ice && room.ice.left > 0 && room.ice.distance(x, h, z) < 0.02) return { room, x, y: h, z, what: 'ice', far };
      const inDoor = room.doors.find((d) => {
        if (d.shut || !d.to) return false;
        const p = placeOf(room, d);
        const along = Math.abs((x - p.x) * p.nz - (z - p.z) * p.nx);
        return along < d.half && h - sillOf(d) < topOf(d.half) && Math.abs((x - p.x) * p.nx + (z - p.z) * p.nz) < (d.side === 4 ? 0.05 : 0.3);
      });
      if (inDoor?.to) {
        const p = placeOf(room, inDoor);
        const u = (x - p.x) * p.nx + (z - p.z) * p.nz;
        if (u >= 0 && dx * p.nx + dz * p.nz > 0) {
          const way = through(room, inDoor);
          [x, z] = go(way, x, z);
          [dx, dz] = quarter(dx, dz, way.turn);
          room = inDoor.to;
        }
      } else if (Math.abs(x) > room.w || Math.abs(z) > room.d || h < floorAt(room, x, z) || (h > room.h && room.shape !== 5)) return { room, x, y: h, z, what: 'wall', far };
      x += dx * 0.07;
      y += gaze[1] * 0.07;
      z += dz * 0.07;
    }
    return { room, x, y: 0, z, what: 'none', far: 14 };
  }

  // ---- Walking. Returns the way gone through, if it was through a door.
  move(eye: Point & { vx: number; vz: number }, dx: number, dz: number): Way | null {
    const room = this.here;
    let [x, z] = [eye.x + dx, eye.z + dz];
    const out = (cx: number, cz: number, r: number): void => {
      const d = Math.hypot(x - cx, z - cz);
      if (d >= r || d < 1e-4) return;
      x = cx + ((x - cx) * r) / d;
      z = cz + ((z - cz) * r) / d;
    };
    const wet = this.water - room.base;
    if (wet < 1.5) {
      if (room.what < 5 && room.kind !== 'dacha' && (room.lift > -0.3 || room.shape === 4) && room.form + room.figure + room.branch > 0.15)
        for (let k = -room.many; k <= room.many; k++) out(room.x, room.z + k * 0.95, room.furn.kind === 7 ? 0.34 : 0.52); // one has to get past, round the table
      const { kind, x: fx, z: fz, turn } = room.furn;
      if (kind === 1) out(fx, fz, 0.5);
      if (kind === 2) for (const k of [-0.7, 0, 0.7]) out(fx + Math.sin(turn) * k, fz + Math.cos(turn) * k, 0.68);
      if (kind === 3) out(fx, fz, 0.78);
      if (kind === 7) out(fx, clamp(z, fz - 1.4, fz + 1.4), 1.12);
      if (kind === 8) for (const k of [-0.3, 0.3]) out(fx + Math.cos(turn) * k, fz - Math.sin(turn) * k, 0.62);
      if (kind === 9) out(fx, fz, 0.6);
      if (kind === 10) {
        const side = Math.abs(Math.sin(turn)) > 0.5;
        const [ex, ez] = [(side ? 1.45 : 1.3) - Math.abs(x), (side ? 1.3 : 1.45) - Math.abs(z)];
        if (ex > 0 && ez > 0) {
          if (ex < ez) x += (Math.sign(x) || 1) * ex;
          else z += (Math.sign(z) || 1) * ez;
        }
      }
      if (room.kind === 'dacha') {
        const [ex, ez] = [2.15 - Math.abs(x - room.x), 1.68 - Math.abs(z - room.z)];
        const porch = Math.abs(x - room.x) < 0.3 && z < room.z;
        if (ex > 0 && ez > 0 && !porch) {
          if (ex < ez) x += (Math.sign(x - room.x) || 1) * ex;
          else z += (Math.sign(z - room.z) || 1) * ez;
        }
      }
      if (room.shape === 1) for (const s of [-1, 1]) for (let k = -room.param; k <= room.param; k++) out(s * room.w * 0.45, k * 2.4, 0.5);
    }
    for (const d of room.doors) if (d.side === 4) for (const s of [-1, 1]) out(d.off + s * 0.5, d.sill, 0.2);
    if (room.ice && room.ice.left > 0)
      for (let i = 0; i < 4; i++) {
        const f = (a: number, b: number): number => Math.min(...[0.4, 0.9, 1.4].map((y) => room.ice?.distance(a, y, b) ?? 9));
        const d = f(x, z);
        if (d > 0.27) break;
        const [gx, gz] = [f(x + 0.06, z) - f(x - 0.06, z), f(x, z + 0.06) - f(x, z - 0.06)];
        const g = Math.hypot(gx, gz);
        if (g < 1e-4) {
          [x, z] = [eye.x, eye.z];
          break;
        }
        x += (gx / g) * (0.275 - d);
        z += (gz / g) * (0.275 - d);
      }
    // Walls, and the ways through them
    const [sx, sz] = [room.w - MARGIN, room.d - MARGIN];
    const inWay = room.doors.find((d) => {
      if (d.side === 4 || d.shut || d.flat || !d.to) return false;
      const p = placeOf(room, d);
      const along = d.side < 2 ? z - d.off : x - d.off;
      const u = (x - p.x) * p.nx + (z - p.z) * p.nz;
      return u > -THICK - MARGIN - 0.02 && Math.abs(along) < d.half - 0.05;
    });
    if (inWay) {
      const a = inWay.half - 0.24;
      if (inWay.side < 2) z = clamp(z, inWay.off - a, inWay.off + a);
      else x = clamp(x, inWay.off - a, inWay.off + a);
    } else {
      // Pushing at the wall next to a door, one finds the door
      const [px, pz] = [x, z];
      x = clamp(x, -sx, sx);
      z = clamp(z, -sz, sz);
      for (const d of room.doors) {
        if (d.side === 4 || d.shut || d.flat || !d.to) continue;
        const g = d.side % 2 === 0 ? 1 : -1;
        const pushed = d.side < 2 ? (px - x) * g : (pz - z) * g;
        const off = d.off - (d.side < 2 ? z : x);
        if (pushed <= 1e-5 || Math.abs(off) > d.half + 0.75) continue;
        const slide = Math.sign(off) * Math.min(Math.abs(off), pushed * 0.7);
        if (d.side < 2) z = clamp(z + slide, -sz, sz);
        else x = clamp(x + slide, -sx, sx);
      }
    }
    for (const d of room.doors) {
      if (d.shut || d.flat || !d.to) continue;
      const p = placeOf(room, d);
      const u0 = (eye.x - p.x) * p.nx + (eye.z - p.z) * p.nz;
      const u1 = (x - p.x) * p.nx + (z - p.z) * p.nz;
      const along = Math.abs((x - p.x) * p.nz - (z - p.z) * p.nx);
      if (!(u0 < 0 && u1 >= 0 && along < d.half)) continue;
      const way = through(room, d);
      [eye.x, eye.z] = go(way, x, z);
      this.enter(d.to);
      return way;
    }
    eye.x = x;
    eye.z = z;
    return null;
  }

  private shown = false;
  private preceded = false; // once
  private enter(room: Room): void {
    const old = this.here;
    if (old.furn.kind === 7 && this.since > 2) this.mind.places = Math.min(9, this.mind.places + (this.mind.places < 4 ? 2 : 3)); // in Poland one lays a place for whoever may come
    this.past = [old, ...this.past.filter((p) => p !== old && p !== room)].filter((p, n) => n < 9 || (n < 24 && p.visited && remembers(p)));
    this.here = room;
    if (room.kind === 'snow' && !room.visited && !room.snow && !this.preceded && this.thaw > 0.12 && this.crossed > 3 && this.levelIn(room) < room.base) {
      const from = room.doors.find((d) => d.to && d.to !== old && !d.flat && d.side < 4) ?? room.doors.find((d) => d.to === old);
      if (from) {
        const p = placeOf(room, from);
        room.snow = new Snow(room.w, room.d);
        room.snow.before([p.x - p.nx * 0.5, p.z - p.nz * 0.5], [-room.x * 0.25, -room.z * 0.25]);
        this.preceded = true;
      }
    }
    room.visited = true;
    if (room.furn.kind === 7) this.sat = this.crossed;
    this.crossed++;
    this.since = 0;
    this.grow();
  }

  // A foot comes down
  tread(eye: Point, way: number, foot: number): void {
    const { here } = this;
    if (here.shape !== 5 || this.levelIn(here) > here.base + 0.1) return;
    here.snow ??= new Snow(here.w, here.d);
    here.snow.walk(eye.x, eye.z, way, foot, this.clock);
  }

  // Someone whom only the water shows
  private haunt(eye: Point, gaze: [number, number, number], wet: number): void {
    const { here } = this;
    if (here.ghost) {
      const [x, z] = here.ghost;
      if (Math.hypot(x - eye.x, z - eye.z) < 1.3) here.ghost = null;
      return;
    }
    if (this.since < 5 || wet < -0.2 || wet > 1 || here.shape === 3 || here.shape === 6 || here.dice > 0.35 + 0.4 * this.mind.seen + 0.3 * this.mind.dread) return;
    // Across the water, where one is not looking yet
    for (let i = 0; i < 6; i++) {
      const [x, z] = [(Math.random() * 2 - 1) * (here.w - 0.6), (Math.random() * 2 - 1) * (here.d - 0.6)];
      const [ex, ez] = [x - eye.x, z - eye.z];
      const far = Math.hypot(ex, ez);
      if (far < 2.4 || (ex * gaze[0] + ez * gaze[2]) / far > 0.4) continue;
      if (here.what < 5 && Math.hypot(x - here.x, z - here.z) < 1) continue;
      here.ghost = [x, z, Math.atan2(-ex, ez)];
      return;
    }
  }

  ground(eye: Point): number {
    const { here } = this;
    if (here.shape !== 4) return here.base + floorAt(here, eye.x, eye.z);
    // Into the basin one goes up to the neck, and no deeper than the water carries
    const t = clamp((Math.min(here.w - Math.abs(eye.x), here.d - Math.abs(eye.z)) - 0.75) / 0.6);
    return here.base + Math.min(0, Math.max(-here.param, this.levelIn(here) - here.base - 1.32)) * t * t * (3 - 2 * t);
  }

  // ---- What happens in a moment, under the gaze and out of it
  live(dt: number, eye: Point, gaze: [number, number, number], looked: Room | null, hit: Hit, shut: boolean): void {
    const { longing, dread, unrest, stillness, seen } = this.mind;
    this.clock += dt;
    this.since += dt;
    this.here.snow?.stood(eye.x, eye.z, this.clock);
    this.fail(dt);
    this.haunt(eye, gaze, this.levelIn(this.here) - this.here.base);
    if (this.here.snow && this.here.dice < 0.45 + dread * 0.4 + seen * 0.4)
      this.here.snow.answer(this.clock, (x, z) => shut || ((x - eye.x) * gaze[0] + (z - eye.z) * gaze[2]) / Math.max(0.1, Math.hypot(x - eye.x, z - eye.z)) < 0.2);
    this.tide += (this.here.base - this.tide) * (1 - Math.exp(-dt / 35)) * (this.thaw < 0.8 ? 1 : 3);
    for (const s of this.sights) {
      const { room } = s;
      const to = this.toThing(s, eye, gaze);
      const inView = !shut && to.open && to.angle < 0.95;
      const on = looked === room && !shut;
      if (on && room.what < 5 && this.crossed > 0) {
        const i = room.figure > 0.6 && room.form < 0.4 ? 4 : room.what;
        this.looks[i] = (this.looks[i] ?? 0) + (i === 4 ? 0.4 : 1) * dt; // everything looked at ends as somebody
      }
      if (s.depth === 0 && this.crossed > 0) {
        const { kind } = room.furn;
        const i = kind === 10 ? 1 : kind === 7 ? 3 : kind > 3 && kind < 7 ? kind - 3 : kind;
        if (i > 0 && i < 4 && Math.hypot(eye.x - room.furn.x, eye.z - room.furn.z) < (kind === 7 || kind === 10 ? 3 : 1.9)) this.stays[i] = (this.stays[i] ?? 0) + dt;
      }
      room.gone = s.depth === 9 || shut ? room.gone + dt : 0;
      if (room.gone === 0) room.away = false;
      else if (room.gone > 5 && room.visited && !room.away) Object.assign(room, { away: true, times: room.times + 1 });
      if (room.furn.kind === 7) {
        if (room.gone > 1) room.taken = seated(this.mind, this.thaw);
        // The one chair that is left looks to where one was when one last looked away
        const [ax, az] = [eye.x - 1.08, eye.z - 0.72];
        const ahead = -(ax * gaze[0] + az * gaze[2]) / Math.max(0.1, Math.hypot(ax, az));
        if (room.taken < 9) room.turned = 0.7;
        else if (s.depth === 0 && (shut || ahead < 0.2)) room.turned = (3 * Math.PI - Math.atan2(az, ax)) % (2 * Math.PI);
      }
      const wet = this.levelIn(room) - room.base;
      if (room.ice) this.melt(room, dt, hit, wet, shut, s.depth > 1 ? 0.9 : 0.25);
      if (room.what < 5 && room.kind !== 'dacha' && !room.home) {
        if (on) this.regard(room, dt);
        if (room.what === 1 && wet > 1.2) {
          // The one thing that stays as it was
          room.form = Math.max(room.form, clamp(room.form + dt * 0.1, 0, 0.95));
          room.figure = clamp(room.figure - dt * 0.1);
          room.branch = clamp(room.branch - dt * 0.1);
          room.lights = clamp(room.lights + dt * 0.1);
        } else if (wet > 1.7 && room.kind !== 'pool') {
          room.figure = clamp(room.figure + dt * 0.05);
          room.form = clamp(room.form - dt * 0.03);
        }
        if (!inView) {
          // Not looked at, it comes a little closer.
          if (s.depth === 0 && room.furn.kind !== 7 && room.lift > -0.3 && !(room.ice && room.ice.left > 0)) {
            const [ax, az] = [eye.x - room.x, eye.z - room.z];
            const far = Math.hypot(ax, az);
            const pace = dt * (dread * (shut ? 0.45 : 0.14) + 0.16 * (1 - this.power));
            if (far > 1.5) {
              const [x, z] = [clamp(room.x + (ax / far) * pace, -room.w + 0.6, room.w - 0.6), clamp(room.z + (az / far) * pace, -room.d + 0.8, room.d - 0.8)];
              if (!inFurniture(room, x, z)) [room.x, room.z] = [x, z];
            }
          }
          room.branch = clamp(room.branch + dt * 0.006 * unrest * (room.what === 4 ? 0.4 : 1));
          if (room.what === 0 && room.figure > 0.65 && room.form > 0.03 && room.form < 0.8 && !room.echo) room.form = Math.max(0.03, room.form - dt * 0.05);
          else if (room.what !== 0 || room.form > 0.03 || room.figure < 0.6) room.form = room.what === 4 ? 0 : clamp(room.form + dt * 0.004 * stillness);
          room.figure = clamp(room.figure + dt * 0.012 * dread);
          this.leave(room, s, dt);
        }
        // Nor does it stand in a doorway: it makes way while one looks elsewhere
        if (!inView && !(room.ice && room.ice.left > 0) && room.lift > -0.3 && room.shape !== 3 && this.bars(room)) {
          const far = Math.hypot(room.x, room.z) || 1;
          room.x -= (room.x / far) * dt * 1.5;
          room.z -= (room.z / far) * dt * 1.5;
        }
        // Late, and where nobody was looking, there is more than one.
        if (s.depth > 1 && room.shape !== 5 && room.kind !== 'ice' && room.d > 2.4) {
          const crowd = (this.thaw - 0.45) * 2.2 + seen * 0.5 + dread * 0.5 - room.dice * 0.9;
          if (room.figure > 0.35) room.many = !room.ice && room.furn.kind !== 7 && room.furn.kind !== 10 && crowd > 0.35 ? (crowd > 0.8 ? 2 : 1) : 0;
          if (room.many > 0) room.z = clamp(room.z, -room.d + 2.4, room.d - 2.4);
          const free = [1, 2].findIndex((k) => this.bars(room, k) || this.bars(room, -k) || inFurniture(room, room.x, room.z + k * 0.95) || inFurniture(room, room.x, room.z - k * 0.95)); // how many to each side, before one is in a doorway or in a bed
          if (free >= 0) room.many = Math.min(room.many, free);
        }
        // It is always seen from the back.
        // Except the one in the ice after a winter: that one turns as one did oneself, a while ago
        if (room.echo && s.depth === 0 && room.figure > 0.5) {
          this.turns.push([this.clock, Math.atan2(-gaze[0], gaze[2])]);
          while (this.turns.length > 1 && (this.turns[1]?.[0] ?? 0) < this.clock - 2.6) this.turns.shift();
          const then = this.turns[0]?.[1] ?? room.facing;
          room.facing += Math.atan2(Math.sin(then - room.facing), Math.cos(then - room.facing)) * (1 - Math.exp(-dt * 5));
        } else {
          const [bx, bz] = go(s.way, eye.x, eye.z);
          const away = Math.atan2(room.x - bx, room.z - bz);
          const turn = Math.atan2(Math.sin(-away - room.facing), Math.cos(-away - room.facing));
          room.facing += turn * (1 - Math.exp(-dt * (inView ? 0.3 : 4)));
        }
      }
      if (room.kind === 'plain' || room.kind === 'corridor' || room.kind === 'cell')
        if (s.depth === 9 || shut) {
          const goal = clamp((seen * 1.5 + dread * 0.5 + this.thaw * 0.4 - 0.6) * (0.5 + room.dice));
          room.grown += (goal - room.grown) * (1 - Math.exp(-dt / 8));
        }
      room.cold = Math.max(0, room.cold - dt * 0.0022);
    }
    for (const spot of this.spots) if (spot.w !== 0) spot.w = clamp(spot.w * (1 + dt * 0.012), -1, 1);
    this.unmake(dt, eye);
  }

  // Is it, or the one so many places from it, in front of a door?
  private bars(room: Room, k = 0): boolean {
    return room.doors.some((e) => {
      if (e.flat || e.shut || e.side === 4) return false;
      const p = placeOf(room, e);
      return [0.5, 1, 1.5].some((far) => Math.hypot(room.x - p.x + p.nx * far, room.z + k * 0.95 - p.z + p.nz * far) < 0.9);
    });
  }

  private fail(dt: number): void {
    if (this.failing < 0) {
      // Where there is a lamp to go out, and a window that stays, if possible
      if (this.thaw < 0.42 || this.thaw > 0.7 || (this.thaw < 0.55 && (this.here.lamp.w < 0.3 || (this.here.window.side === 0 && this.here.shape !== 5)))) return;
      this.failing = 0;
    }
    const before = this.failing;
    const t = (this.failing += dt);
    // It sinks and comes back unevenly, but never flashes: more than three times in a second is dangerous to some
    const uneven = 0.8 + 0.2 * Math.cos(t * 7);
    const ramp = (from: number, to: number): number => clamp((t - from) / (to - from)) ** 2;
    this.power = t < 2 ? uneven * (1 - ramp(0, 2)) : t < 12 ? 0 : t < 15 ? uneven * ramp(12, 15) : Math.min(1, uneven + (t - 15));
    // Meanwhile
    if (before < 7 && t >= 7) for (const { room, depth } of this.sights) if (depth === 9 || (depth > 0 && room.window.side === 0 && room.shape !== 5)) this.slip(room);
  }

  private melt(room: Room, dt: number, hit: Hit, wet: number, shut: boolean, every: number): void {
    const { ice } = room;
    if (!ice) return;
    const lit = room.lights * clamp((room.form - 0.1) * 2);
    const { x, z, form, what } = room;
    const cone = (cx: number, cy: number, cz: number): number => {
      const far = Math.hypot(cx - x, cz - z);
      if (what === 0) return Math.abs(far - 0.82 * form * (1 - cy / (2.34 * form)));
      if (what === 1) return Math.hypot(Math.max(0, far - 0.35), cy - 0.5);
      return 9;
    };
    const core = what === 5 ? 0 : what === 1 ? 0.55 : 0.32;
    const tall = what === 2 ? 0.9 : what === 1 ? 1.1 : what === 4 ? 1.1 : 2;
    const heat: Heat = {
      air: 0.12 + this.thaw * 0.5 + 3 * clamp(1 - ice.left / (0.14 * ice.start)), // the last of it does not hang about
      sun: room.window.side !== 0 ? (a, b, c) => beam(room, a, b, c) * (0.9 + this.thaw * 1.4) : null,
      toSun: toSun(room),
      lamp: room.lamp.w > 0 && !room.lamp.tv ? room.lamp : null,
      within: lit > 0.05 && what < 2 ? (a, b, c) => (b < 2.2 * form ? 0.55 * lit * Math.exp(-((cone(a, b, c) / 0.13) ** 2)) : 0) : null,
      water: wet,
      gaze: hit.what === 'ice' && hit.room === room && !shut ? { x: hit.x, y: hit.y, z: hit.z, w: 9 } : null,
      holds: (a, b, c) => core > 0 && b < tall && Math.hypot(a - x, c - z) < core,
    };
    const before = ice.left;
    const fall = ice.live(dt, heat, every);
    if (fall) this.falls.push({ ...fall, room });
    const gone = Math.max(0, ice.start - ice.left) * ice.s ** 3;
    room.puddle = Math.max(room.puddle, Math.min(1.9, Math.sqrt(gone) * 1.05));
    if (before > 0 && ice.left <= 0) room.ice = null;
  }

  // Under the gaze: whatever it is taken for, it becomes, and is less of what it was.
  private regard(room: Room, dt: number): void {
    const { longing, dread, unrest, stillness } = this.mind;
    room.known += dt;
    const near = 0.03 * dt;
    room.figure = clamp(room.figure + near * (0.75 + longing * 1.6 + dread * 0.4 - unrest * 0.9));
    room.branch = clamp(room.branch + near * (unrest * 1.8 + dread * 0.8 - longing * 0.2));
    room.lights = clamp(room.lights + near * (stillness + longing * 0.6 - dread * 1.5));
    if (room.known < 24) {
      if (room.known > 5) room.form = clamp(room.form - near * (0.6 + longing + unrest));
    } else {
      // Looked at for too long, it stops being anyone.
      room.figure = clamp(room.figure - near * 2.6);
      room.branch = clamp(room.branch + near * 0.9, 0, 0.8);
      if (room.what < 4) room.form = clamp(room.form + near * 0.9, 0, 0.75);
    }
  }

  // Once nothing holds it, and nobody looks, it goes. The floor is wet where it went.
  private leave(room: Room, s: Sight, dt: number): void {
    if (room.figure < 0.6 || room.lift < -0.3 || room.many > 0 || room.known < 2) return;
    if (room.ice && [0.5, 1, 1.4].some((y) => (room.ice?.distance(room.x, y, room.z) ?? 9) < 0.1)) return;
    if (Math.random() > dt * (s.depth === 9 ? 0.12 : 0.045)) return;
    const ways = room.doors.filter((d) => d.to && !d.shut && !d.flat && d.side !== 4 && d.to.what === 5 && d.to.lift === 0 && d.to.shape !== 3 && d.unseen > 0.5);
    const d = ways.length > 0 ? pick(ways) : undefined;
    if (!d?.to) return;
    const p = placeOf(room, d);
    room.trail = [room.x, room.z, p.x, p.z];
    const there = d.to;
    const q = placeOf(there, there.doors[d.back] as Door);
    const deep = Math.min(2.6, (q.nx !== 0 ? there.w : there.d) * 1.1);
    Object.assign(there, { what: 4, figure: room.figure, branch: room.branch, form: 0, x: clamp(q.x - q.nx * deep, -there.w + 0.7, there.w - 0.7), z: clamp(q.z - q.nz * deep, -there.d + 0.8, there.d - 0.8), known: 0 });
    there.trail = [q.x, q.z, there.x, there.z];
    Object.assign(room, { what: 5, figure: 0, branch: 0, form: 0, lights: 0 });
  }

  // A door that nobody has looked at for a while need not lead where it led.
  // When there is hardly any air left, whichever way one goes leads back to where it began
  private lead(eye: Point): void {
    const { here } = this;
    if (this.thaw < LATE || here.home) return;
    here.doors.forEach((d, i) => {
      if (!d.to || d.to.home || d.shut || d.flat || d.side === 4 || d.unseen < 0.6) return;
      const p = placeOf(here, d);
      if (Math.hypot(p.x - eye.x, p.z - eye.z) < 1.8 || this.sights.some((o) => o.room === d.to && o.depth < 9)) return;
      const other = d.to.doors[d.back];
      if (other?.to === here) other.to = null;
      d.to = null;
      this.make(here, i);
    });
  }

  private unmake(dt: number, eye: Point): void {
    const { dread, seen, unrest } = this.mind;
    this.lead(eye);
    for (const s of this.sights)
      s.room.doors.forEach((d, i) => {
        d.unseen += dt;
        if (d.shut || d.flat || !d.to || d.unseen < 5 || d.to === this.here || d.to.home || this.crossed < 1) return;
        const p = placeOf(s.room, d);
        if (s.depth === 0 && Math.hypot(p.x - eye.x, p.z - eye.z) < 1.8) return;
        if (this.sights.some((o) => o.room === d.to && o.depth < 9)) return;
        if (Math.random() > dt * (0.012 + 0.03 * seen + 0.04 * dread + 0.02 * unrest)) return;
        const other = d.to.doors[d.back];
        if (other?.to === s.room) other.to = null;
        d.to = null;
        this.make(s.room, i);
      });
    this.grow();
  }

  // After the eyes have been closed for an instant, not all of it is where it was.
  slip(room: Room): void {
    const { longing, dread, unrest } = this.mind;
    if (room.what === 5 || room.home || room.kind === 'ice' || room.kind === 'dacha') return;
    if (!(room.ice && room.ice.left > 0) && room.lift === 0) {
      room.x = clamp(room.x + (Math.random() - 0.5) * 0.5, -room.w + 0.7, room.w - 0.7);
      room.z = clamp(room.z + (Math.random() - 0.5) * 0.8, -room.d + 0.8, room.d - 0.8);
    }
    room.figure = clamp(room.figure + 0.2 * longing + 0.12 * dread);
    room.branch = clamp(room.branch + 0.2 * unrest);
    room.form = clamp(room.form - 0.12);
  }

  touch(room: Room, at: Point, dt: number): void {
    const { longing, stillness, dread, unrest } = this.mind;
    const near = this.spots.find((s) => s.w !== 0 && s.room === room && Math.hypot(s.x - at.x, s.y - at.y, s.z - at.z) < 0.9);
    if (near) {
      near.w = clamp(near.w + Math.sign(near.w) * dt * 0.09, -1, 1);
      return;
    }
    const weakest = this.spots.reduce((a, b) => (Math.abs(b.w) < Math.abs(a.w) ? b : a));
    Object.assign(weakest, { room, x: at.x, y: at.y, z: at.z, w: longing + stillness >= dread + unrest ? 0.06 : -0.06 });
  }

  // Winter again. One wakes where one began, or nearly.
  freeze(): void {
    this.thaw = 0;
    this.past = [];
    this.crossed = 0;
    this.failing = -1;
    this.power = 1;
    this.kindsLately = ['plain'];
    const most = (list: number[], least: number, or: number): number => (Math.max(...list) < least ? or : list.indexOf(Math.max(...list)));
    const last = this.mind.winters < 2 ? 0 : this.mind.ice; // the first year it was a tree
    this.mind.ice = most(this.looks.map((x, i) => (i === last ? x * 0.5 : x)), 6, 5);
    if (this.mind.winters < 2 && this.mind.ice !== 5) this.mind.ice = 4; // the first winter it is somebody
    this.mind.beside = most(this.stays, 6, 1);
    this.looks.fill(0);
    this.turns = [];
    this.stays.fill(0);
    this.here = opening(false, this.mind);
    this.tide = 0;
    this.sat = 0;
    this.whatsLately = [this.here.what];
    for (const spot of this.spots) Object.assign(spot, { room: null, w: 0 });
    this.grow();
  }

  pack(): { data: Float32Array<ArrayBuffer>; spots: Float32Array; spotIn: Float32Array } {
    const data = new Float32Array(SLOTS * COLUMNS * 4);
    const slot = (room: Room | null): number => (room ? this.sights.findIndex((s) => s.room === room) : -1);
    this.sights.forEach(({ room }, k) => {
      const set = (i: number, ...v: [number, number, number, number]): void => data.set(v, (k * COLUMNS + i) * 4);
      const dim = 1 - 0.9 * clamp((this.water - room.base - 1.4) / 0.9);
      set(0, room.w, room.d, room.h, room.base);
      set(1, room.shape, room.skin, room.cold, room.grown);
      set(2, room.window.side, room.window.z, room.window.y, room.window.r);
      set(3, room.x, room.z, room.facing, room.what);
      set(4, room.form, room.figure, room.branch, room.lights);
      set(5, room.furn.kind === 8 ? 8 : room.furn.kind + (room.furn.kind > 0 ? 0.1 * Math.min(room.times, 4) : 0), room.furn.x, room.furn.z, room.furn.kind === 7 ? room.taken + ((room.turned / (2 * Math.PI)) % 1) * 0.99 : room.furn.turn);
      set(6, room.lamp.w * dim * Math.max(this.power, 0.055), /* the wire still glows */ room.lamp.x, room.lamp.y, room.lamp.z);
      set(7, room.ice?.x ?? 0, room.ice?.z ?? 0, room.ice && room.ice.left > 0 ? room.ice.s : 0, k);
      set(8, room.many, room.seed, room.base + room.level, room.param);
      set(9, room.x, room.z, room.puddle, room.weather);
      if (room.ice) set(9, room.ice.x, room.ice.z, room.puddle, room.weather);
      set(10, ...(room.trail ?? ([99, 0, 0, 1] as [number, number, number, number])));
      set(11, room.lamp.tv ? 1 : 0, room.lamp.flicker ? 1 : 0, room.lift, room.shape === 5 ? Math.max(0, floorAt(room, room.furn.x, room.furn.z) - 0.05) : 0);
      for (let i = 0; i < 4; i++) {
        const d = room.doors[i];
        if (!d) {
          set(12 + i * 2, -1, 0, 0, -1);
          continue;
        }
        const to = slot(d.to);
        const way = through(room, d);
        set(12 + i * 2, d.side, d.off, d.sill, d.shut ? -1 : to < 0 ? -2 : to);
        set(13 + i * 2, way.turn, way.x, way.z, d.half);
      }
    });
    return { data, spots: Float32Array.from(this.spots.flatMap((s) => [s.x, s.y, s.z, s.w])), spotIn: Float32Array.from(this.spots.map((s) => slot(s.room))) };
  }
}
