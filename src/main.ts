import { drop, noise, program, target, type Target } from './gl';
import { clamp, dwell, keep, remember } from './mind';
import { CELLS, print, gather, join, paths, scene, share, settle, vertex } from './shader';
import { hint } from './hint';
import { Sound } from './sound';
import { L, World, type Room } from './world';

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
  const walk = program(gl, vertex, paths);
  const rest = program(gl, vertex, settle);
  const recall = program(gl, vertex, gather);
  const spread = program(gl, vertex, share);
  const whole = program(gl, vertex, join);
  const show = program(gl, vertex, print);
  gl.bindVertexArray(gl.createVertexArray());
  const grainOf = noise(gl);

  const mind = remember();
  const world = new World(mind, mind.visits === 0);
  mind.visits++;
  keep(mind);
  if (import.meta.env.DEV) Object.assign(window, { place: { mind, world, eye: () => eye, scale: () => scale } });

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.35 : 1;
  // turn and tilt are where one means to look; yaw and pitch follow at once, but not abruptly.
  const eye = { x: 0, y: 1.6, z: 0.4, yaw: 0, pitch: 0, turn: innerWidth < innerHeight ? 0.42 : 0, tilt: -0.03, vx: 0, vz: 0, push: 0, walked: 0 };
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
    if (document.hidden) return;
    // It went on without you.
    lid = 1;
    world.slip(Math.floor(eye.z / L));
    world.slip(Math.floor(eye.z / L) + 1);
  });

  let scale = Math.min(1, 960 / (innerWidth * Math.min(devicePixelRatio, 2)));
  let now: Target | null = null;
  let then: Target | null = null;
  let mixed: Target | null = null;
  let [seen, seen0, known, known0, spare, rays]: (Target | null)[] = []; // what the rays found, now and before; its light
  const size = (): void => {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    for (const t of [now, then, mixed, seen, seen0, known, known0, spare, rays]) if (t) drop(gl, t);
    const [w, h] = [Math.max(16, Math.round(canvas.width * scale)), Math.max(16, Math.round(canvas.height * scale))];
    now = target(gl, w, h);
    then = target(gl, w, h);
    mixed = target(gl, w, h);
    seen = target(gl, w, h, 3);
    seen0 = target(gl, w, h, 3);
    known = target(gl, w, h);
    known0 = target(gl, w, h);
    spare = target(gl, w, h);
    rays = target(gl, Math.ceil(w / 3), Math.ceil(h / 2));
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
  let floor = 0; // where the bend had the floor, a moment ago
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
    // A slower machine gets a softer picture, not a slower one.
    slow = real > 0.03 && real < 0.5 ? slow + 1 : Math.max(0, slow - 0.5);
    if (clock < 1.5) slow = 0;
    if (slow > 24 && scale > 0.22) {
      scale *= 0.8;
      slow = 0;
      size();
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
    for (const id of [here, here + Math.sign(gaze[2])]) {
      const { angle, far } = toThing(world.room(id));
      if (looked === null && angle < Math.atan(0.75 / far) + (id === here ? 0.09 : 0.02) && visible(world.room(id)) && world.room(id).what !== 5) looked = id;
    }

    lean += (clamp((-swing / dt) * 0.12, -0.17, 0.17) - lean) * (1 - Math.exp(-dt * 0.55));

    // Eyes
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
    const behind = Math.cos(eye.yaw) < -0.2;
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
      const { wide: W, high: H } = world.room(here);
      const reach = Math.min(
        gaze[0] !== 0 ? (Math.sign(gaze[0]) * W - x) / gaze[0] : 99,
        gaze[1] > 0 ? (H - eye.y) / gaze[1] : eye.y / Math.max(-gaze[1], 1e-4),
        gaze[2] > 0 ? ((here + 1) * L - 0.16 - eye.z) / gaze[2] : (here * L + 0.16 - eye.z) / Math.min(gaze[2], -1e-4),
      );
      const at = { x: x + gaze[0] * reach, y: eye.y + gaze[1] * reach, z: eye.z + gaze[2] * reach };
      const door = Math.abs(at.x) < 0.68 && at.y < 2.28 && Math.abs(at.z - Math.round(at.z / L) * L) < 0.3;
      if (reach > 0 && !door) world.touch(at, dt);
    }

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
    const pace = (1.55 * (on('ShiftLeft', 'ShiftRight') ? 1.6 : 1) * (shut ? 0 : 1) * (1 - 0.45 * clamp(world.water))) / Math.max(1, Math.hypot(ahead, across));
    const grip = 1 - Math.exp(-dt * 9);
    eye.vx += ((-Math.sin(eye.yaw) * ahead + Math.cos(eye.yaw) * across) * pace - eye.vx) * grip;
    eye.vz += ((Math.cos(eye.yaw) * ahead + Math.sin(eye.yaw) * across) * pace - eye.vz) * grip;
    // The floor moves too, when the rooms bend
    eye.x += world.bend(eye.z) - floor;
    const next = world.stand(eye, { x: eye.x + eye.vx * dt, z: eye.z + eye.vz * dt });
    eye.walked += Math.hypot(next.x - eye.x, next.z - eye.z);
    Object.assign(eye, next);
    floor = world.bend(eye.z);
    guide.toggle(eye.walked < 0.8 && clock > 2.5);

    eye.y = 1.6 + Math.sin(eye.walked * 4.4) * 0.02 * calm + (world.water > 1.6 ? Math.sin(clock * 0.5) * 0.04 : 0);

    passing -= dt;
    if (passing < -7) passing = 24 + Math.random() * 50;
    const { angle, far } = toThing(world.room(here));
    const near = clamp(1 - far / 4) * (0.5 + 0.5 * clamp(1.5 - angle));
    const under = eye.y < world.water;
    sound?.hear({ thaw: world.thaw, near, under, shut, stare, mind });

    // Drawing
    if (!now || !then || !mixed || !seen || !seen0 || !known || !known0 || !spare || !rays) return;
    const base = here - 3;
    const { a: ra, b: rb, c: rc, spots, other, many, size: sizes, what } = world.pack(base);
    const [sky, distant, around] = season(world.thaw);
    gl.viewport(0, 0, now.width, now.height);
    const [width, height] = [now.width, now.height];
    const part = [[0, 0], [1, 1], [2, 0], [0, 1], [1, 0], [2, 1]][frame % 6] as [number, number];
    const cast = (by: typeof place, into: Target): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.buffer);
      gl.viewport(0, 0, into.width, into.height);
      by.use();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, grainOf);
      gl.uniform1i(by.at('uNoise'), 0);
      gl.uniform2f(by.at('uRes'), width, height);
      const one = (name: string, v: number): void => gl.uniform1f(by.at(name), v);
      one('uTime', clock);
      one('uFrame', frame % 1024);
      one('uZoom', zoom);
      one('uThaw', world.thaw);
      one('uWater', world.water);
      one('uBend', world.crooked);
      one('uPass', passing < 0 ? -2.4 - passing * 0.7 : 9);
      gl.uniform3f(by.at('uCam'), eye.x, eye.y, eye.z);
      gl.uniformMatrix3fv(by.at('uLook'), false, [...right, ...up, ...forward]);
      gl.uniform3fv(by.at('uSky'), sky);
      gl.uniform3fv(by.at('uFar'), distant);
      gl.uniform3fv(by.at('uNear'), around);
      gl.uniform1i(by.at('uBase'), base);
      gl.uniform4fv(by.at('uA'), ra);
      gl.uniform4fv(by.at('uB'), rb);
      gl.uniform4fv(by.at('uC'), rc);
      gl.uniform4fv(by.at('uSpot'), spots);
      gl.uniform1fv(by.at('uOther'), other);
      gl.uniform1fv(by.at('uMany'), many);
      gl.uniform2fv(by.at('uSize'), sizes);
      gl.uniform1fv(by.at('uWhat'), what);
      one('uLean', lean);
      one('uLoose', clamp((world.water - 1.5) / 1.4) ** 2);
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
    seen.textures.forEach((texture, i) => {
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
    pass(whole, now, { uNow: light.texture, ...found }); // an odd number of steps: it ended in the spare one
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

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, then.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    show.use();
    gl.uniform1i(show.at('uPic'), 0);
    gl.uniform2f(show.at('uRes'), canvas.width, canvas.height);
    gl.uniform2f(show.at('uGaze'), 0.5, 0.5);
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
if (gl && (gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'))) start(gl);
else app.classList.add('still'); // no WebGL2: one picture of it, see style.css
canvas.addEventListener('webglcontextlost', () => location.reload());
