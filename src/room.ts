// Rooms, one at a time: what kinds there are, where their doors are, what stands in them.
import type { Snow } from './snow';
import { Ice } from './ice';
import { clamp, seated, type Mind } from './mind';

export const THICK = 0.16;
export type Door = {
  side: number; // 0 +x, 1 -x, 2 +z, 3 -z; 4 stands free in the room, entered going +z
  off: number; // along the wall; for a free one its x
  sill: number; // height of its threshold; for a free one its z
  half: number;
  to: Room | null;
  back: number; // which door it is on the other side
  shut: boolean;
  unseen: number; // seconds since it was last in view
  flat: boolean; // a picture: one sees through it, and that is all
};
export const kinds = ['plain', 'corridor', 'hall', 'ice', 'snow', 'attic', 'dark', 'stairs', 'pool', 'table', 'rain', 'cell', 'dacha', 'chairs'] as const;
export type Kind = (typeof kinds)[number];

export type Room = {
  kind: Kind;
  seed: number;
  w: number; // half the width
  d: number; // half the depth
  h: number;
  base: number; // height of the floor
  shape: number; // see scene.ts
  param: number;
  skin: number;
  cold: number;
  grown: number;
  window: { side: number; z: number; y: number; r: number };
  what: number; // 0 fir, 1 house, 2 dog, 3 door, 4 child, 5 nothing
  x: number;
  z: number;
  lift: number;
  facing: number;
  form: number;
  figure: number;
  branch: number;
  lights: number;
  many: number;
  furn: { kind: number; x: number; z: number; turn: number };
  home: boolean; // where it began, at the end
  taken: number; // places at the table
  turned: number; // which way the one chair that is left looks
  lamp: { w: number; x: number; y: number; z: number; tv: boolean; flicker: boolean };
  ice: Ice | null;
  level: number; // water of its own, from its floor
  weather: number;
  puddle: number;
  trail: [number, number, number, number] | null;
  snow: Snow | null; // the footprints
  echo: boolean; // it turns as whoever is looking did a moment ago
  ghost: [number, number, number] | null; // x, z, facing: only water shows it
  doors: Door[];
  dice: number;
  known: number; // seconds its thing has been looked at
  gone: number; // seconds out of sight
  visited: boolean;
  times: number; // how often one has been away from it and come back
  away: boolean;
};

const r = Math.random;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)] as T;
const door = (side: number, off = 0, sill = 0, half = 0.62): Door => ({ side, off, sill, half, to: null, back: 0, shut: false, unseen: 0, flat: half < 0.38 });

export const topOf = (half: number): number => (half > 0.5 ? 2.2 : half > 0.38 ? 2 : 0.62);

// The same as floorAt() in scene.ts
export const floorAt = (room: Room, x: number, z: number): number => {
  if (room.shape === 3) {
    const n = Math.round(room.param / 0.17);
    const run = Math.min(room.d - 0.75, n * 0.14);
    return (-room.param * Math.ceil(clamp((z + run) / (2 * run)) * n)) / n;
  }
  if (room.shape === 5) {
    const a = room.seed * 40;
    const t = clamp((Math.min(room.w - Math.abs(x), room.d - Math.abs(z)) - 0.2) / 1.4);
    return t * t * (3 - 2 * t) * room.param * (1 + 0.5 * Math.sin(x * 1.3 + a) + 0.5 * Math.sin(z * 1.1 + x * 0.7 + a * 2));
  }
  return 0;
};

// Where a door is, on the floor, and which way it leads
export const placeOf = (room: Room, d: Door): { x: number; z: number; nx: number; nz: number } => {
  if (d.side === 4) return { x: d.off, z: d.sill, nx: 0, nz: 1 };
  if (d.side < 2) {
    const g = d.side === 0 ? 1 : -1;
    return { x: g * (room.w + THICK), z: d.off, nx: g, nz: 0 };
  }
  const g = d.side === 2 ? 1 : -1;
  return { x: d.off, z: g * (room.d + THICK), nx: 0, nz: g };
};
export const sillOf = (d: Door): number => (d.side === 4 ? 0 : d.sill);

