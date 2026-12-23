import { drop, noise, program, target, type Target } from './gl';
import { clamp, dwell, keep, remember } from './mind';
import { CELLS, print, scene, settle, vertex } from './shader';
import { Sound } from './sound';
import { H, L, W, World, type Room } from './world';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');
const canvas = document.createElement('canvas');

type Vec = [number, number, number];
type Key = [number, Vec, Vec, Vec];

// The season outside: light of the window, of the far end, of nowhere.
const seasons: Key[] = [
  [0, [0.5, 0.72, 0.95], [0.085, 0.12, 0.15], [0.03, 0.042, 0.055]],
  [0.2, [0.8, 0.82, 0.78], [0.16, 0.16, 0.14], [0.034, 0.038, 0.042]],
  [0.42, [1.25, 0.88, 0.42], [0.26, 0.17, 0.075], [0.036, 0.034, 0.028]],
  [0.6, [0.75, 0.88, 0.32], [0.12, 0.16, 0.06], [0.024, 0.034, 0.022]],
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

const start = (gl: WebGL2RenderingContext): void => {
  app.append(canvas);
  const place = program(gl, vertex, scene);
  const rest = program(gl, vertex, settle);
  const show = program(gl, vertex, print);
  gl.bindVertexArray(gl.createVertexArray());
  const grainOf = noise(gl);

  const mind = remember();
  const world = new World(mind);
  if (import.meta.env.DEV) Object.assign(window, { place: { mind, world, eye: () => eye } });

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.35 : 1;
  const eye = { x: 0, y: 1.6, z: 0.3, yaw: 0, pitch: -0.02, turn: innerWidth < innerHeight ? 0.42 : 0, push: 0 };
  // Where the pointer is, from -1 to 1
  const point = { x: 0, y: 0, down: false, touch: false, moved: 0, since: 0 };
  const held = new Set<string>();
  let lid = 1;
  let sound: Sound | null = null;

  const wake = (): void => {
    sound ??= new Sound();
  };
  const aim = (e: PointerEvent): void => {
    point.x = (e.clientX / innerWidth) * 2 - 1;
    point.y = 1 - (e.clientY / innerHeight) * 2;
  };
  canvas.addEventListener('pointerdown', (e) => {
    wake();
    canvas.setPointerCapture(e.pointerId);
    Object.assign(point, { down: true, touch: e.pointerType === 'touch', moved: 0, since: performance.now() });
    if (point.touch) aim(e);
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      if (!point.down) return;
      point.touch = true;
      const [x, y] = [point.x, point.y];
      aim(e);
      point.moved += Math.hypot(point.x - x, point.y - y);
      eye.turn += (point.x - x) * 0.9; // the room is dragged, not the head
      eye.pitch = clamp(eye.pitch - (point.y - y) * 0.7, -0.9, 0.8);
    } else {
      point.touch = false;
      aim(e);
    }
  });
  const lift = (): void => void (point.down = false);
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  addEventListener('blur', () => (lift(), held.clear()));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('wheel', (e) => void (eye.push = clamp(eye.push - e.deltaY * 0.0012, -0.7, 0.7)), { passive: true });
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
    if (document.hidden) return;
    // It went on without you.
    lid = 1;
    world.slip(Math.floor(eye.z / L));
    world.slip(Math.floor(eye.z / L) + 1);
  });

  let scale = Math.min(1, 1150 / (innerWidth * Math.min(devicePixelRatio, 2)));
  let now: Target | null = null;
  let then: Target | null = null;
  let mixed: Target | null = null;
  const size = (): void => {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    for (const t of [now, then, mixed]) if (t) drop(gl, t);
    const [w, h] = [Math.max(16, Math.round(canvas.width * scale)), Math.max(16, Math.round(canvas.height * scale))];
    now = target(gl, w, h);
    then = target(gl, w, h);
    mixed = target(gl, w, h);
  };
  size();
  addEventListener('resize', size);

  let last = performance.now();
  let slow = 0;
  let frame = 0;
  let clock = 0;
  let steady = 0;
  let stare = 0;
  let wasOn: number | null = null;
  let onFor = 0;
  let blink = 0; // seconds left of a blink
  let nextBlink = 11;
  let slipped = false;
  let shutFor = 0;
  let drowned = 0;
  let passing = 40;
  let old: Vec = [0, 0, 1];
  let speed = 0;
  let wasDown = false;
  let lean = 0;

  const draw = (stamp: number): void => {
    requestAnimationFrame(draw);
    const real = (stamp - last) / 1000;
    const dt = clamp(real, 0.001, 0.1);
    last = stamp;
    clock += dt;
    frame++;
    // A slower machine gets a softer picture, not a slower one.
    slow = real > 0.03 && real < 0.5 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 24 && scale > 0.22) {
      scale *= 0.8;
      slow = 0;
      size();
    }

    // Looking
    const mouse = !point.touch;
    const edge = (v: number): number => Math.sign(v) * Math.max(0, Math.abs(v) - 0.5) ** 1.5;
    if (mouse) eye.turn -= edge(point.x) * dt * 2.1 * calm;
    // Left alone in front of a wall, one is slowly turned back towards the doors.
    if (!point.down && steady > 9 && wasOn === null) eye.turn += (Math.round(eye.turn / Math.PI) * Math.PI - eye.turn) * dt * 0.06;
    if (held.has('ArrowLeft') || held.has('KeyA')) eye.turn += dt * 0.8;
    if (held.has('ArrowRight') || held.has('KeyD')) eye.turn -= dt * 0.8;
    const ease = 1 - Math.exp(-dt * 2.6);
    const tangent = Math.atan((world.bend(eye.z + 0.6) - world.bend(eye.z - 0.6)) / 1.2);
    const yaw = eye.turn - (mouse ? point.x * 0.42 : 0) - tangent * Math.cos(eye.turn);
    eye.yaw += (yaw - eye.yaw) * ease;
    if (mouse) eye.pitch += (point.y * 0.5 - 0.03 - eye.pitch) * ease;
    const sway = calm * 0.008;
    const a = eye.yaw + Math.sin(clock * 0.31) * sway;
    const b = eye.pitch + Math.sin(clock * 0.47 + 1) * sway;
    const forward: Vec = [-Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    const right: Vec = [Math.cos(a), 0, Math.sin(a)];
    const up: Vec = [Math.sin(a) * Math.sin(b), Math.cos(b), -Math.cos(a) * Math.sin(b)];
    const wide = innerWidth / innerHeight;
    const zoom = wide < 1 ? 0.95 : 1.02;
    const gx = mouse || point.down ? point.x : 0;
    const gy = mouse || point.down ? point.y : 0;
    const raw = [0, 1, 2].map((i) => (right[i] ?? 0) * gx * wide * 0.5 + (up[i] ?? 0) * gy * 0.5 + (forward[i] ?? 0) * zoom) as Vec;
    const length = Math.hypot(...raw);
    const gaze = raw.map((v) => v / length) as Vec;
    const turned = Math.acos(clamp(gaze[0] * old[0] + gaze[1] * old[1] + gaze[2] * old[2], -1, 1));
    const jumped = point.touch && point.down !== wasDown; // a finger lands anywhere: that is not a glance
    wasDown = point.down;
    old = gaze;
    speed += ((jumped ? speed : turned / dt) - speed) * (1 - Math.exp(-dt * 4));
    steady = speed < 0.12 ? steady + dt : 0;

    const toThing = (room: Room): { angle: number; far: number } => {
      const mid = (room.id + 0.5) * L;
      const v = [room.x + world.bend(mid + room.z) - eye.x, 1.05 - eye.y, mid + room.z - eye.z] as const;
      const far = Math.hypot(...v);
      return { angle: Math.acos(clamp((v[0] * gaze[0] + v[1] * gaze[1] * 0.4 + v[2] * gaze[2]) / far, -1, 1)), far };
    };
    const here = Math.floor(eye.z / L);
    // Another room is only seen through its doors.
    const visible = (room: Room): boolean => {
      if (room.id === here) return true;
      const door = (room.id > here ? here + 1 : here) * L;
      const z = (room.id + 0.5) * L + room.z;
      const t = (door - eye.z) / (z - eye.z);
      const x = eye.x + (room.x + world.bend(z) - eye.x) * t - world.bend(door);
      return Math.abs(x) < 0.68 + 0.7 * t;
    };
    let looked: number | null = null;
    let rapt = false; // near enough to it to stay
    for (const id of [here, here + Math.sign(gaze[2])]) {
      const { angle, far } = toThing(world.room(id));
      if (looked === null && angle < Math.atan(0.75 / far) + (id === here ? 0.09 : 0.02) && visible(world.room(id))) {
        looked = id;
        rapt = far < 2.7;
      }
    }

    lean += (clamp(gx, -1, 1) * 0.16 - lean) * (1 - Math.exp(-dt * 0.55));

    // Eyes
    const long = point.touch && point.down && point.moved < 0.04 && stamp - point.since > 450;
    const shut = (point.down && !point.touch) || long || held.has('Space');
    onFor = looked !== null && looked === wasOn ? onFor + dt : 0;
    if (onFor > nextBlink && blink <= 0) {
      blink = 0.34;
      slipped = false;
      onFor = 0;
      nextBlink = 7 + Math.random() * 9;
    }
    blink -= dt;
    const ending = drowned > 26;
    const goal = shut || blink > 0.12 || ending ? 1 : 0;
    lid += (goal - lid) * (1 - Math.exp(-dt * (blink > 0 ? 26 : ending ? 0.8 : goal ? 7 : frame < 400 ? 0.7 : 2.4)));
    if (blink > 0 && lid > 0.9 && !slipped) {
      slipped = true;
      world.slip(here);
      if (looked !== null && looked !== here) world.slip(looked);
    }
    if (shut) {
      shutFor += dt;
    } else {
      if (shutFor > 1.2) {
        world.slip(here);
        world.slip(here + 1);
        sound?.shift();
      }
      shutFor = 0;
    }

    // Being
    const behind = Math.cos(eye.yaw + tangent) < -0.2;
    dwell(mind, { dt, speed, on: looked !== null, flinch: wasOn !== null && looked === null && speed > 1.3, behind, shut, steady });
    wasOn = looked;
    const still = clamp((steady - 1) / 6);
    stare += ((looked !== null || steady > 6 ? still * mind.seen : 0) - stare) * (1 - Math.exp(-dt * (speed > 0.4 ? 3 : 0.25)));
    world.thaw = clamp(world.thaw + (dt / 300) * (shut ? 3 : looked !== null ? 1.5 : 1));
    if (world.thaw >= 1) drowned += dt;
    if (ending && lid > 0.985 && drowned > 33) {
      drowned = 0;
      mind.winters++;
      mind.seen *= 0.6;
      world.freeze();
      keep(mind);
      frame = 0;
    }
    world.live(dt, eye, looked, (room) => toThing(room).angle < 0.9 && visible(room), shut);
    if (frame % 600 === 0) keep(mind);

    // Whatever the eye rests on begins to grow.
    if (looked === null && steady > 0.7 && !shut) {
      const x = eye.x - world.bend(eye.z);
      const reach = Math.min(
        gaze[0] !== 0 ? (Math.sign(gaze[0]) * W - x) / gaze[0] : 99,
        gaze[1] > 0 ? (H - eye.y) / gaze[1] : eye.y / Math.max(-gaze[1], 1e-4),
        gaze[2] > 0 ? ((here + 1) * L - 0.16 - eye.z) / gaze[2] : (here * L + 0.16 - eye.z) / Math.min(gaze[2], -1e-4),
      );
      const at = { x: x + gaze[0] * reach, y: eye.y + gaze[1] * reach, z: eye.z + gaze[2] * reach };
      const door = Math.abs(at.x) < 0.68 && at.y < 2.28 && Math.abs(at.z - Math.round(at.z / L) * L) < 0.3;
      if (reach > 0 && !door) world.touch(at, dt);
    }

    // Walking is looking ahead.
    const ahead = Math.cos(eye.yaw + tangent);
    let pace = 0.4 * Math.sign(ahead) * clamp((Math.abs(gaze[2]) - 0.8) / 0.18) * (rapt ? 0 : looked !== null ? 0.5 : 1);
    pace *= clamp((clock - 9) / 6); // at first, only look
    if (held.has('ArrowUp') || held.has('KeyW')) pace = 0.75 * Math.sign(ahead);
    if (held.has('ArrowDown') || held.has('KeyS')) pace = -0.6 * Math.sign(ahead);
    pace = (pace + eye.push * Math.sign(ahead)) * (shut ? 0 : 1) * (1 - 0.45 * clamp(world.water));
    eye.push *= Math.exp(-dt * 1.5);
    eye.z += pace * dt;
    const room = world.room(Math.floor(eye.z / L));
    const local = eye.z - (room.id + 0.5) * L;
    const aside = -Math.sign(room.x) * 0.5 * clamp((3 - Math.abs(local)) / 1.4);
    eye.x += (aside + world.bend(eye.z) - eye.x) * (1 - Math.exp(-dt * 1.4));
    eye.y = 1.6 + Math.sin(eye.z * 4.2) * 0.018 * calm + (world.water > 1.6 ? Math.sin(clock * 0.5) * 0.04 : 0);

    passing -= dt;
    if (passing < -7) passing = 24 + Math.random() * 50;
    const { angle, far } = toThing(world.room(here));
    const near = clamp(1 - far / 4) * (0.5 + 0.5 * clamp(1.5 - angle));
    const under = eye.y < world.water;
    sound?.hear({ thaw: world.thaw, near, under, shut, stare, mind });

    // Drawing
    if (!now || !then || !mixed) return;
    const base = here - 3;
    const { a: ra, b: rb, c: rc, spots, other, many } = world.pack(base);
    const [sky, distant, around] = season(world.thaw);
    gl.viewport(0, 0, now.width, now.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, now.buffer);
    place.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, grainOf);
    gl.uniform1i(place.at('uNoise'), 0);
    gl.uniform2f(place.at('uRes'), now.width, now.height);
    const one = (name: string, v: number): void => gl.uniform1f(place.at(name), v);
    one('uTime', clock);
    one('uFrame', frame % 1024);
    one('uZoom', zoom);
    one('uThaw', world.thaw);
    one('uWater', world.water);
    one('uBend', world.crooked);
    one('uPass', passing < 0 ? -2.4 - passing * 0.7 : 9);
    gl.uniform3f(place.at('uCam'), eye.x, eye.y, eye.z);
    gl.uniformMatrix3fv(place.at('uLook'), false, [...right, ...up, ...forward]);
    gl.uniform3fv(place.at('uSky'), sky);
    gl.uniform3fv(place.at('uFar'), distant);
    gl.uniform3fv(place.at('uNear'), around);
    gl.uniform1i(place.at('uBase'), base);
    gl.uniform4fv(place.at('uA'), ra);
    gl.uniform4fv(place.at('uB'), rb);
    gl.uniform4fv(place.at('uC'), rc);
    gl.uniform4fv(place.at('uSpot'), spots);
    gl.uniform1fv(place.at('uOther'), other);
    gl.uniform1fv(place.at('uMany'), many);
    one('uLean', lean);
    one('uLoose', clamp((world.water - 1.5) / 1.4) ** 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, mixed.buffer);
    rest.use();
    gl.bindTexture(gl.TEXTURE_2D, now.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, then.texture);
    gl.uniform1i(rest.at('uNow'), 0);
    gl.uniform1i(rest.at('uThen'), 1);
    gl.uniform2f(rest.at('uRes'), now.width, now.height);
    gl.uniform1f(rest.at('uKeep'), 0.86 - clamp(speed * 0.5, 0, 0.35));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [then, mixed] = [mixed, then];

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, then.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    show.use();
    gl.uniform1i(show.at('uPic'), 0);
    gl.uniform2f(show.at('uRes'), canvas.width, canvas.height);
    gl.uniform2f(show.at('uGaze'), gx * 0.5 + 0.5, gy * 0.5 + 0.5);
    gl.uniform1f(show.at('uTime'), clock);
    gl.uniform1f(show.at('uSeen'), mind.seen);
    gl.uniform1f(show.at('uLid'), clamp(lid));
    gl.uniform1f(show.at('uColour'), clamp(0.3 + world.thaw * 2.2 + mind.winters * 0.1));
    gl.uniform1f(show.at('uUnder'), under ? 1 : 0);
    gl.uniform1f(show.at('uStare'), stare);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  requestAnimationFrame(draw);
};

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
if (gl) start(gl);
else app.classList.add('still'); // no WebGL2: one picture of it, see style.css
canvas.addEventListener('webglcontextlost', () => location.reload());
