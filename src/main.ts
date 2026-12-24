import { drop, noise, programs, target, type Target } from './gl';
import { clamp, dwell, keep, remember } from './mind';
import { GX, GY, GZ, type Ice } from './ice';
import { adapt, gather, join, print, ripple, settle, share, vertex } from './passes';
import { COLUMNS, paths, scene, SLOTS } from './scene';
import { hint } from './hint';
import { type Snow, TROD } from './snow';
import { type Ground, Sound } from './sound';
import { back, go, type Room, type Way, World } from './world';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');
const canvas = document.createElement('canvas');

type Vec = [number, number, number];
type Key = [number, Vec, Vec, Vec];

// The season outside: light of the window, of the far end, of nowhere.
const seasons: Key[] = [
  [0, [0.5, 0.72, 0.95], [0.085, 0.12, 0.15], [0.03, 0.042, 0.055]],
  [0.2, [0.8, 0.82, 0.78], [0.16, 0.16, 0.14], [0.034, 0.038, 0.042]],
  [0.42, [1.2, 0.9, 0.52], [0.26, 0.17, 0.075], [0.036, 0.034, 0.028]],
  [0.6, [0.78, 0.84, 0.46], [0.12, 0.16, 0.06], [0.026, 0.032, 0.022]],
  [0.76, [1.5, 0.42, 0.12], [0.3, 0.08, 0.028], [0.034, 0.022, 0.022]],
  [0.92, [0.2, 0.62, 0.6], [0.035, 0.12, 0.12], [0.012, 0.032, 0.034]],
  [1, [0.1, 0.36, 0.42], [0.012, 0.055, 0.065], [0.006, 0.018, 0.022]],
];
const season = (t: number): [Vec, Vec, Vec] => {
  const i = Math.max(1, seasons.findIndex(([at]) => at >= t));
  const [a, b] = [seasons[i - 1], seasons[i]] as [Key, Key];
  const k = clamp((t - a[0]) / (b[0] - a[0]));
  const blend = (x: Vec, y: Vec): Vec => [0, 1, 2].map((j) => (x[j] ?? 0) + ((y[j] ?? 0) - (x[j] ?? 0)) * k) as Vec;
  return [blend(a[1], b[1]), blend(a[2], b[2]), blend(a[3], b[3])];
};

// The machine may take the picture away at any time, phones often do. The page then begins again, but not the year
const YEAR = 'seasonal-thing-year';
let year = 0;
const carried = (): number => {
  try {
    const at = Number(sessionStorage.getItem(YEAR));
    sessionStorage.removeItem(YEAR);
    return at > 0 && at < 1 ? at : 0;
  } catch {
    return 0;
  }
};