const blank = (kind: Kind): Room => ({
  kind, seed: Math.round(r() * 1000) / 1000, w: 2.5, d: 3.2, h: 3.3, base: 0, shape: 0, param: 0, skin: 0, cold: 0, grown: 0,
  window: { side: 0, z: 0, y: 1.85, r: 0.78 },
  what: 5, x: 0, z: 0, lift: 0, facing: r() * 6, form: 0, figure: 0, branch: 0, lights: 0, many: 0,
  furn: { kind: 0, x: 0, z: 0, turn: 0 },
  home: false,
  taken: 0,
  turned: 0.7,
  lamp: { w: 0, x: 0, y: 2.35, z: 0, tv: false, flicker: false },
  ice: null, level: -99, weather: 0, puddle: 0, trail: null, snow: null, ghost: null, echo: false, doors: [], dice: r(), known: 0, gone: 0, visited: false, times: 0, away: false,
});

// Is there anything in the way at this spot
const clear = (room: Room, x: number, z: number, size: number): boolean => {
  if (Math.abs(x) > room.w - size * 0.8 || Math.abs(z) > room.d - size * 0.8) return false;
  return room.doors.every((d) => {
    if (d.flat) return true;
    const p = placeOf(room, d);
    // The way in, a metre and a half of it
    const t = clamp(-((x - p.x) * p.nx + (z - p.z) * p.nz), 0, 1.5);
    return Math.hypot(x - p.x + p.nx * t, z - p.z + p.nz * t) > size + 0.5;
  });
};
const spot = (room: Room, size: number, near?: { x: number; z: number }, away?: { x: number; z: number; r: number }): { x: number; z: number } | null => {
  let best: { x: number; z: number } | null = null;
  let score = Infinity;
  for (let i = 0; i < 60; i++) {
    const x = (r() * 2 - 1) * room.w;
    const z = (r() * 2 - 1) * room.d;
    if (!clear(room, x, z, size) || (away && Math.hypot(x - away.x, z - away.z) < away.r + size)) continue;
    const s = near ? Math.hypot(x - near.x, z - near.z) : r();
    if (s < score) [score, best] = [s, { x, z }];
  }
  return best;
};

// The middle of the light on the floor
export const sunSpot = (room: Room): { x: number; z: number } => {
  const l = toSun(room);
  const t = room.window.y / l[1];
  const x = room.window.side * room.w - l[0] * t;
  return { x: clamp(x, -room.w + 0.6, room.w - 0.6), z: room.window.z - l[2] * t };
};
const hash = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
export const toSun = (room: Room): [number, number, number] => {
  const v = room.shape === 5 ? [0.55, 1, -0.5] : [room.window.side, 0.5, -0.36 + 0.5 * (hash(room.seed + 0.3) - 0.5)];
  const n = Math.hypot(...v);
  return v.map((c) => c / n) as [number, number, number];
};
export const beam = (room: Room, x: number, y: number, z: number): number => {
  if (room.shape === 5) return 0.2;
  const s = room.window.side;
  if (s === 0) return 0;
  const l = toSun(room);
  const t = (room.w * s - x) / l[0];
  if (t < 0) return 0;
  const d = Math.hypot(z + l[2] * t - room.window.z, y + l[1] * t - room.window.y);
  return clamp((room.window.r - d) / 0.2);
};

// A block of it, around what stands there
export const blockOf = (room: Room, size = 1): void => {
  const s = 0.1;
  const [w, h, d] = [mix(0.62, 0.8, r()), (room.what === 1 ? 0.95 : room.what === 2 ? 0.75 : 1.15) * mix(0.9, 1.08, r()), mix(0.6, 0.78, r())].map((v) => v * size) as [number, number, number];
  const twist = r() * 3;
  const { x: cx, z: cz } = room;
  room.ice = new Ice(s, cx, cz, (x, y, z) => {
    const [a, b] = [x - cx, z - cz];
    const c = Math.cos(twist) * 0.12;
    const [u, v] = [Math.abs(a + b * c) - w, Math.abs(b - a * c) - d];
    const e = Math.abs(y - h) - h;
    return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(e, 0)) + Math.min(Math.max(u, v, e), 0) - 0.12;
  });
};

// A room full of it, with ways through that somebody, or something, has made
const fillWithIce = (room: Room): void => {
  const s = Math.max((room.w * 2 + 0.2) / 22, (room.d * 2 + 0.2) / 22);
  const hub = { x: -room.x * 0.75 + (r() - 0.5) * 0.4, z: -room.z * 0.75 + (r() - 0.5) * 0.4 };
  const ways = room.doors.map((d) => {
    const p = placeOf(room, d);
    return [{ x: p.x, z: p.z }, { x: p.x - p.nx * 1.1, z: p.z - p.nz * 1.1 }, hub] as const;
  });
  room.ice = new Ice(s, 0, 0, (x, y, z) => {
    let far = Math.hypot(x - hub.x, z - hub.z) - 0.35;
    for (const way of ways)
      for (const [a, b] of [[way[0], way[1]], [way[1], way[2]]] as const) {
        const [bx, bz] = [b.x - a.x, b.z - a.z];
        const t = clamp(((x - a.x) * bx + (z - a.z) * bz) / Math.max(1e-3, bx * bx + bz * bz));
        far = Math.min(far, Math.hypot(x - a.x - bx * t, z - a.z - bz * t));
      }
    // An arch over the way, high enough for one person
    return 0.98 - Math.hypot(far, Math.max(0, y - 1.55) * 1.1);
  });
};

const things = (mind: Mind, not: number[]): number => pick([0, 1, 2, 3, 4].filter((w) => !not.includes(w) || r() < 0.1 + mind.dread * 0.1)) ?? 5;

// kind; enter: does it have to be reached from above, for stairs
// Would somebody standing there stand in a chair, a bed or a table?
export const inFurniture = ({ furn }: Room, x: number, z: number): boolean => {
  const half = ({ 1: [0.4, 0.4], 2: [0.6, 1.15], 3: [0.65, 0.5], 7: [1.15, 2.05], 8: [0.75, 0.5], 9: [0.5, 0.45], 10: [1.2, 1.3] } as Record<number, [number, number]>)[furn.kind];
  if (!half) return false;
  const [c, s] = furn.kind === 7 ? [1, 0] : [Math.cos(furn.turn), Math.sin(furn.turn)];
  const [a, b] = [x - furn.x, z - furn.z];
  return Math.abs(a * c - b * s) < half[0] && Math.abs(a * s + b * c) < half[1];
};

export const draft = (kind: Kind, mind: Mind, thaw: number, lately: number[]): Room => {
  const room = blank(kind);
  const { longing, dread, unrest, stillness, seen } = mind;
  const cold = 1 - clamp(thaw / 0.75) ** 1.4;
  const size = (w0: number, w1: number, d0: number, d1: number, h0: number, h1: number): void =>
    void Object.assign(room, { w: mix(w0, w1, r()), d: mix(d0, d1, r()), h: mix(h0, h1, r()) });
  // Doors on so many walls, never in the middle by rule
  const walls = (n: number, half = 0.62, order = [2, 3, 0, 1].sort(() => r() - 0.5)): void => {
    for (const side of order.slice(0, n)) {
      const room_ = (side < 2 ? room.d : room.w) - half - 0.35;
      room.doors.push(door(side, mix(-room_, room_, r()), 0, half));
    }
  };
  const light = (chance: number, radius = 0.78): void => {
    if (r() > chance) return;
    const free = [1, -1].filter((s) => !room.doors.some((d) => d.side === (s > 0 ? 0 : 1)));
    const side = pick(free);
    if (side === undefined) return;
    const reach = Math.max(0, room.d - radius - 0.5);
    room.window = { side, z: mix(-reach, reach, r()), y: Math.min(1.85 + (radius - 0.78), room.h - radius - 0.35), r: radius };
  };
  const bulb = (w: number, x = 0, z = 0, y = Math.min(2.35, room.h - 0.5)): void => void Object.assign(room.lamp, { w, x, y, z });
  const stand = (what: number, frozen: number): void => {
    const at = spot(room, 0.75, room.window.side !== 0 ? sunSpot(room) : undefined);
    if (!at) return;
    Object.assign(room, at, { what });
    room.form = what === 4 ? 0 : mix(0.8, 1, r());
    room.figure = what === 4 ? 0.9 : 0;
    room.lights = clamp(0.35 + stillness * 0.6 + longing * 0.3 - dread * 0.4);
    if (r() < frozen) blockOf(room);
  };
  const furnish = (list: number[]): void => {
    // Where there is no space for it, a chair
    let kind_ = pick(list);
    const place = (size: number): { x: number; z: number } | null => spot(room, size, undefined, { x: room.x, z: room.z, r: room.what === 5 ? 0 : size > 0.9 ? 1.35 : 0.9 });
    let at = place(kind_ === 2 ? 1.0 : kind_ === 1 ? 0.45 : 0.75);
    if (!at) {
      kind_ = 1;
      at = place(0.45);
    }
    if (!at) return;
    let turn = r() * 6.3;
    if (kind_ === 8) {
      // Its back to a wall
      const sides = [0, 1, 2, 3].filter((s) => !room.doors.some((d) => d.side === s) && !(s < 2 && room.window.side === (s === 0 ? 1 : -1)));
      const s = pick(sides);
      if (s === undefined) return;
      if (s < 2) Object.assign(at, { x: (s === 0 ? 1 : -1) * (room.w - 0.36) });
      else Object.assign(at, { z: (s === 2 ? 1 : -1) * (room.d - 0.36) });
      turn = [-Math.PI / 2, Math.PI / 2, Math.PI, 0][s] ?? 0;
    }
    room.furn = { kind: kind_, ...at, turn };
    if (kind_ < 4 && r() < seen * 0.6 + unrest * 0.15 && room.shape === 0) room.furn.kind += 3;
  };
  const frozen = clamp(cold * 1.15 - 0.1);
  room.cold = cold * mix(0.35, 1, r());

  if (kind === 'plain') {
    size(2, 3, 2.1, 3.5, 2.7, 3.8);
    room.skin = pick([0, 0, 2, 3, 5]);
    walls(r() < 0.3 ? 3 : 2);
    light(0.85);
    if (room.window.side === 0 || r() < 0.15 + longing * 0.4) bulb(0.8);
    stand(things(mind, lately), frozen);
    furnish([1, 2, 3, 8]);
  } else if (kind === 'corridor') {
    size(0.9, 1.1, 3.6, 6.4, 2.45, 2.8);
    room.shape = 6;
    room.skin = pick([0, 2, 5]);
    // It ends round a corner as often as not
    room.doors.push(door(3, 0));
    room.doors.push(r() < 0.6 ? door(pick([0, 1]), room.d - 0.75) : door(2, 0));
    if (unrest > 0.4 && r() < 0.6) room.doors.push(door(pick([0, 1]), -room.d + 0.8));
    bulb(0.55, 0, mix(-room.d, room.d, r()) * 0.7, room.h - 0.35);
    room.lamp.flicker = r() < 0.6;
    if (dread > 0.35 && r() < 0.5) Object.assign(room, { what: 4, figure: 0.9, x: 0.35, z: room.d - 1.9 });
  } else if (kind === 'hall') {
    size(3.6, 4.4, 4.2, 5, 4.4, 5.4);
    room.shape = 1;
    room.param = 1;
    room.skin = pick([1, 5, 0]);
    walls(3);
    light(1, 1.15);
    room.window.y = room.h - 1.9;
    stand(things(mind, lately), frozen);
    if (r() < 0.5) room.puddle = 1.2;
  } else if (kind === 'ice') {
    size(2.5, 2.8, 2.5, 2.8, 3, 3.4);
    walls(r() < 0.5 ? 3 : 2);
    light(1, 0.9);
    const at = spot(room, 0.7, { x: room.window.side * -0.9, z: 0 }) ?? { x: 0, z: 0 };
    Object.assign(room, at, { what: pick([0, 1, 4, 4, 2]) });
    Object.assign(room, room.what === 4 ? { figure: 1, form: 0, many: 1, z: clamp(room.z, -0.9, 0.9) } : { form: 1, lights: 1 });
    room.cold = cold;
    fillWithIce(room);
    if (thaw > 0.25 && r() < 0.5) bulb(0.6);
  } else if (kind === 'snow') {
    size(3.8, 5, 3.8, 5, 3.2, 3.8);
    room.shape = 5;
    room.param = 0.2;
    room.skin = pick([0, 3, 5]);
    walls(2 + (r() < 0.4 ? 1 : 0));
    room.weather = 1;
    const at = spot(room, 1.1) ?? { x: 2, z: 0 };
    Object.assign(room, at, { what: r() < 0.7 - 0.4 * clamp(thaw * 4 - 3) ? 0 : 1, form: 0.95, lights: r() < 0.5 ? 0 : 0.8 });
    if (room.what === 0) Object.assign(room, { many: 2, z: clamp(room.z, -room.d + 2.8, room.d - 2.8) });
    furnish([1, 2, 2, 8]);
    room.lift = floorAt(room, room.x, room.z) - 0.05;
    if (r() < 0.45) {
      const l = spot(room, 0.5) ?? { x: 0, z: 0 };
      bulb(0.8, l.x, l.z, 2.4);
    }
    room.cold = cold;
  } else if (kind === 'attic') {
    size(1.8, 2.2, 1.9, 2.6, 2.2, 2.4);
    room.shape = 2;
    room.skin = pick([3, 3, 2]);
    walls(r() < 0.65 ? 1 : 2, 0.45, [3, 2]);
    for (const d of room.doors) d.off *= 0.4;
    bulb(0.75, 0, 0, 1.95);
    const at = spot(room, 0.7);
    if (at && r() < 0.6) Object.assign(room, at, { what: pick([0, 1, 2]), form: 0.6, lights: 1 });
    furnish([2, 2, 1, 3]);
    room.cold = cold * 0.15;
  } else if (kind === 'dark') {
    size(1.9, 2.8, 2.2, 3.2, 2.6, 3.4);
    room.skin = pick([2, 5, 0, 1]);
    walls(2);
    const at = spot(room, 0.6);
    if (at && r() < 0.65) {
      room.furn = { kind: 9, ...at, turn: Math.atan2(-at.x, -at.z) + (r() - 0.5) * 0.8 };
      const [f, g] = [Math.sin(room.furn.turn), Math.cos(room.furn.turn)];
      room.lamp = { w: 0.6, x: at.x + f * 0.26, y: 0.87, z: at.z + g * 0.26, tv: true, flicker: false };
      // Somebody is watching it
      if (r() < 0.25 + dread + longing * 0.5) {
        const [x, z] = [at.x + f * 1.5, at.z + g * 1.5];
        if (clear(room, x, z, 0.45)) Object.assign(room, { what: 4, figure: 0.95, x, z });
      }
    } else stand(pick([0, 1, 3]), 0);
  } else if (kind === 'stairs') {
    size(1.1, 1.5, 2.9, 3.4, 2.6, 3);
    room.shape = 3;
    room.param = mix(1.7, 2.4, r());
    room.skin = pick([5, 1, 3]);
    room.doors.push(door(3, 0), door(2, 0, -room.param));
    room.lamp = { w: 0.95, x: 0, y: 2.05 - room.param, z: room.d - 0.8, tv: false, flicker: r() < 0.5 };
  } else if (kind === 'pool') {
    size(2.9, 3.6, 3.2, 4, 3.4, 4);
    room.shape = 4;
    room.param = 1.35;
    room.skin = 1;
    room.level = -0.13;
    room.doors.push(door(2, pick([-1, 1]) * (room.w - 1)), door(3, pick([-1, 1]) * (room.w - 1)));
    light(1, 1);
    if (r() < 0.6) Object.assign(room, { what: pick([4, 0, 1, 4]), x: (r() - 0.5) * 1.6, z: (r() - 0.5) * 2, lift: -room.param });
    if (room.what === 4) Object.assign(room, { figure: 1, lift: -0.55 });
    else Object.assign(room, { form: 1, lights: 1 });
  } else if (kind === 'table') {
    size(2.5, 2.9, 3.2, 3.7, 2.8, 3.3);
    room.skin = 2;
    for (const side of [2, 3]) room.doors.push(door(side, pick([-1, 1]) * (room.w - 0.95)));
    light(0.6, 0.7);
    room.furn = { kind: 7, x: 0, z: 0, turn: 0 };
    room.taken = seated(mind, thaw);
    bulb(0.8, 0, 0, 1.75);
    if (r() < longing + dread) Object.assign(room, { what: 4, figure: 0.95, x: 0, z: 2.35 });
    room.cold = cold * 0.4;
  } else if (kind === 'dacha') {
    // A house of the right size, with snow round it, in a room
    size(5.4, 6.2, 5.6, 6.4, 3.9, 4.4);
    room.shape = 5;
    room.param = 0.16;
    room.skin = pick([0, 5]);
    walls(1, 0.62, [3, r() < 0.5 ? 0 : 1]);
    room.weather = r() < 0.7 ? 1 : 2;
    Object.assign(room, { what: 1, form: 3.3, lights: 1, x: (r() - 0.5) * 1.5, z: 1.3, facing: 0, lift: 0.1 });
    room.doors.push(door(4, room.x, room.z - 1.52, 0.4));
    if (r() < 0.5) room.doors.push(door(pick([0, 1]), -room.d + 1.4));
    room.cold = cold;
  } else if (kind === 'chairs') {
    size(2.6, 3.4, 2.8, 3.6, 2.8, 4);
    room.skin = pick([3, 0, 5]);
    for (const side of [2, 3]) room.doors.push(door(side, pick([-1, 1]) * (room.w - 0.85)));
    light(0.8);
    if (room.window.side === 0 || r() < 0.4) bulb(0.7);
    room.furn = { kind: 10, x: 0, z: 0, turn: room.window.side !== 0 ? (room.window.side * Math.PI) / 2 : 0 };
    if (r() < 0.3 + dread) Object.assign(room, { what: 4, figure: 0.95, x: (room.window.side || pick([-1, 1])) * -(room.w - 0.7), z: 0.2 });
  } else if (kind === 'rain') {
    size(2.4, 3.2, 2.6, 3.4, 3.2, 4.2);
    room.skin = pick([3, 2, 0]);
    walls(2);
    room.weather = 2;
    room.level = 0.015;
    light(0.5);
    stand(1, 0);
    Object.assign(room, { form: 1, lights: 1 });
    furnish([1, 2, 3]);
    room.cold = 0;
  } else {
    size(1.35, 1.7, 1.35, 1.7, 2.6, 4.6);
    room.skin = pick([5, 0, 3]);
    walls(4);
    for (const d of room.doors) d.off *= 0.5;
    bulb(0.6, 0, 0, Math.min(room.h - 0.4, 2.6));
    room.lamp.flicker = r() < 0.4;
  }
  // A door may stand by itself, and lead somewhere all the same
  if ((kind === 'plain' || kind === 'snow' || kind === 'hall') && r() < 0.16 + seen * 0.3) {
    const at = spot(room, 0.75, undefined, { x: room.x, z: room.z, r: 0.9 });
    if (at && at.z < room.d - 1 && Math.hypot(at.x - room.furn.x, at.z - room.furn.z) > 1.3) room.doors.push(door(4, at.x, at.z, 0.4));
  }
  if (room.what === 3 && room.doors.length < 4 && kind === 'plain' && room.ice === null) {
    room.doors.push(door(4, room.x, room.z, 0.4));
    Object.assign(room, { what: 5, form: 0 });
  }
  room.doors = room.doors.slice(0, 4);
  if (r() < 0.38) hang(room);
  return room;
};