const start = async (gl: WebGL2RenderingContext): Promise<void> => {
  // Until there is a picture, something that still glows
  const ember = document.createElement('div');
  ember.className = 'ember';
  app.append(canvas, ember);
  await new Promise((done) => setTimeout(done, 60)); // so that it is seen
  type All = Awaited<ReturnType<typeof programs>>;
  type One = All[number];
  const [place, walk, rest, recall, spread, whole, widen, show, soothe] = (await programs(gl, vertex, [scene, paths, settle, gather, share, join, adapt, print, ripple])) as [One, One, One, One, One, One, One, One, One];
  let [pupil, pupil0] = [target(gl, 1, 1), target(gl, 1, 1)];
  gl.bindVertexArray(gl.createVertexArray());
  const grainOf = noise(gl);

  const mind = remember();
  const world = new World(mind, mind.visits === 0);
  world.thaw = carried();
  // What is said of each room, and the ice in it
  const facts = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, facts);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, COLUMNS, SLOTS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const frozen = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, frozen);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R16F, GX, GY, GZ * SLOTS);
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, side, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const drawn: { ice: Ice | null; version: number }[] = Array.from({ length: SLOTS }, () => ({ ice: null, version: -1 }));
  const trodden = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, trodden);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, TROD, TROD * SLOTS);
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const untouched = new Uint8Array(TROD * TROD);
  const walked: { snow: Snow | null; version: number }[] = Array.from({ length: SLOTS }, () => ({ snow: null, version: 0 }));
  mind.visits++;
  keep(mind);
  if (import.meta.env.DEV) Object.assign(window, { place: { mind, world, eye: () => eye, scale: () => scale, ms: () => slow * 1000 } });

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.35 : 1;
  // turn and tilt are where one means to look; yaw and pitch follow at once, but not abruptly.
  const eye = { x: 0, y: 1.6, z: -2.4, yaw: 0, pitch: 0, turn: innerWidth < innerHeight ? 0.42 : 0, tilt: -0.03, vx: 0, vz: 0, push: 0, walked: 0 };
  const held = new Set<string>();
  let pressed = 0; // when the mouse button went down, 0 if it is up
  // Fingers: one that began on the left walks, any other looks.
  type Finger = { x: number; y: number; x0: number; y0: number; since: number; moved: number; walks: boolean };
  const fingers = new Map<number, Finger>();
  let lid = 1;
  let sound: Sound | null = null;
  const guide = hint();

  const wake = (): void => {
    sound ??= new Sound();
    sound.wake();
  };
  const look = (dx: number, dy: number, rate: number): void => {
    eye.turn -= dx * rate;
    eye.tilt = clamp(eye.tilt - dy * rate, -1.25, 1.25);
  };
  canvas.addEventListener('pointerdown', (e) => {
    wake();
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement === canvas) pressed = performance.now();
      // Refused right after Esc, or where it does not exist: the mouse then looks around without it.
      else void Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    const walks = e.clientX < innerWidth * 0.42 && ![...fingers.values()].some((f) => f.walks);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, since: performance.now(), moved: 0, walks });
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      look(e.movementX, e.movementY, 0.0022);
      return;
    }
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
    Object.assign(finger, { x: e.clientX, y: e.clientY, moved: finger.moved + Math.hypot(dx, dy) });
    if (!finger.walks) look(-dx, -dy, 0.0055); // the room is dragged, not the head
  });
  const lift = (e: PointerEvent): void => {
    if (e.type === 'pointerup' && e.target === canvas) wake(); // on a phone it may not be heard before a finger is lifted
    if (e.pointerType === 'mouse') pressed = 0;
    fingers.delete(e.pointerId);
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  addEventListener('blur', () => {
    pressed = 0;
    fingers.clear();
    held.clear();
  });
  document.addEventListener('pointerlockchange', () => canvas.classList.toggle('inside', document.pointerLockElement === canvas));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('wheel', (e) => void (eye.push = clamp(eye.push - e.deltaY * 0.004, -1.4, 1.4)), { passive: true });
  addEventListener('keydown', (e) => {
    if (e.target !== document.body || e.metaKey || e.ctrlKey) return;
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
    held.add(e.code);
    wake();
  });
  addEventListener('keyup', (e) => void held.delete(e.code));
  document.addEventListener('visibilitychange', () => {
    sound?.pause(document.hidden);
    keep(mind);
    skipped = true;
    if (document.hidden) return;
    // It went on without you.
    lid = 1;
    for (const { room } of world.sights) world.slip(room);
  });

  const cap = (): number => Math.min(1, 1120 / (Math.max(innerWidth, 320) * Math.min(devicePixelRatio, 2)));
  let most = cap();
  let scale = most;
  let fine = most;
  let kept = 0; // seconds since that was last changed
  let cuts = 0; // how often it was cut for nothing
  let [slower, fuller] = [1, most]; // how slow it was before that, and how large
  let now: Target | null = null;
  let then: Target | null = null;
  let mixed: Target | null = null;
  let [seen, seen0, known, known0, spare, rays]: (Target | null)[] = []; // what the rays found, now and before; its light
  const size = (): void => {
    const ratio = Math.min(devicePixelRatio, 2);
    const limit = cap();
    [scale, fine, most] = [(scale * limit) / most, (fine * limit) / most, limit]; // the window may have changed
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    for (const t of [now, then, mixed, seen, seen0, known, known0, spare, rays]) if (t) drop(gl, t);
    const [w, h] = [Math.max(16, Math.round(canvas.width * scale)), Math.max(16, Math.round(canvas.height * scale))];
    now = target(gl, w, h);
    then = target(gl, w, h);
    mixed = target(gl, w, h);
    seen = target(gl, w, h, 4);
    seen0 = target(gl, w, h, 4);
    known = target(gl, w, h);
    known0 = target(gl, w, h);
    spare = target(gl, w, h);
    rays = target(gl, Math.ceil(w / 3), Math.ceil(h / 2));
  };
  size();
  addEventListener('resize', size);

  let last = performance.now();
  let slow = 0;
  let waited = 0.016; // for the last picture
  let lived = 0; // seconds by the clock on the wall
  let skipped = false; // the page was not being shown
  let frame = 0;
  let clock = 0;
  let steady = 0;
  let stare = 0;
  let wasOn: Room | null = null;
  let entry = { x: 0, z: -9, at: -99 }; // the door one came by
  let onFor = 0;
  let blink = 0; // seconds left of a blink
  let nextBlink = 11;
  let slipped = false;
  let shutFor = 0;
  let drowned = 0;
  let passing = 40;
  let strode = 0; // seconds of walking without a stop; less than none at the moment of stopping
  let quiet = 20; // no step too many before this
  let other = 60; // nor anybody next door
  let old: Vec = [0, 0, 1];
  let floor = 0;
  let speed = 0;
  let lean = 0;
  let before = { cam: [0, 1.6, 0], look: [1, 0, 0, 0, 1, 0, 0, 0, 1] }; // the camera of the last picture

  const draw = (stamp: number): void => {
    requestAnimationFrame(draw);
    const real = (stamp - last) / 1000;
    const dt = clamp(real, 0.001, 0.1);
    last = stamp;
    clock += dt;
    frame++;
    if (frame === 4) ember.classList.add('out');
    // A slower machine gets a softer picture, not a slower one.
    // One long wait among short ones is a hitch, and says nothing of the machine: it counts when the next is long too
    const took = Math.min(real, waited * 1.5, 6);
    waited = Math.max(real, 0.008);
    if (!skipped) slow += (took - slow) * (1 - Math.exp(-took / 0.6));
    skipped = false;
    kept += real;
    lived += real;
    if (lived < 2.5 || frame < 6) [slow, kept] = [0.016, 0];
    if (kept > 2 && !(import.meta.env.DEV && 'steady' in window)) {
      const to = (k: number): void => {
        scale = Math.min(most, Math.max(0.24, scale * k)); // any less and one cannot tell what it is
        kept = 0;
        size();
      };
      // Thirty clear pictures in a second are better here than sixty blurred ones
      if (slow > (scale > 0.56 ? 0.0245 : 0.037) && scale > 0.245) {
        // If less to draw was no quicker, twice, it is something else that is busy, and this would be for nothing.
        // Twice, as pictures come at the pace of the screen, and a little quicker may not show
        if (cuts > 1 && slow > slower * 0.93) {
          to(fuller / scale);
          kept = -20;
          cuts = 0;
        } else {
          if (cuts === 0 || slow < slower * 0.93) [slower, fuller, cuts] = [slow, scale, 0];
          cuts++;
          to(slow > 0.12 ? 0.45 : slow > 0.034 ? 0.72 : 0.85);
          fine = scale;
        }
      } else if (slow < 0.0175 && scale < most * 0.99 && kept > (scale * 1.18 > fine * 1.05 ? 25 : 6)) {
        cuts = 0;
        to(1.18);
      } else if (slow < 0.02) cuts = 0;
    }

    // Looking
    if (held.has('ArrowLeft')) eye.turn += dt * 1.7;
    if (held.has('ArrowRight')) eye.turn -= dt * 1.7;
    const ease = 1 - Math.exp(-dt * 22);
    const swing = (eye.turn - eye.yaw) * ease;
    eye.yaw += swing;
    eye.pitch += (eye.tilt - eye.pitch) * ease;
    const sway = calm * 0.008;
    const a = eye.yaw + Math.sin(clock * 0.31) * sway;
    const b = eye.pitch + Math.sin(clock * 0.47 + 1) * sway;
    const forward: Vec = [-Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    const right: Vec = [Math.cos(a), 0, Math.sin(a)];
    const up: Vec = [Math.sin(a) * Math.sin(b), Math.cos(b), -Math.cos(a) * Math.sin(b)];
    const wide = innerWidth / innerHeight;
    const zoom = wide < 1 ? 0.95 : 1.02;
    const gaze = forward;
    const turned = Math.acos(clamp(gaze[0] * old[0] + gaze[1] * old[1] + gaze[2] * old[2], -1, 1));
    old = gaze;
    speed += (turned / dt - speed) * (1 - Math.exp(-dt * 4));
    steady = speed < 0.12 ? steady + dt : 0;

    world.look(eye, gaze, Math.atan((0.5 * wide) / zoom) + 0.12);
    let looked: Room | null = null;
    let thing = { angle: 3, far: 99 };
    for (const s of world.sights) {
      if (s.depth > 2 || s.room.what === 5) continue;
      const { angle, far, open } = world.toThing(s, eye, gaze);
      if (s.depth === 0) thing = { angle, far };
      if (looked === null && open && far < 10 && angle < Math.atan(0.75 / far) + (s.depth === 0 ? 0.09 : 0.02)) looked = s.room;
    }
    const hit = world.cast(eye, gaze);

    lean += (clamp((-swing / dt) * 0.12, -0.17, 0.17) - lean) * (1 - Math.exp(-dt * 0.55));

    // Eyes
    // A thumb that only rests while the other one walks does not close the eyes, nor right after
    if ([...fingers.values()].some((f) => f.walks && f.moved >= 12)) for (const f of fingers.values()) f.since = stamp;
    const resting = [...fingers.values()].some((f) => f.moved < 12 && stamp - f.since > 600);
    const shut = (pressed > 0 && stamp - pressed > 180) || resting || held.has('Space');
    onFor = looked !== null && looked === wasOn ? onFor + dt : 0;
    if (onFor > nextBlink && blink <= 0) {
      blink = 0.34;
      slipped = false;
      onFor = 0;
      nextBlink = 7 + Math.random() * 9;
    }
    blink -= dt;
    // Not before one has been back, unless one will not go
    const ending = world.here.home ? drowned > 26 && world.since > 14 : drowned > 60;
    const goal = shut || blink > 0.12 || ending ? 1 : 0;
    lid += (goal - lid) * (1 - Math.exp(-dt * (blink > 0 ? 26 : ending ? 0.8 : goal ? 7 : frame < 400 ? 0.7 : 2.4)));
    if (blink > 0 && lid > 0.9 && !slipped) {
      slipped = true;
      world.slip(world.here);
      if (looked !== null && looked !== world.here) world.slip(looked);
    }
    if (shut) {
      shutFor += dt;
    } else {
      if (shutFor > 1.2) {
        for (const { room } of world.sights) world.slip(room);
        sound?.shift();
      }
      shutFor = 0;
    }

    // Being
    const [bx, bz] = [entry.x - eye.x, entry.z - eye.z];
    const behind = clock - entry.at > 1.5 && clock - entry.at < 30 && (bx * gaze[0] + bz * gaze[2]) / Math.max(0.1, Math.hypot(bx, bz)) > 0.86;
    dwell(mind, { dt, speed, on: looked !== null, flinch: wasOn !== null && looked === null && speed > 1.3, behind, shut, steady });
    wasOn = looked;
    const still = clamp((steady - 1) / 6);
    stare += ((looked !== null || steady > 6 ? still * mind.seen : 0) - stare) * (1 - Math.exp(-dt * (speed > 0.4 ? 3 : 0.25)));
    world.thaw = clamp(world.thaw + (dt / 420) * (shut ? 3 : looked !== null ? 1.5 : 1));
    if (world.thaw >= 1) drowned += dt;
    year = Math.min(world.thaw, 0.97);
    if (ending && lid > 0.985 && drowned > 33) {
      drowned = 0;
      mind.winters++;
      if (mind.places > 8) mind.places = 0;
      mind.seen *= 0.6;
      world.freeze();
      Object.assign(eye, { x: 0, z: -2.4, vx: 0, vz: 0 });
      keep(mind);
      frame = 0;
    }
    const power = world.power;
    world.live(dt, eye, gaze, looked, hit, shut);
    if (power > 0 !== world.power > 0) sound?.relay(world.power > 0);
    document.body.classList.toggle('shut', lid > 0.6 || drowned > 0);
    for (const fall of world.falls.splice(0)) sound?.fall(fall.size, fall.room === world.here ? 1 : 0.35);
    if (frame % 600 === 0) keep(mind);

    // Whatever the eye rests on begins to grow.
    if (looked === null && steady > 0.7 && !shut && hit.what === 'wall' && hit.far < 7 && !(hit.room.shape === 5 && hit.y < 0.6)) world.touch(hit.room, hit, dt);

    // Walking
    const on = (...codes: string[]): number => (codes.some((code) => held.has(code)) ? 1 : 0);
    let ahead = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + eye.push;
    let across = on('KeyD') - on('KeyA');
    for (const f of fingers.values())
      if (f.walks) {
        ahead += clamp((f.y0 - f.y) / 55, -1, 1);
        across += clamp((f.x - f.x0) / 55, -1, 1);
      }
    eye.push *= Math.exp(-dt * 3);
    const pace = (1.55 * (on('ShiftLeft', 'ShiftRight') ? 1.6 : 1) * (shut ? 0 : 1) * (1 - 0.45 * clamp(world.water - world.here.base))) / Math.max(1, Math.hypot(ahead, across));
    const grip = 1 - Math.exp(-dt * 9);
    eye.vx += ((-Math.sin(eye.yaw) * ahead + Math.cos(eye.yaw) * across) * pace - eye.vx) * grip;
    eye.vz += ((Math.cos(eye.yaw) * ahead + Math.sin(eye.yaw) * across) * pace - eye.vz) * grip;
    const was = { x: eye.x, z: eye.z };
    const way: Way | null = world.move(eye, eye.vx * dt, eye.vz * dt);
    if (way) {
      // The same step, in the space of the other room
      const a = (way.turn * Math.PI) / 2;
      const turnOf = (v: number[]): number[] => {
        const [x, z] = go({ turn: way.turn, x: 0, z: 0 }, v[0] ?? 0, v[2] ?? 0);
        return [x, v[1] ?? 0, z];
      };
      eye.turn += a;
      eye.yaw += a;
      [eye.vx, eye.vz] = go({ turn: way.turn, x: 0, z: 0 }, eye.vx, eye.vz);
      const [cx, cz] = go(way, before.cam[0] ?? 0, before.cam[2] ?? 0);
      before = { cam: [cx, before.cam[1] ?? 0, cz], look: [0, 3, 6].flatMap((i) => turnOf(before.look.slice(i, i + 3))) };
      for (const v of [forward, right, up]) Object.assign(v, turnOf(v));
      [was.x, was.z] = go(way, was.x, was.z);
      entry = { x: eye.x, z: eye.z, at: clock };
      world.look(eye, forward, Math.atan((0.5 * wide) / zoom) + 0.12);
    }
    const steps = Math.floor(eye.walked / 0.72);
    eye.walked += Math.hypot(eye.x - was.x, eye.z - was.z);
    if (Math.floor(eye.walked / 0.72) > steps) {
      const { here } = world;
      const deep = world.levelIn(here) - floor;
      const on: Ground = deep > 0.02 ? 'water' : here.shape === 5 ? 'snow' : here.skin === 1 || here.skin === 5 || here.kind === 'ice' ? 'stone' : 'wood';
      world.tread(eye, eye.yaw, steps % 2 ? 1 : -1);
      sound?.step(on, clamp(deep), steps % 2 ? 1 : -1);
    }
    guide.toggle(eye.walked < 0.8 && clock > 2.5 && lid < 0.5 && drowned === 0);

    floor += (world.ground(eye) - floor) * (1 - Math.exp(-dt * 9));
    const wet = world.water - world.here.base;
    eye.y = floor + 1.6 + Math.cos((eye.walked / 0.72) * Math.PI * 2) * -0.013 * calm + (wet > 1.6 ? Math.sin(clock * 0.5) * 0.04 : 0);

    passing -= dt;
    if (passing < -7) passing = 24 + Math.random() * 50;
    const near = clamp(1 - thing.far / 4) * (0.5 + 0.5 * clamp(1.5 - thing.angle));
    const under = eye.y < world.levelIn(world.here);
    // What is heard and was not done
    const going = Math.hypot(eye.vx, eye.vz) > 0.5;
    strode = going ? strode + dt : strode > 0 ? -strode : 0;
    if (strode < -2.5 && mind.dread > 0.35 && clock > quiet && !under && Math.random() < mind.dread) {
      sound?.after();
      quiet = clock + 25 + Math.random() * 40;
    }
    if (clock > other) {
      other = clock + 30 + Math.random() * 50;
      if (world.crossed > 1 && !under && drowned === 0) sound?.elsewhere(mind);
    }
    // What is heard of the rooms: this one, and less of the next
    let [rain, hiss] = [0, 0];
    for (const s of world.sights) {
      const part = [1, 0.35, 0.1][s.depth] ?? 0;
      if (s.room.weather === 2) rain = Math.max(rain, part);
      if (s.room.lamp.tv && s.room.lamp.w > 0) hiss = Math.max(hiss, part);
    }
    const { here } = world;
    const hollow = here.shape === 5 ? 0.05 : clamp((here.w * here.d * here.h) / 75, 0.12, 1) * (here.skin === 1 || here.skin === 5 ? 1.2 : 0.85);
    // How near the lit house is, and on which side
    const [hx, hz] = [here.x - eye.x, here.z - eye.z];
    const home = here.what === 1 && here.figure < 0.5 ? clamp(1.5 - Math.hypot(hx, hz) / (here.kind === 'dacha' ? 5 : 3)) * clamp(here.lights) * clamp(here.form * 2) * (here.ice ? 0.4 : 1) : 0;
    const side = clamp(hx * right[0] + hz * right[2], -1, 1) * 0.7;
    sound?.hear({ size: hollow, home, side, power: world.power, rain, hiss, thaw: world.thaw, near, under, shut, stare, mind });

    // Drawing
    if (!now || !then || !mixed || !seen || !seen0 || !known || !known0 || !spare || !rays) return;
    const { data, spots, spotIn } = world.pack();
    const [sky, , around] = season(world.thaw);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, facts);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLUMNS, SLOTS, gl.RGBA, gl.FLOAT, data);
    gl.bindTexture(gl.TEXTURE_3D, frozen);
    world.sights.forEach(({ room: { ice } }, i) => {
      const has = drawn[i];
      if (!ice || !has || (has.ice === ice && has.version === ice.version)) return;
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, i * GZ, GX, GY, GZ, gl.RED, gl.FLOAT, ice.far);
      Object.assign(has, { ice, version: ice.version });
    });
    gl.bindTexture(gl.TEXTURE_2D, trodden);
    world.sights.forEach(({ room: { snow } }, i) => {
      const has = walked[i];
      if (!has || (has.snow === snow && has.version === (snow?.version ?? 0))) return;
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i * TROD, TROD, TROD, gl.RED, gl.UNSIGNED_BYTE, snow?.map ?? untouched);
      Object.assign(has, { snow, version: snow?.version ?? 0 });
    });
    gl.viewport(0, 0, now.width, now.height);
    const [width, height] = [now.width, now.height];
    const part = [[0, 0], [1, 1], [2, 0], [0, 1], [1, 0], [2, 1]][frame % 6] as [number, number];
    const cast = (by: typeof place, into: Target): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.buffer);
      gl.viewport(0, 0, into.width, into.height);
      by.use();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, grainOf);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_3D, frozen);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, facts);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, trodden);
      gl.uniform1i(by.at('uTrod'), 6);
      const [gx, gz, facing] = world.here.ghost ?? [0, 0, null];
      gl.uniform4f(by.at('uGhost'), gx, gz, facing === null ? 0 : -Math.sin(facing), facing === null ? 0 : Math.cos(facing));
      gl.uniform1i(by.at('uNoise'), 0);
      gl.uniform2f(by.at('uRes'), width, height);
      const one = (name: string, v: number): void => gl.uniform1f(by.at(name), v);
      one('uTime', clock);
      one('uFrame', frame % 1024);
      one('uZoom', zoom);
      one('uThaw', world.thaw);
      one('uWater', world.water);
      one('uPass', passing < 0 ? -2.4 - passing * 0.7 : 9);
      gl.uniform3f(by.at('uCam'), eye.x, eye.y, eye.z);
      gl.uniformMatrix3fv(by.at('uLook'), false, [...right, ...up, ...forward]);
      gl.uniform3fv(by.at('uSky'), sky);
      gl.uniform3fv(by.at('uNear'), around);
      gl.uniform4fv(by.at('uSpot'), spots);
      gl.uniform1fv(by.at('uSpotIn'), spotIn);
      gl.uniform1i(by.at('uIce'), 4);
      gl.uniform1i(by.at('uData'), 5);
      one('uLean', lean);
      one('uLoose', clamp((world.water - world.here.base - 1.5) / 1.4) ** 2);
      gl.uniform2i(by.at('uPart'), ...part);
      gl.uniform1i(by.at('uBounces'), 2);
      gl.uniform1i(by.at('uDeep'), 1);
      gl.uniform1i(by.at('uSkin'), 2);
      gl.uniform1i(by.at('uOwn'), 3);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    for (let i = 1; i < 4; i++) { // not to read what is being drawn
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    cast(place, seen);
    seen.textures.slice(0, 3).forEach((texture, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    cast(walk, rays);
    gl.viewport(0, 0, width, height);
    const look3 = [...right, ...up, ...forward];
    const [res, cam] = [[now.width, now.height], [eye.x, eye.y, eye.z]];
    type Pass = typeof place;
    const pass = (by: Pass, into: Target, from: Record<string, WebGLTexture | undefined>, step = 0): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.buffer);
      by.use();
      Object.entries(from).forEach(([name, texture], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, texture ?? null);
        gl.uniform1i(by.at(name), i);
      });
      gl.uniform2fv(by.at('uRes'), res);
      gl.uniform1f(by.at('uZoom'), zoom);
      gl.uniform1f(by.at('uStep'), step);
      gl.uniform2i(by.at('uPart'), ...part);
      gl.uniform3fv(by.at('uCam'), cam);
      gl.uniform3fv(by.at('uCam0'), before.cam);
      gl.uniformMatrix3fv(by.at('uLook'), false, look3);
      gl.uniformMatrix3fv(by.at('uLook0'), false, before.look);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(recall, known, { uNow: rays.texture, uThen: known0.texture, uOld: seen0.texture, uDeep: seen.texture });
    const found = { uDeep: seen.textures[0], uSkin: seen.textures[1], uOwn: seen.textures[2] };
    let [light, other_] = [known, spare];
    for (const step of [1, 2, 4, 8, 16, 32, 3]) {
      const into = other_;
      pass(spread, into, { uNow: light.texture, ...found }, step);
      [light, other_] = [into, light === known ? now : light];
    }
    // The same for what is seen in water, in the two targets that are free now
    let onIt = seen.textures[0];
    const free = { uDeep: seen.textures[0], uThere: seen.textures[3] };
    for (const [step, into] of [[1, now], [2, mixed], [4, now], [7, mixed]] as const) {
      pass(soothe, into, { uNow: onIt, ...free }, step);
      onIt = into.texture;
    }
    pass(whole, now, { uNow: light.texture, ...found, uThere: seen.textures[3], uOnIt: onIt }); // an odd number of steps: it ended in the spare one
    [seen, seen0, known, known0] = [seen0, seen, known0, known];

    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mixed.buffer);
    rest.use();
    gl.bindTexture(gl.TEXTURE_2D, now.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, then.texture);
    gl.uniform1i(rest.at('uNow'), 0);
    gl.uniform1i(rest.at('uThen'), 1);
    gl.uniform2f(rest.at('uRes'), now.width, now.height);
    gl.uniform1f(rest.at('uKeep'), 0.88);
    gl.uniform1f(rest.at('uZoom'), zoom);
    gl.uniform3f(rest.at('uCam'), eye.x, eye.y, eye.z);
    gl.uniform3fv(rest.at('uCam0'), before.cam);
    gl.uniformMatrix3fv(rest.at('uLook'), false, look3);
    gl.uniformMatrix3fv(rest.at('uLook0'), false, before.look);
    before = { cam: [eye.x, eye.y, eye.z], look: look3 };
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [then, mixed] = [mixed, then];

    // The eye
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, then.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.viewport(0, 0, 1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pupil.buffer);
    widen.use();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pupil0.texture);
    gl.uniform1i(widen.at('uNow'), 0);
    gl.uniform1i(widen.at('uThen'), 1);
    gl.uniform1f(widen.at('uRate'), 1 - Math.exp(-dt * 0.7));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [pupil, pupil0] = [pupil0, pupil];

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    show.use();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pupil0.texture);
    gl.uniform1i(show.at('uEye'), 1);
    gl.uniform1i(show.at('uPic'), 0);
    gl.uniform2f(show.at('uRes'), canvas.width, canvas.height);
    gl.uniform2f(show.at('uGaze'), 0.5, 0.5);
    gl.uniform1f(show.at('uTime'), clock);
    gl.uniform1f(show.at('uSeen'), mind.seen);
    gl.uniform1f(show.at('uLid'), clamp(lid));
    gl.uniform1f(show.at('uColour'), clamp(0.3 + world.thaw * 1.5 + mind.winters * 0.1, 0, 0.8));
    gl.uniform1f(show.at('uUnder'), under ? 1 : 0);
    gl.uniform1f(show.at('uStare'), stare);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  requestAnimationFrame(draw);
};

// One picture of it, where it cannot be had: see style.css
const still = (): void => {
  app.replaceChildren();
  app.classList.add('still');
};
// How often it has been lost to begin again, which should not go on for ever
const lost = (): number => {
  try {
    const n = Number(sessionStorage.getItem('seasonal-thing-lost') ?? 0) + 1;
    sessionStorage.setItem('seasonal-thing-lost', String(n));
    return n;
  } catch {
    return 9;
  }
};
canvas.addEventListener('webglcontextlost', () => {
  if (lost() > 2) return still();
  try {
    sessionStorage.setItem(YEAR, String(year));
  } catch {}
  location.reload();
});
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
if (gl && (gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')))
  start(gl).catch((error: unknown) => {
    console.error(error);
    if (!gl.isContextLost()) still();
  });
else still();