// A picture on a wall, if there is a place for one
export const hang = (room: Room): number => {
  if ([3, 5, 6].includes(room.shape) || room.doors.length > 3 || room.kind === 'ice') return -1;
  for (let i = 0; i < 30; i++) {
    const side = Math.floor(r() * 4);
    if (room.shape === 2 && side < 2) continue;
    const long = (side < 2 ? room.d : room.w) - 0.8;
    const off = (r() * 2 - 1) * long;
    if (side < 2 && room.window.side === (side === 0 ? 1 : -1) && Math.abs(off - room.window.z) < room.window.r + 0.7) continue;
    if (room.doors.some((d) => d.side === side && Math.abs(d.off - off) < d.half + 0.75)) continue;
    room.doors.push(door(side, off, 1.28, 0.36));
    return room.doors.length - 1;
  }
  return -1;
};

// Where one begins. The first time it is a tree.
// After a winter, what one looked at the longest is in the ice, and what one stayed near stands by it. Whoever is in there
// has the light of the tree. If one looked at nothing, there is nothing in it, and somebody has slept here.
// The room where it began, when all is under water: no ice any more, and the tree is loose and still lit
export const home = (): Room => {
  const room = opening(true);
  Object.assign(room, { home: true, visited: false, ice: null, cold: 0, x: -0.2, z: 0.5, form: 1, figure: 0, branch: 0, lights: 3 });
  return room;
};

export const opening = (first: boolean, mind: Mind | null = null): Room => {
  const again = mind !== null && mind.winters > 0;
  const ice = again ? mind.ice : -1;
  const room = blank('plain');
  Object.assign(room, { w: 2.5, d: 3.4, h: 3.3, cold: 0.85, x: -1.0, z: 0.75, lights: 0.95, form: 1, seed: 0.37 });
  room.what = first ? 0 : again ? ice : pick([1, 2, 4]);
  if (again && ice === 4) Object.assign(room, { what: 0, form: 0, figure: 1, lights: 1, facing: 0.31, echo: true });
  else if (again && ice === 0) Object.assign(room, { form: 0.95, figure: 0.95, lights: 1, facing: 0.31 });
  else if (room.what === 4) Object.assign(room, { form: 0, figure: 0.9 });
  room.window = { side: 1, z: 0, y: 1.85, r: 0.78 };
  const by = first ? 1 : !again ? pick([1, 2, 3]) : ice === 5 ? 2 : mind.beside;
  room.furn = { kind: by, x: 1.35, z: 1.5, turn: !again ? 8 : by === 1 ? 4.4 : 0 };
  if (again) room.times = 1;
  room.doors = [door(2, 0.1), door(1, -2.0), { ...door(3, 0), shut: true }];
  blockOf(room, 1.12);
  room.visited = true;
  return room;
};
