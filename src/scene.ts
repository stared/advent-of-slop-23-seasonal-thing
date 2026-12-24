// The rooms, and the light in them. A room knows only itself; a ray that goes through a door goes on in the next room,
// in the space of that room, so that nothing has to add up.
import { GX, GY, GZ } from './ice';
import { TROD } from './snow';

export const SLOTS = 10; // rooms the picture can hold at once
export const COLUMNS = 20; // what is said of each, four numbers at a time
export const SPOTS = 10;

const seen = (light: boolean): string => `#version 300 es
${light ? '#define LIGHT' : ''}
precision highp float;
precision highp int;
precision highp sampler3D;
#ifdef LIGHT
out vec4 oLight;
uniform sampler2D uDeep, uSkin, uOwn;
uniform ivec2 uPart;
vec3 known; // the normal, as the other pass found it
#else
layout(location = 0) out vec4 oLight; // what lights the things seen in water or glass; how far it is, in the alpha
layout(location = 1) out vec4 oSkin;  // what the surface makes of light
layout(location = 3) out vec4 oThere; // what those make of it: nothing, if there are none
layout(location = 2) out vec4 oOwn;   // light that is not from a surface being lit; the normal is in the two alphas
#endif

uniform vec2 uRes;
uniform float uTime, uFrame;
uniform vec3 uCam;    // in the space of the room in slot 0
uniform mat3 uLook;
uniform float uZoom;
uniform float uThaw;  // 0 frozen, 1 drowned
uniform float uWater; // height of the water
uniform float uPass;  // something going by outside
uniform float uLoose; // under water nothing is held down
uniform float uLean;  // it moves as the visitor moves, later
uniform vec3 uSky, uNear;
uniform vec4 uSpot[${SPOTS}]; // where the gaze stayed; w > 0 moss, w < 0 sinew
uniform float uSpotIn[${SPOTS}];
uniform highp sampler2D uData;
uniform sampler3D uNoise, uIce;
uniform sampler2D uTrod; // footprints, one room under another
uniform vec4 uGhost;     // who is only in the water: where, and which way they look
uniform int uBounces;

// Whoever looks into the small house is standing in the room that is in it, and there nothing has happened yet
bool peep = false, wraith = false;

// The room being asked about
int C = -1;
float W, D, H, BASE, SHAPE, SKIN, COLD, GROWN, SEED, LEVEL, PARAM;
vec4 WIN, THING, FORM, FURN, LAMP, ICE, PUDDLE, TRAIL, MORE;
float MANY;
vec4 DA[4], DB[4];
vec4 row(int i) { return texelFetch(uData, ivec2(i, C), 0); }
void enter(int c) {
  if (c == C) return;
  C = c;
  vec4 a = row(0); W = a.x; D = a.y; H = a.z; BASE = a.w;
  a = row(1); SHAPE = a.x; SKIN = a.y; COLD = a.z; GROWN = a.w;
  WIN = row(2); THING = row(3); FORM = row(4); FURN = row(5); LAMP = row(6); ICE = row(7);
  a = row(8); MANY = a.x; SEED = a.y; LEVEL = peep ? -99.0 : max(uWater, a.z); PARAM = a.w;
  PUDDLE = row(9); TRAIL = row(10); MORE = row(11);
  for (int k = 0; k < 4; k++) { DA[k] = row(12 + 2 * k); DB[k] = row(13 + 2 * k); }
}
// Shapes: 0 box, 1 columns, 2 under a roof, 3 stairs, 4 basin, 5 no ceiling, 6 corridor
const float THICK = 0.16;
const mat3 SKEW = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

// A compiler writes every call out in full, and these are long calls: a loop that it cannot see through has one of them
#define ZERO int(min(uFrame, 0.0))
float slack = 0.0; // while marching: how much relief a wall may turn out to have
float tip; // distance to the nearest small light, set by thing()

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec2 quarter(vec2 p, int r) { r &= 3; return r == 0 ? p : r == 1 ? vec2(-p.y, p.x) : r == 2 ? -p : vec2(p.y, -p.x); }
vec4 tex(vec3 p) { return textureLod(uNoise, p, 0.0); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float box(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float rod(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r;
}
float topOf(float hw) { return hw > 0.5 ? 2.2 : hw > 0.38 ? 2.0 : 0.62; } // the smallest are pictures

float fir(vec3 p, float g) {
  float top = 2.25 * g;
  if (g < 0.03) return 9.0;
  float d = rod(p, vec3(0), vec3(0, top * 0.965, 0), 0.03 * g * (1.12 - p.y / top));
  float gap = 0.2 * g;
  float row = clamp(round((p.y + 0.06) / gap), 2.0, 11.0);
  for (float k = -1.0; k <= 1.0; k++) {
    float r = clamp(row + k, 2.0, 11.0);
    float y = (r + 0.36 * (hash(r + SEED) - 0.5) - 0.25 * step(10.5, r)) * gap; // no two are evenly grown
    float reach = (1.0 - y / (top * 1.04)) * 0.82 * g;
    float turn = hash(r) * 6.28;
    float a = atan(p.z, p.x) + turn;
    float n = 9.0;
    float id = round(a / 6.2832 * n);
    a -= id * 6.2832 / n;
    float len = length(p.xz);
    vec3 q = vec3(cos(a) * len, p.y - y, sin(a) * len);
    float far = reach * (0.45 + 0.62 * hash(r * 7.0 + mod(id, n) * 3.0));
    float along = clamp(q.x / max(far, 0.01), 0.0, 1.0);
    vec3 c = vec3(along * far, -0.42 * far * along * along, 0.0);
    vec3 e = q - c;
    float needles = abs(fract((q.x - abs(q.z) * 0.8) * 17.0 / g) - 0.5) * 2.0;
    d = min(d, length(e * vec3(1.0, 1.35, 0.42 + 0.75 * needles)) - (0.033 * (1.0 - along * 0.8) + 0.02 * (tex(p * 2.6).x - 0.5)) * g);
    if (hash(r * 3.0 + mod(id, n) * 11.0) > 0.7) tip = min(tip, length(q - vec3(far, -0.42 * far - 0.03, 0.0)));
  }
  return d * 0.6;
}

// A small house, with somebody in
float house(vec3 p, float g) {
  p /= g;
  float d = box(p - vec3(0, 0.36, 0), vec3(0.46, 0.36, 0.34));
  vec3 r = vec3(p.x, p.y - 0.72, abs(p.z));
  float roof = max(dot(r.yz, vec2(0.77, 0.64)) - 0.245, max(abs(p.x) - 0.54, -r.y - 0.06));
  if (g > 3.0) { // the one that can be entered: snow lies on it unevenly, and hangs from it while it is cold
    roof -= 0.016 * (tex(vec3(p.x * 1.3, p.y, p.z * 1.3) + 0.4).x - 0.2);
    if (r.z > 0.36 && abs(r.y + 0.12) < 0.14 && abs(p.x) < 0.53) {
      float id = floor(p.x / 0.031), h1 = hash(id * 1.7 + 3.0), len = 0.13 * h1 * h1 * smoothstep(0.5, 0.1, uThaw);
      vec2 at = vec2((fract(p.x / 0.031) - 0.5 + 0.5 * (fract(h1 * 17.0) - 0.5)) * 0.031, r.z - 0.447);
      if (len > 0.01) roof = min(roof, max(length(at) - 0.0045 * clamp(1.0 + (r.y + 0.06) / len, 0.0, 1.0), max(r.y + 0.058, -r.y - 0.07 - len)));
    }
  }
  d = min(d, roof);
  d = min(d, box(p - vec3(0.22, 1.05, 0.08), vec3(0.055, 0.17, 0.055)));
  vec3 w = vec3(abs(p.x) - 0.22, p.y - 0.42, abs(p.z) - 0.34);
  d = max(d, -box(w, vec3(0.075, 0.1, 0.012)));
  tip = min(tip, max(box(w + vec3(0, 0, 0.012), vec3(0.073, 0.098, 0.004)), 0.0) * g);
  d = min(d, max(min(abs(w.x), abs(w.y - 0.02)) - 0.004, box(w, vec3(0.075, 0.1, 0.006))));
  return d * g * 0.85;
}

// A dog, sitting, looking away
float dog(vec3 p, float g) {
  p /= g;
  float n = (tex(p * 1.9).x - 0.5) * 0.03;
  float d = rod(p, vec3(0, 0.2, -0.12), vec3(0, 0.56, 0.1), 0.13);
  vec3 q = vec3(abs(p.x), p.yz);
  d = smin(d, length((q - vec3(0.12, 0.13, -0.08)) * vec3(1.2, 1.0, 0.75)) - 0.125, 0.08);
  d = smin(d, rod(q, vec3(0.075, 0.48, 0.14), vec3(0.075, 0.03, 0.2), 0.036), 0.05);
  d = smin(d, rod(p, vec3(0, 0.58, 0.1), vec3(0, 0.78, 0.15), 0.075), 0.08);
  d = smin(d, length((p - vec3(0, 0.85, 0.17)) * vec3(1.1, 1.05, 0.95)) - 0.088, 0.04);
  d = smin(d, rod(p, vec3(0, 0.83, 0.22), vec3(0, 0.8, 0.36), 0.036), 0.04);
  d = smin(d, rod(q, vec3(0.05, 0.9, 0.14), vec3(0.075, 1.0, 0.13), 0.02), 0.03);
  d = smin(d, rod(p, vec3(0, 0.05, -0.2), vec3(0.2, 0.035, -0.42), 0.03), 0.05);
  return (d - n) * g * 0.8;
}

// A door that belongs to no wall
float ajar(vec3 p, float g) {
  p /= g;
  vec2 f = abs(vec2(p.x, p.y - 1.0)) - vec2(0.44, 1.02);
  float frame = max(abs(max(f.x, f.y)) - 0.05, abs(p.z) - 0.07);
  vec3 q = p - vec3(-0.4, 1.0, 0.0);
  q.xz *= rot(0.5);
  float slab = box(q - vec3(0.4, 0, 0), vec3(0.4, 0.99, 0.022));
  slab = min(slab, length(q - vec3(0.72, -0.02, -0.05)) - 0.028);
  tip = min(tip, box(p - vec3(0.36, 1.0, 0.0), vec3(0.015, 0.95, 0.004)) * g);
  return min(frame, slab) * g * 0.9;
}

float loose() { return peep || FORM.x > 2.0 ? 0.0 : uLoose; }
vec3 drift(vec3 p, float when) {
  p.xy *= rot(loose() * 0.2 * sin(when * 0.8 + 1.0));
  p.yz *= rot(loose() * 0.24 * cos(when * 0.7));
  return p;
}

float already = 0.0; // how far the eye is from the water in which it sees something
float hair; // set by figure(): below zero where it is hair
float figure(vec3 p, float g, float wrong) {
  float up = clamp(p.y / 1.4, 0.0, 1.0);
  p.x -= (sin(uTime * 0.35) * 0.02 + uLean) * up * up;
  p.z -= 0.07 * up * up * up;                       // stooped
  p.y += p.x * 0.09 * up;                           // one shoulder lower
  vec4 cloth = tex(vec3(p.x * 1.5, p.y * 0.22, p.z * 1.5) + 0.2), strand = tex(vec3(p.x * 5.0, p.y * 0.35, p.z * 5.0));
  float fold = (cloth.x - 0.5) * mix(0.16, 0.05, up) + (strand.y - 0.5) * 0.02;
  float d = length(vec3(p.x, p.y - clamp(p.y, 0.4, 1.26), p.z * 1.35)) - mix(0.2, 0.142, smoothstep(0.3, 0.8, up)) - fold;
  d = max(d, (0.46 + fold * 0.5 - p.y) * 0.9); // the hem of a coat
  d = smin(d, length((p - vec3(0.0, 1.17, -0.055)) * vec3(0.78, 0.62, 1.0)) - 0.118 - fold * 0.4, 0.09); // the back is round
  d = smin(d, length(vec3(p.x * 0.84, p.y - clamp(p.y, 0.5, 1.12), (p.z + 0.015) * 1.02)) - mix(0.178, 0.135, smoothstep(0.45, 1.15, p.y)) - fold * 1.3, 0.07); // a heavy coat, straight down
  d = max(d, (0.46 + fold * 0.5 - p.y) * 0.9);
  float legs = min(rod(p, vec3(0.075, 0.6, 0), vec3(0.08, 0.08, -0.01), 0.048), rod(p, vec3(-0.07, 0.6, 0), vec3(-0.095, 0.08, 0.075), 0.048));
  legs = min(legs, min(rod(p, vec3(0.08, 0.04, -0.03), vec3(0.1, 0.035, 0.14), 0.042), rod(p, vec3(-0.095, 0.04, 0.05), vec3(-0.13, 0.035, 0.21), 0.042)));
  d = min(d, legs);
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float low = p.x > 0.0 ? 0.0 : 0.05 + wrong * 0.3;  // the arms are not the same
  d = smin(d, rod(q, vec3(0, 1.36, 0), vec3(0.165, 1.31, 0.01), 0.066), 0.12);
  float arm = rod(q, vec3(0.195, 1.28, 0.01), vec3(0.225, 0.99 - low * 0.4, 0.035), 0.05) - fold * 0.35;
  arm = smin(arm, rod(q, vec3(0.225, 0.99 - low * 0.4, 0.035), vec3(0.2, 0.76 - low, 0.15), 0.041) - fold * 0.35, 0.05);
  arm = smin(arm, rod(q, vec3(0.2, 0.74 - low, 0.16), vec3(0.19, 0.62 - low * 1.4, 0.19), 0.02), 0.03);
  d = smin(d, arm, 0.035);
  d = smin(d, rod(p, vec3(0, 1.3, 0), vec3(0.012, 1.48, 0.1), 0.066), 0.05);
  float h = length((p - vec3(0.012, 1.505, 0.125)) * vec3(1.08, 0.86, 0.9)) - 0.098;
  vec3 b = p - vec3(0.008, 0.0, 0.085 - 0.165 * smoothstep(1.56, 1.16, p.y)); // from the crown of the head, not from behind it
  float fall = clamp((1.56 - b.y) / 0.52, 0.0, 1.0);  // it hangs down the back
  float hang = length(vec3(b.x * 0.9, b.y - clamp(b.y, 1.04, 1.47), b.z * 1.35)) - mix(0.096, 0.115, fall) * (1.0 - 0.45 * smoothstep(0.7, 1.0, fall));
  h = smin(h, hang, 0.1) - (strand.x - 0.5) * 0.02 * (1.0 + fall) - (cloth.y - 0.5) * 0.03 * fall;
  hair = h - d;
  d = smin(d, h, 0.025);
  return d * 0.72 + (1.0 - g) * (1.0 - g) * 0.085;
}

// It starts from where the shoulders would be.
float branching(vec3 p, float g) {
  if (g < 0.04) return 9.0;
  p -= vec3(0.1, 1.12, 0.0);
  p.xy *= rot(0.42);
  p.yz *= rot(-0.25);
  p /= g;
  float d = 9.0, s = 1.0, len = 0.42, thick = 0.034;
  for (int i = 0; i < 6; i++) {
    d = min(d, rod(p, vec3(0), vec3(0, len, 0), thick) / s);
    thick *= 0.93;
    p.y -= len;
    p.xz += vec2(0.05, -0.035) * sin(float(i) * 2.4 + 0.7);
    if (i != 1) p.x = abs(p.x);
    if (i > 0) p.z = abs(p.z);
    p.xy *= rot(0.5 + 0.05 * sin(uTime * 0.2 + float(i)));
    p.xz *= rot(0.9);
    p *= 1.32; s *= 1.32;
  }
  return d * g * 0.8;
}

// When there is no tree left around them, its light is in whoever it was
float heart() { return THING.w == 0.0 ? smoothstep(0.1, 0.03, FORM.x) * smoothstep(0.5, 0.9, FORM.y) : 0.0; }
const vec3 CHEST = vec3(0.03, 1.19, 0.19);
float one(vec3 p) {
  tip = 9.0;
  if (THING.w > 4.5) return 9.0;
  vec4 b = FORM;
  p -= vec3(THING.x, MORE.z, THING.y);
  float when = uTime * 0.21 + SEED * 7.0;
  p.y -= loose() * (0.5 + 0.22 * sin(when));
  float place = MANY > 0.5 ? clamp(round(p.z / 0.95), -MANY, MANY) : 0.0;
  p.z -= place * 0.95;
  when += place * 0.7;
  float s = 1.0;
  if (MANY > 0.5) {
    float h = hash(place * 3.7 + SEED);
    s = 0.6 + 0.52 * h;
    p.x -= 0.5 * (hash(place + SEED * 5.0) - 0.5);
    p.xy *= rot(0.16 * (hash(place * 1.9 + 4.0) - 0.5));
    p.xz *= rot(h * 40.0);
    p.y += h < 0.35 ? 0.35 : 0.0; // some of them deeper in the snow
    p /= s;
  }
  // Nothing is worked out in detail from further than it matters
  float kind = THING.w, big = b.x < 0.04 || kind > 3.5 ? 0.0 : kind < 0.5 ? 0.95 * b.x : kind < 1.5 ? 0.85 * b.x : 0.62 * b.x;
  float up = b.x < 0.04 || kind > 3.5 ? 0.0 : kind < 0.5 ? 2.3 * b.x : kind < 1.5 ? 1.55 * b.x : kind < 2.5 ? 1.15 * b.x : 2.15 * b.x;
  if (b.y > 0.02) { big = max(big, 0.6); up = max(up, 2.05); }
  if (b.z > 0.04) { big = max(big, 1.5); up = max(up, 3.6); }
  if (big == 0.0) return 9.0;
  big += 0.6 * loose();
  vec2 off = vec2(length(p.xz) - big, p.y - up - 0.5 * loose());
  float wide = max(off.x, off.y) > 0.0 ? length(max(off, 0.0)) : -1.0;
  if (wide > 0.25) return wide * s;
  p = drift(p, when);
  p.xz *= rot(THING.z);
  float d = 9.0;
  if (b.x > 0.04) {
    if (kind < 0.5) d = fir(p, b.x);
    else if (kind < 1.5) d = house(p, b.x * 1.25);
    else if (kind < 2.5) d = dog(p, b.x * 1.05);
    else if (kind < 3.5) d = ajar(p, b.x);
  }
  if (heart() > 0.01) tip = min(tip, length(p - CHEST) - 0.012);
  float only = tip;
  float tall = kind > 3.5 && kind < 4.5 ? 0.64 : 1.0;
  if (kind > 0.5 && kind < 3.5) tall = max(0.3, smoothstep(-0.1, 0.65, b.y)); // it gets up
  if (b.y > 0.02) d = smin(d, figure(p / tall, b.y, b.z) * tall, 0.1);
  if (b.z > 0.04) d = smin(d, branching(p / tall, b.z) * tall, 0.07);
  tip = only * s;
  return d * s;
}

float me;
float floorAt(vec3 p);
float thing(vec3 p) {
  float d = one(p);
  me = 9.0;
#ifndef LIGHT
  if ((peep || wraith) && C == 0) {
    vec4 who = peep ? vec4(uCam.xz, uLook[2].xz) : uGhost;
    if (peep) d = tip = 9.0; // in there, there is no house
    vec3 e = p - vec3(who.x, 0, who.y);
    e.y -= floorAt(vec3(who.x, 0, who.y));
    if (max(abs(e.x), abs(e.z)) > 1.0) return min(d, length(e.xz) - 0.6);
    vec2 f = normalize(who.zw + 1e-4);
    me = figure(vec3(e.x * f.y - e.z * f.x, e.y, dot(e.xz, f)), 1.0, 0.0);
    d = min(d, me);
  }
#endif
  return d;
}

// What is left of the ice is kept in a small block of distances, see ice.ts
float iceBlock(vec3 p, bool fine) {
  float s = ICE.z;
  if (s < 0.001) return 9.0;
  vec3 g = (p - vec3(ICE.x, 0.0, ICE.y)) / s; // in cells, from the middle of the floor
  vec3 half_ = vec3(${GX}.0, ${GY}.0, ${GZ}.0) * 0.5;
  g.y -= half_.y;
  vec3 e = abs(g) - half_ + 0.5;
  float out_ = length(max(e, 0.0));
  if (out_ > 2.0) return (out_ - 0.5) * s;
  vec3 k = clamp(g + half_, 0.5, 2.0 * half_.x);
  k = min(k, 2.0 * half_ - 0.5);
  float d = textureLod(uIce, vec3(k.xy / vec2(${GX}.0, ${GY}.0), (k.z + ICE.w * ${GZ}.0) / ${GZ * 10}.0), 0.0).r;
  d = d * s + out_ * s;
  if (!fine) return d * 0.95 + 0.05; // a little less of it, never more
  if (d > 0.3) return d * 0.85;
  vec4 m = tex(p * vec3(0.9, 0.3, 0.9) + SEED), n = tex(p * 1.7 + SEED);
  return (d + (m.y - 0.5) * 0.11 + (n.x - 0.5) * 0.035) * 0.75;
}

float iceBlock(vec3 p) { return iceBlock(p, true); }

float chair(vec3 p) {
  vec3 q = vec3(abs(p.x), p.yz);
  float d = box(p - vec3(0, 0.46, 0), vec3(0.21, 0.018, 0.2));
  d = min(d, rod(q, vec3(0.19, 0, 0.18), vec3(0.19, 0.46, 0.18), 0.016));
  d = min(d, rod(q, vec3(0.19, 0, -0.2), vec3(0.18, 0.98, -0.24), 0.016));
  d = min(d, box(p - vec3(0, 0.88, -0.235), vec3(0.18, 0.06, 0.01)));
  return min(d, box(p - vec3(0, 0.68, -0.225), vec3(0.18, 0.025, 0.01)));
}

float sat, bun, wool; // set by furniture(): how far it is to somebody at the table; below zero where that is hair, or a scarf
float sitter(vec3 p, float h) {
  p /= 1.0 - 0.24 * step(0.78, h); // some are smaller
  float up = clamp((p.y - 0.5) / 0.7, 0.0, 1.0);
  p.z -= (0.04 + 0.12 * h) * up * up;
  p.x -= (fract(h * 7.0) - 0.5) * 0.14 * up * up;
  p.y += p.x * (fract(h * 13.0) - 0.5) * 0.25 * up; // one shoulder lower
  vec3 q = vec3(abs(p.x), p.yz);
  vec4 cloth = tex(vec3(p.x * 1.5, p.y * 0.3, p.z * 1.5) + h * 3.0), strand = tex(vec3(p.x * 5.0, p.y * 0.4, p.z * 5.0) + h);
  float fold = (cloth.x - 0.5) * mix(0.17, 0.08, up) + (strand.y - 0.5) * 0.025;
  // A heavy winter coat, kept on
  float d = length(vec3(p.x * 0.8, p.y - clamp(p.y, 0.5, 1.0), p.z + 0.05)) - mix(0.2, 0.145, up) - fold;
  d = smin(d, length((p - vec3(0, 0.98, -0.1)) * vec3(0.75, 0.7, 1.0)) - 0.13 - fold * 0.4, 0.09); // the back is round
  d = smin(d, rod(q, vec3(0, 1.1, -0.03), vec3(0.16, 1.05, -0.02), 0.075), 0.1);
  d = smin(d, rod(q, vec3(0.07, 0.54, 0.0), vec3(0.11, 0.53, 0.3), 0.1) - fold * 0.7, 0.09);
  d = smin(d, length(vec3(q.x * 0.7, p.y - clamp(p.y, 0.26, 0.5), p.z - 0.02)) - 0.17 - fold, 0.07); // and it hangs from the seat
  float arm = rod(q, vec3(0.2, 1.02, 0.0), vec3(0.255, 0.8, 0.1), 0.062) - fold * 0.4;
  arm = smin(arm, rod(q, vec3(0.255, 0.8, 0.1), vec3(0.14, 0.815, 0.28), 0.052) - fold * 0.4, 0.05);
  arm = smin(arm, rod(q, vec3(0.13, 0.8, 0.3), vec3(0.1, 0.795, 0.38), 0.022), 0.02);
  d = smin(d, arm, 0.04);
  d = min(d, rod(q, vec3(0.1, 0.45, 0.3), vec3(0.1, 0.05, 0.27), 0.05));
  d += 0.02 * smoothstep(0.016, 0.0, abs(p.x - 0.035 - 0.25 * max(p.y - 0.95, 0.0))) * smoothstep(0.0, 0.05, p.z); // buttoned up
  vec3 e = p - vec3(0, 1.115 + 0.25 * p.z, 0.0);
  float scarf = length(vec2(length(e.xz * vec2(0.9, 1.0)) - 0.095, e.y * 0.75)) - 0.043 - (strand.z - 0.5) * 0.03;
  scarf = min(scarf, rod(p, vec3(-0.06, 1.07, 0.12), vec3(-0.075, 0.86, 0.16), 0.04) - (strand.z - 0.5) * 0.03);
  // The head is bent over the plate, and the hair falls with it
  float head = length((p - vec3(0, 1.265, 0.09)) * vec3(1.08, 0.86, 0.9)) - 0.1;
  float low = mix(0.98, 1.16, fract(h * 5.0)), fall = clamp((1.3 - p.y) / (1.3 - low), 0.0, 1.0);
  head = smin(head, length(vec3(p.x * 0.88, p.y - clamp(p.y, low, 1.28), (p.z - mix(0.05, -0.05, fall)) * 1.3)) - mix(0.1, 0.125, fall) * (1.0 - 0.4 * smoothstep(0.75, 1.0, fall)), 0.05);
  head -= (strand.x - 0.5) * 0.06 + (cloth.y - 0.5) * 0.03;
  bun = head - min(d, scarf); wool = scarf - d;
  return smin(min(d, scarf), head, 0.02) * 0.7;
}
float linen; // set by furniture(): below zero where it is cloth or china
float hollow; // and on a bed, how far it is to where somebody has lain
float furniture(vec3 p) {
  linen = hollow = 1.0; sat = 9.0;
  float kind = FURN.x;
  if (kind < 0.5) return 9.0;
  float l = peep ? 0.0 : uLoose, times = fract(kind + 0.02) * 10.0; // how often one has come back to it
  kind = floor(kind + 0.02);
  p -= vec3(FURN.y, MORE.w, FURN.z); // in snow it stands on the snow
  if (kind > 3.5 && kind < 6.5) { p.y = H - p.y; kind -= 3.0; } // on the ceiling, as if it had always been there
  vec2 size = kind < 1.5 ? vec2(0.42, 1.1) : kind < 2.5 ? vec2(1.2, 1.1) : kind < 3.5 ? vec2(0.68, 1.0) : kind < 7.5 ? vec2(2.6, 1.45) : kind < 8.5 ? vec2(0.85, 2.2) : kind < 9.5 ? vec2(0.6, 1.2) : vec2(2.1, 1.1);
  vec2 off = vec2(length(p.xz) - size.x - l * 0.8, p.y - size.y - l * 1.7);
  float b = length(max(off, 0.0));
  if (b > 0.2) return b;
  float when = uTime * 0.17 + SEED * 9.0;
  bool many = kind > 9.5; // each drifts by itself
  if (many) l = 0.0;
  p.y -= l * (0.9 + 0.3 * sin(when));
  p.xy *= rot(l * (0.5 + 0.3 * sin(when * 0.7)));
  p.yz *= rot(l * 0.5 * cos(when * 0.6));
  if (kind != 7.0) p.xz *= rot(FURN.w);
  if (kind < 1.5 || kind > 9.5) { // chairs, all one way, but one
    vec2 near = p.xz / vec2(0.82, 0.95), mine = round(near), next = mine + sign(near - mine);
    float all = 9.0, then_ = when;
    // Once they float they tilt out of their own places, and the ones beside have to be asked too
    for (int i = 0; i < (many && uLoose > 0.01 ? 4 : 1); i++) {
    vec2 id = clamp(vec2((i & 1) == 0 ? mine.x : next.x, i < 2 ? mine.y : next.y), vec2(-1.0), vec2(1.0));
    vec3 q = p - vec3(id.x * 0.82, 0, id.y * 0.95);
    when = then_;
    float a = 0.25 * (hash(id.x * 3.0 + id.y * 7.0 + SEED) - 0.5);
    if (id == vec2(1.0, 0.0)) a += 3.0;
    if (many) {
      float h = hash(id.x * 5.0 + id.y * 11.0 + SEED), up = peep ? 0.0 : uLoose;
      when += h * 40.0;
      q.y -= up * (0.25 + 1.3 * h + 0.12 * sin(when));
      q.xy *= rot(up * (h - 0.5 + 0.12 * sin(when * 0.7)));
      q.yz *= rot(up * (0.8 * fract(h * 7.0) - 0.4 + 0.12 * cos(when * 0.6)));
    }
    q.xz *= rot(a);
    if (kind < 1.5) q = p;
    all = min(all, chair(q) * (many ? 0.75 : 0.9));
    }
    return all;
  }
  if (kind < 2.5) { // iron bed
    vec3 q = vec3(abs(p.x), p.y, p.z);
    vec4 crease = tex(p * vec3(1.1, 0.3, 0.8) + SEED);
    float d = box(p - vec3(0, 0.42, 0), vec3(0.4, 0.06, 0.92)) - 0.05;
    d = smin(d, length((p - vec3(0, 0.54, -0.68)) * vec3(0.8, 1.9, 1.2)) * 0.5 - 0.1, 0.09);
    d = (d - 0.05 * (crease.x - 0.4) * smoothstep(0.35, 0.5, p.y)) * 0.85;
    if (times > 0.8) { // somebody has lain here, and then somebody smaller
      float a = times < 1.8 ? 1.0 : times < 2.8 ? 0.74 : 0.5;
      vec3 e = p - vec3(0.06, 0.58, -0.62);
      float body = rod(e, vec3(0.0, 0, 0.3 * a), vec3(0.02, 0, 0.78 * a), 0.15 * a);
      body = min(body, rod(e, vec3(0.03, 0, 0.8 * a), vec3(-0.1, 0, 1.12 * a), 0.095 * a)); // knees drawn up
      body = min(body, rod(e, vec3(-0.1, 0, 1.12 * a), vec3(0.06, 0, 1.45 * a), 0.07 * a));
      body = min(body, length(e - vec3(0, 0.03, 0.02)) - 0.12 * a);
      hollow = body;
      d = -smin(-d, max(body + 0.02, 0.45 - p.y), 0.05); // not through it
    }
    linen = d;
    vec3 e = vec3(p.x, p.y, abs(p.z) - 0.98);
    d = min(d, rod(vec3(abs(e.x), e.yz), vec3(0.42, 0, 0), vec3(0.42, 1.0, 0), 0.022));
    d = min(d, rod(e, vec3(-0.42, 1.0, 0), vec3(0.42, 1.0, 0), 0.02));
    float bar = clamp(round(e.x / 0.14), -2.0, 2.0) * 0.14;
    d = min(d, rod(e, vec3(bar, 0.45, 0), vec3(bar, 1.0, 0), 0.01));
    return d;
  }
  if (kind < 3.5) { // table, and a cup on it
    float d = box(p - vec3(0, 0.74, 0), vec3(0.5, 0.02, 0.34));
    vec3 q = vec3(abs(p.x), p.y, abs(p.z));
    d = min(d, rod(q, vec3(0.45, 0, 0.29), vec3(0.45, 0.74, 0.29), 0.022));
    linen = rod(p, vec3(0.2, 0.79, 0.1), vec3(0.2, 0.84, 0.1), 0.035);
    return min(d, linen);
  }
  if (kind < 7.5) { // a table laid for everyone, along z, and one more
    float row_ = clamp(round(p.z / 0.72), -2.0, 2.0);
    vec3 q = vec3(abs(p.x), p.y, p.z - row_ * 0.72);
    float over = box(p - vec3(0, 0.6, 0), vec3(0.52, 0.15, 1.9));
    float wave = 0.02 * sin(p.z * 9.0 + p.x * 7.0) * smoothstep(0.7, 0.45, p.y);
    float cloth = max(box(p - vec3(0, 0.62, 0), vec3(0.5 + wave, 0.14, 1.88)) - 0.012, -box(p - vec3(0, 0.55, 0), vec3(0.485 + wave, 0.19, 1.865)));
    vec3 e = q - vec3(0.33, 0.775, 0);
    float wide = length(e.xz);
    linen = min(cloth, max(abs(e.y - 0.004) - 0.005, wide - 0.105) - 0.002); // a plate with a rim
    linen = min(linen, length(vec2(wide - 0.112, e.y - 0.012)) - 0.007);
    e = q - vec3(0.17, 0.82, 0.15);
    wide = length(e.xz) - 0.03 - 0.06 * e.y; // a glass, wider at the top, with nothing in it
    linen = min(linen, max(max(wide, abs(e.y) - 0.05), -max(wide + 0.005, -0.038 - e.y)) * 0.8);
    float d = min(linen, rod(vec3(q.x, p.y, abs(p.z)), vec3(0.4, 0, 1.7), vec3(0.4, 0.74, 1.7), 0.03));
    vec3 s = vec3(q.x - 0.74, q.y, q.z);
    // One of them has been pushed back
    float place = (row_ + 2.0) * 2.0 + float(p.x > 0.0), side = s.z < 0.0 ? -1.0 : 1.0;
    if (place == 7.0) { s.z -= side * 0.72; place += side * 2.0; }
    // Nobody has been seen sitting down. That one is the last that is left
    float taken = floor(FURN.w), after = mod((place - 7.0) * 3.0 + 39.0, 10.0);
    // Each time, one more has been left
    if (after >= taken && (place < times * 2.0 - 1.5 || l > 0.05)) { s.x -= 0.24; s.xz *= rot(0.35 * (hash(place + SEED) - 0.4)); }
    float ends = 9.0;
    if (after < taken) sat = sitter(vec3(s.z, s.y, 0.02 - s.x), hash(place * 1.7 + SEED));
    for (int i = ZERO; i < (p.x > 0.0 ? 2 : 1); i++) {
      vec3 o = s;
      if (i == 1) { o = vec3(p.x - 1.08, p.y, p.z - 0.72); o.xz *= rot(fract(FURN.w) / 0.99 * 6.2832); }
      ends = min(ends, chair(vec3(o.z, o.y, -o.x)));
    }
    return min(min(d, sat), ends * 0.9);
  }
  if (kind < 8.5) { // a wardrobe, not quite shut
    vec3 q = p - vec3(0, 1.05, 0);
    float d = max(box(q, vec3(0.58, 1.02, 0.3)), -box(q - vec3(0, 0, 0.1), vec3(0.54, 0.97, 0.36)));
    vec3 a = q - vec3(-0.57, 0, 0.3), c = q - vec3(0.57, 0, 0.3);
    a.xz *= rot(-0.06); c.xz *= rot(0.45);
    d = min(d, box(a - vec3(0.28, 0, 0), vec3(0.275, 1.0, 0.014)));
    d = min(d, box(c + vec3(0.28, 0, 0), vec3(0.275, 1.0, 0.014)));
    float coat = clamp(round(q.x / 0.17), -2.0, 2.0) * 0.17;
    linen = length(vec3((q.x - coat) * 1.4, q.y - clamp(q.y, -0.35, 0.55), q.z)) - 0.1 - 0.05 * (tex(q * vec3(2.0, 0.3, 2.0)).x - 0.5);
    return min(d, linen * 0.6) * 0.9;
  }
  // a television on a stool
  float d = box(p - vec3(0, 0.86, 0), vec3(0.3, 0.24, 0.2)) - 0.03;
  d = max(d, -(box(p - vec3(-0.04, 0.87, 0.24), vec3(0.2, 0.16, 0.03)) - 0.02));
  d = min(d, box(p - vec3(0, 0.56, 0), vec3(0.24, 0.02, 0.2)));
  vec3 q = vec3(abs(p.x), p.y, abs(p.z));
  d = min(d, rod(q, vec3(0.2, 0, 0.17), vec3(0.17, 0.56, 0.14), 0.018));
  d = min(d, rod(vec3(abs(p.x), p.yz), vec3(0.02, 1.12, -0.05), vec3(0.24, 1.55, -0.1), 0.006));
  return d;
}

// x: moss, y: sinew
vec2 grown(vec3 p) {
  vec2 g = vec2(0);
  for (int i = 0; i < ${SPOTS}; i++) {
    if (int(uSpotIn[i]) != C) continue;
    float w = uSpot[i].w;
    vec3 e = p - uSpot[i].xyz;
    float k = abs(w) * exp(-dot(e, e) / (0.15 + 1.6 * abs(w)));
    if (w > 0.0) g.x += k; else g.y += k;
  }
  if (g.x + g.y < 0.01) return g;
  vec4 n = tex(p * 0.37);
  return min(g * (0.25 + 1.5 * smoothstep(0.3, 0.7, n.zw)), 1.0);
}
float veins(vec3 p) {
  vec4 n = tex(p * 0.16), m = tex(p * 0.41 + 0.3);
  float a = 1.0 - abs(n.x - 0.5) * 9.0, b = 1.0 - abs(m.y - 0.5) * 7.0;
  return max(max(a, 0.0), max(b, 0.0) * 0.6);
}
float frost(vec3 p) {
  if (COLD < 0.01) return 0.0;
  p += SEED * 5.0;
  float n = tex(p * 0.11).x * 0.65 + tex(p * 0.33).y * 0.35;
  float low = exp(-p.y * 1.3) + 0.6 * exp(-(H - p.y) * 1.8);
  // Warmth of the lamp, and of where the light falls
  if (LAMP.x > 0.05) n += 0.5 * LAMP.x * exp(-0.5 * dot(p - SEED * 5.0 - LAMP.yzw, p - SEED * 5.0 - LAMP.yzw));
  return smoothstep(0.62, 0.3, n - 0.32 * COLD - 0.12 * low * COLD) * COLD;
}

// Heights of the floor; the same in world.ts
float floorAt(vec3 p) {
  if (SHAPE == 3.0) {
    float n = round(PARAM / 0.17), run = min(D - 0.75, n * 0.14);
    float t = clamp((p.z + run) / (2.0 * run), 0.0, 1.0);
    return -PARAM * ceil(t * n) / n;
  }
  if (SHAPE == 5.0) {
    vec2 e = vec2(W, D) - abs(p.xz);
    float a = SEED * 40.0, open = smoothstep(0.2, 1.6, min(e.x, e.y));
    vec2 k = clamp(p.xz / vec2(W, D) * 0.5 + 0.5, 0.01, 0.99);
    float trod = p.y < 1.0 ? textureLod(uTrod, vec2(k.x, (k.y + float(C)) / ${SLOTS}.0), 0.0).r : 0.0;
    return -0.11 * trod + open * PARAM * (1.0 + 0.5 * sin(p.x * 1.3 + a) + 0.5 * sin(p.z * 1.1 + p.x * 0.7 + a * 2.0));
  }
  return 0.0;
}

// Inside of the room k metres from anything built
float shell(vec3 p) {
  float roof = SHAPE == 5.0 ? 9.0 : H - p.y, ground = p.y;
  if (SHAPE == 2.0) roof = min(roof, (H + 0.35 - p.y - max(abs(p.x) - 0.35, 0.0) * 0.95) * 0.725);
  if (SHAPE == 3.0) {
    float run = min(D - 0.75, round(PARAM / 0.17) * 0.14);
    ground = (p.y - floorAt(p)) * 0.6;
    roof = (H - PARAM * clamp((p.z + run) / (2.0 * run), 0.0, 1.0) - p.y) * 0.8;
  } else if (SHAPE == 5.0) ground = (p.y - floorAt(p)) * 0.75;
  float d = min(min(W - abs(p.x), D - abs(p.z)), min(roof, ground));
  if (SHAPE == 4.0) d = max(d, min(min(W - 0.85 - abs(p.x), D - 0.85 - abs(p.z)), min(p.y + PARAM, 0.6 - p.y)));
  if (GROWN > 0.02) {
    // Vaulted, ribbed: closer to the inside of something
    float arch = W + 0.12 - length(vec2(p.x, max(p.y - 0.75, 0.0) * (W + 0.12) / (H - 0.8)));
    float rib = pow(abs(cos(p.z * 2.69 + sin(p.y * 1.7) * 0.25)), 4.0);
    float side = smin(arch, ground + 0.02, 0.9) - 0.34 * rib * smoothstep(-0.2, 0.9, p.y) + 0.04 * sin(p.z * 2.1 + p.y * 3.0);
    side = min(side, D - abs(p.z));
    d = mix(d, smin(side, d + 0.3, 0.3), GROWN);
  }
  if (SHAPE == 1.0) {
    vec2 e = vec2(abs(p.x) - W * 0.45, p.z - clamp(round(p.z / 2.4), -PARAM, PARAM) * 2.4);
    float r = 0.21 + 0.1 * smoothstep(0.25, 0.0, p.y) + 0.12 * smoothstep(0.35, 0.0, H - p.y);
    d = min(d, (length(e) - r) * 0.85);
  }
  if (WIN.x != 0.0 && p.x * WIN.x > 0.0) {
    float ring = WIN.w - length(vec2(p.z - WIN.y, p.y - WIN.z)), x = abs(p.x);
    d = max(d, min(ring, min(W + 0.35 - x, x - W + 0.45)));
  }
  if (SHAPE == 6.0) { // doors that are not for this
    float z = p.z - (floor(p.z / 1.7) + 0.5) * 1.7, x = abs(p.x);
    if (abs(p.z) < D - 0.9) d = max(d, min(min(0.42 - abs(z), 2.04 - p.y), min(min(W + 0.06 - x, x - W + 0.3), p.y)));
  }
  for (int k = 0; k < 4; k++) {
    float s = DA[k].x;
    if (s < 0.0 || s > 3.5) continue;
    vec2 q = s < 1.5 ? vec2(p.x * (s < 0.5 ? 1.0 : -1.0) - W, p.z) : vec2(p.z * (s < 2.5 ? 1.0 : -1.0) - D, p.x);
    float y = p.y - DA[k].z, hw = DB[k].w;
    float way = min(min(hw - abs(q.y - DA[k].y), topOf(hw) - y), y);
    float deep = DA[k].w == -1.0 ? 0.06 : 0.9;
    d = max(d, min(way, min(deep - q.x, q.x + 0.4)));
  }
  return d;
}

// Frames of the doors that stand by themselves, and the lamp
float fittings(vec3 p) {
  float d = 9.0;
  for (int k = 0; k < 4; k++) if (DA[k].x > 3.5 && !peep) {
    vec3 q = p - vec3(DA[k].y, 0, DA[k].z);
    vec2 f = abs(vec2(q.x, q.y - 1.0)) - vec2(0.45, 1.05);
    d = min(d, max(abs(max(f.x, f.y)) - 0.045, abs(q.z) - 0.08));
    q -= vec3(-0.42, 1.0, -0.08);
    q.xz *= rot(1.5);
    d = min(d, box(q - vec3(0.4, 0, 0), vec3(0.4, 0.99, 0.02)));
  }
  if (SHAPE < 4.5 || SHAPE > 5.5) {
    // Boards along the foot of the walls, and round the doors and the pictures
    vec2 wall = vec2(W - abs(p.x), D - abs(p.z));
    float foot = SKIN == 1.0 || GROWN > 0.3 || SHAPE == 3.0 ? 9.0 : max(min(wall.x, wall.y) - 0.02, p.y - 0.1);
    if (min(wall.x, wall.y) < 0.4) for (int k = 0; k < 4; k++) {
      float s = DA[k].x;
      if (s < 0.0 || s > 3.5) continue;
      vec2 q = s < 1.5 ? vec2(p.x * (s < 0.5 ? 1.0 : -1.0) - W, p.z) : vec2(p.z * (s < 2.5 ? 1.0 : -1.0) - D, p.x);
      if (q.x < -0.4 || q.x > 0.3) continue;
      float hw = DB[k].w, y = p.y - DA[k].z, a = abs(q.y - DA[k].y), top = topOf(hw);
      float f = hw > 0.38 ? max(a - hw, y - top) : max(a - hw, abs(y - top * 0.5) - top * 0.5);
      d = min(d, max(max(abs(f - 0.045) - 0.045, -0.028 - q.x), q.x - 0.015));
      if (hw > 0.38) foot = max(foot, min(hw - a, 0.35 + q.x));
    }
    d = min(d, foot);
  }
  if (MORE.x < 0.5 && LAMP.x > 0.01) {
    vec3 q = p - LAMP.yzw;
    d = min(d, length(q) - 0.045);
    d = min(d, rod(q, vec3(0, 0.05, 0), vec3(0, 0.1, 0), 0.022));
    d = min(d, max(length(q.xz) - 0.006, 0.05 - q.y));
  }
  return d;
}

float map(vec3 p) {
  p.y -= BASE;
  float d = shell(p);
  if (d >= 0.35) d -= slack;
  else {
    float rim = 1.0; // nothing grows over the glass, nor shuts a door
    if (p.x * WIN.x > 0.0) rim = smoothstep(0.02, 0.3, length(vec2(p.z - WIN.y, p.y - WIN.z)) - WIN.w);
    for (int k = 0; k < 4; k++) {
      float s = DA[k].x;
      if (s < 0.0 || s > 3.5) continue;
      vec2 q = s < 1.5 ? vec2(p.x * (s < 0.5 ? 1.0 : -1.0) - W, p.z) : vec2(p.z * (s < 2.5 ? 1.0 : -1.0) - D, p.x);
      if (q.x < -0.45) continue;
      vec2 jamb = vec2(abs(q.y - DA[k].y) - DB[k].w, p.y - DA[k].z - topOf(DB[k].w));
      rim *= mix(0.12, 1.0, smoothstep(0.12, 0.9, length(max(jamb, 0.0))));
    }
    vec3 s = p + SEED * 3.0;
    vec4 n = tex(s * 0.27);
    float f = frost(p);
    d -= f * (0.05 + 0.2 * n.z) * rim;
    d += (n.w - 0.5) * (SKIN == 1.0 ? 0.006 : SKIN == 4.0 ? 0.12 : 0.03) * rim;
    if (SHAPE == 5.0) d -= 0.03 * tex(s * 1.1).x;
    vec2 g = grown(p);
    if (g.x + g.y > 0.02) {
      d -= g.y * veins(s) * 0.15 * rim;
      d -= g.x * (0.02 + 0.09 * tex(s * 1.3).x + 0.05 * tex(s * 4.0).y) * rim;
    }
  }
  return min(min(d, fittings(p)), min(furniture(p), min(thing(p), iceBlock(p))));
}

float rough(vec3 p, bool ice) {
  p.y -= BASE;
  float d = min(min(shell(p), fittings(p)), min(furniture(p), thing(p)));
  return ice ? min(d, iceBlock(p, false)) : d;
}

// ---- Through the doors
int TURNED = 0; // quarters, since the eye
int gate; // which door comes next
float portal(vec3 p, vec3 rd) {
  float best = 1e5;
  gate = -1;
  for (int k = 0; k < 4; k++) {
    float s = DA[k].x;
    if (s < 0.0 || DA[k].w == -1.0 || (peep && s > 3.5)) continue;
    float u, du, a, da, hw = DB[k].w, sill = DA[k].z, at = DA[k].y;
    if (s < 1.5) { float g = s < 0.5 ? 1.0 : -1.0; u = W + THICK - p.x * g; du = rd.x * g; a = p.z; da = rd.z; }
    else if (s < 3.5) { float g = s < 2.5 ? 1.0 : -1.0; u = D + THICK - p.z * g; du = rd.z * g; a = p.x; da = rd.x; }
    else { u = DA[k].z - p.z; du = rd.z; a = p.x; da = rd.x; sill = 0.0; if (u < -0.002) continue; }
    if (du < 1e-5) continue;
    float t = max(u / du, 0.0);
    float y = p.y + rd.y * t - BASE - sill;
    if (t < best && abs(a + da * t - at) < hw + 0.03 && y > (hw > 0.38 ? -0.2 : -0.02) && y < topOf(hw) + 0.03) { best = t; gate = k; }
  }
  return best;
}
// False if nobody knows what is there
bool pass(inout vec3 p, inout vec3 rd) {
  vec4 to = DB[gate];
  float next = DA[gate].w;
  if (next < 0.0) return false;
  int r = int(to.x);
  p.xz = quarter(p.xz, r) + to.yz;
  rd.xz = quarter(rd.xz, r);
  TURNED += r;
  enter(int(next));
  return true;
}

// The first water on the way
float wT; vec3 wP, wD; int wC, wR;
void wet(vec3 p, vec3 rd, float t, float len) {
  if (wT < 1e4 || abs(rd.y) < 1e-4) return;
  float k = (LEVEL - p.y) / rd.y;
  if (k > 0.0 && k <= len) { wT = t + k; wP = p + rd * k; wD = rd; wC = C; wR = TURNED; }
}

const float FAR = 24.0;
bool open_; // it left through the place where a ceiling would be
float march(inout vec3 p, inout vec3 rd, float far, int steps) {
  float t = 0.0, s = 0.0, tp = portal(p, rd);
  slack = 0.26; wT = 1e5; open_ = false;
  for (int i = 0; i < steps; i++) {
    float d = map(p + rd * s);
    if (d < 0.0012 * (t + s) + 0.0008) break;
    s += d * 0.84;
    if (SHAPE == 5.0 && rd.y > 0.0 && p.y + rd.y * s > BASE + H) { open_ = true; s = FAR; break; }
    if (t + s > far) { s = FAR; break; }
    if (s >= tp) {
      wet(p, rd, t, tp);
      p += rd * tp; t += tp; s = 0.002;
      if (!pass(p, rd)) { slack = 0.0; return FAR; } // nothing is there yet, and no water either
      tp = portal(p, rd);
    }
  }
  wet(p, rd, t, s);
  slack = 0.0;
  p += rd * s;
  return t + s;
}
// The same way again, when it is known how far
void walk(inout vec3 p, inout vec3 rd, float t) {
  for (int i = 0; i < 6; i++) {
    float tp = portal(p, rd);
    if (tp > t) break;
    p += rd * tp; t -= tp;
    if (!pass(p, rd)) return;
  }
  p += rd * t;
}

vec3 normal(vec3 p, float e) {
  vec3 n = vec3(0, 1e-6, 0);
  for (int i = ZERO; i < 4; i++) {
    vec3 k = 2.0 * vec3(((i + 3) >> 1) & 1, (i >> 1) & 1, i & 1) - 1.0;
    n += k * map(p + k * e);
  }
  return normalize(n);
}

vec3 sunDir() { return SHAPE == 5.0 ? normalize(vec3(0.55, 1.0, -0.5)) : normalize(vec3(WIN.x, 0.5, -0.36 + 0.5 * (hash(SEED + 0.3) - 0.5))); }

// How much of the light of the window reaches q
float beam(vec3 q) {
  if (SHAPE == 5.0) return 0.1;
  if (WIN.x == 0.0) return 0.0;
  vec3 l = sunDir();
  float t = (W * WIN.x - q.x) / l.x;
  if (t < 0.0) return 0.0;
  vec2 h = vec2(q.z - WIN.y, q.y - WIN.z) + l.zy * t;
  float in1 = smoothstep(WIN.w, WIN.w - 0.16 - 0.03 * t, length(h));
  float bars = smoothstep(0.02, 0.05 + 0.02 * t, min(abs(h.x), abs(h.y)));
  float pass_ = smoothstep(0.2, 0.75, abs(h.x + uPass) + 0.25 * h.y);
  return in1 * bars * pass_;
}

// Every path is a real one: it leaves a surface at random, meets another, and at each of them
// asks one lamp, chosen by how much it could give, whether it can be seen from there.
uint dice;
float rnd() {
  dice = dice * 747796405u + 2891336453u;
  uint w = ((dice >> ((dice >> 28u) + 4u)) ^ dice) * 277803737u;
  return float(((w >> 22u) ^ w) >> 8u) / 16777216.0;
}
vec3 ball() {
  float z = rnd() * 2.0 - 1.0, a = rnd() * 6.2832;
  return vec3(sqrt(max(1.0 - z * z, 0.0)) * vec2(cos(a), sin(a)), z);
}
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
const float SKY = 0.75;  // of the sky in the window
const float SUN = 15.0;  // of what comes straight through it

float trace(inout vec3 p, inout vec3 rd, bool ice) {
  float t = 0.0, s = 0.0, tp = portal(p, rd);
  open_ = false;
  for (int i = 0; i < 40; i++) {
    float d = rough(p + rd * s, ice);
    if (d < 0.004 + 0.006 * (t + s)) break;
    s += d;
    if (SHAPE == 5.0 && rd.y > 0.0 && p.y + rd.y * s > BASE + H) { open_ = true; s = FAR; break; }
    if (t + s > 18.0) { s = FAR; break; }
    if (s >= tp) {
      p += rd * tp; t += tp; s = 0.002;
      if (!pass(p, rd)) { s = FAR; break; }
      tp = portal(p, rd);
    }
  }
  p += rd * s;
  return t + s;
}

// Within one room. Ice lets some of it by.
float visible(vec3 q, vec3 l, float far, bool sun) {
  float t = 0.03, k = 1.0;
  bool ice = ICE.z > 0.001, walls = (SHAPE > 0.5 && SHAPE != 5.0) || GROWN > 0.02 || abs(q.x) > W + 0.04 || abs(q.z) > D + 0.04;
  for (int i = 0; i < 24; i++) {
    vec3 p = q + l * t;
    if (t > far || (sun && SHAPE != 5.0 && abs(p.x) > W - 0.04) || p.y > H + 0.5) break;
    float d = min(thing(p), furniture(p));
    if (walls) d = min(d, shell(p));
    if (d < 0.003 + 0.003 * t) return 0.0;
    if (ice) {
      float e = iceBlock(p, false);
      if (e < 0.004) { ice = false; k = 0.5; } else d = min(d, e);
    }
    t += max(d, 0.02);
  }
  return k;
}

vec3 sunlight(vec3 q, vec3 n) {
  if (WIN.x == 0.0 && SHAPE != 5.0) return vec3(0);
  vec3 l = normalize(sunDir() + ball() * (SHAPE == 5.0 ? 0.25 : 0.009));
  float b = beam(q) * max(dot(n, l), 0.0);
  return b > 0.004 ? uSky * SUN * b * visible(q + n * 0.02, l, 9.0, true) : vec3(0);
}

float lampOf() { return FORM.w * max(smoothstep(0.1, 0.6, FORM.x), heart()); }
vec3 lampColour() { // uneven, but slowly: light that flashes more than three times in a second is dangerous to some
  if (MORE.x < 0.5) return vec3(1.0, 0.44, 0.14) * (MORE.y > 0.5 ? 0.15 + 0.85 * smoothstep(0.28, 0.4, tex(vec3(uTime * 0.12, SEED, 0.5)).x) : 1.0);
  return vec3(0.42, 0.62, 0.85) * (0.4 + 0.9 * tex(vec3(uTime * 0.16, SEED, 0.2)).y + 0.08 * sin(uTime * 7.0)); // a television, showing nothing
}

// Where the sun lands on the walls or the floor is a lamp too, and the brightest one: no need to find it by chance.
bool lands() { return WIN.x != 0.0 && SHAPE < 2.5 && GROWN < 0.3; }
// What there is there, more or less, for light that comes by way of it
vec3 mostly() {
  vec3 c = SKIN == 1.0 ? vec3(0.3, 0.34, 0.32) : SKIN == 2.0 ? vec3(0.2, 0.15, 0.1) : SKIN == 3.0 ? vec3(0.15, 0.1, 0.07) : vec3(0.27, 0.25, 0.22);
  return mix(c, vec3(0.5, 0.58, 0.62), COLD * 0.4);
}

vec3 direct(vec3 q, vec3 n, bool sun) {
  bool bySun = false;
  vec3 spot = vec3(0), spotN = vec3(0);
  vec3 pick = vec3(0), way = vec3(0);
  float total = 0.0, far = 0.0;
  if (WIN.x != 0.0) {
    float a = rnd() * 6.2832, o = sqrt(rnd()) * (WIN.w - 0.03);
    vec2 h = vec2(cos(a), sin(a)) * o;
    vec3 e = vec3(W * WIN.x, WIN.z + h.y, WIN.y + h.x) - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    float g = max(dot(n, e), 0.0) * max(e.x * WIN.x, 0.0) * WIN.w * WIN.w / max(r2, 0.05);
    vec3 v = uSky * SKY * g * smoothstep(0.2, 0.75, abs(h.x + uPass) + 0.25 * h.y);
    float w = lum(v);
    if (w > 0.0) { total += w; pick = v / w; way = e; far = d - 0.03; }
  }
  if (lands()) {
    float a = rnd() * 6.2832, o = sqrt(rnd()) * WIN.w;
    vec3 l = sunDir(), at = vec3(W * WIN.x, WIN.z + sin(a) * o, WIN.y + cos(a) * o);
    vec3 t = vec3(2.0 * W / abs(l.x), at.y / l.y, (D + sign(l.z) * at.z) / max(abs(l.z), 1e-3));
    float k = min(t.x, min(t.y, t.z));
    vec3 p1 = at - l * k, n1 = k == t.y ? vec3(0, 1, 0) : k == t.x ? vec3(WIN.x, 0, 0) : vec3(0, 0, sign(l.z));
    p1 += n1 * 0.03;
    vec3 e = p1 - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= max(d, 1e-3);
    float b = beam(p1);
    vec3 v = uSky * SUN * 0.22 * b * abs(l.x) * WIN.w * WIN.w * max(dot(n, e), 0.0) * max(-dot(n1, e), 0.0) / max(r2, 0.12);
    float w = lum(v);
    total += w;
    if (w > 0.0 && rnd() * total < w) { pick = v / w; way = e; far = d - 0.05; bySun = true; spot = p1; spotN = n1; }
  }
  if (SHAPE == 5.0) { // the whole sky
    vec3 e = vec3((rnd() * 2.0 - 1.0) * W, H, (rnd() * 2.0 - 1.0) * D) - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    vec3 v = uSky * SKY * 0.38 * max(dot(n, e), 0.0) * max(e.y, 0.0) * 4.0 * W * D / 3.1416 / max(r2, 0.3);
    float w = lum(v);
    total += w;
    if (w > 0.0 && rnd() * total < w) { pick = v / w; way = e; far = d; bySun = false; }
  }
  if (LAMP.x > 0.01) {
    vec3 at = LAMP.yzw + (MORE.x < 0.5 ? ball() * 0.05 : vec3(0));
    float turn = 1.0;
    if (MORE.x > 0.5) { // through its glass
      vec2 f = vec2(-sin(FURN.w), cos(FURN.w)) * vec2(-1.0, 1.0);
      at.y += (rnd() - 0.5) * 0.3; at.xz += vec2(f.y, -f.x) * (rnd() - 0.5) * 0.36;
      turn = max(dot(normalize(q - at).xz, f), 0.0) * 2.0;
    }
    vec3 e = at - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    vec3 v = lampColour() * LAMP.x * turn * max(dot(n, e), 0.0) / max(r2, 0.03);
    float w = lum(v);
    total += w;
    if (w > 0.0 && rnd() * total < w) { pick = v / w; way = e; far = d - 0.07; bySun = false; }
  }
  float what = THING.w, lamp = lampOf();
  if (lamp > 0.01 && (what < 1.5 || what == 3.0)) {
    // One of the small ones
    vec3 at;
    float g = FORM.x;
    if (what < 0.5 && heart() > 0.01) at = CHEST + vec3(0, 0, 0.03);
    else if (what < 0.5) {
      float y = 0.35 + 1.6 * rnd(), a = rnd() * 6.2832;
      at = vec3(vec2(cos(a), sin(a)) * 0.82 * (1.0 - y / 2.34) * g, y * g).xzy;
    } else if (what < 1.5) at = vec3(sign(rnd() - 0.5) * 0.22, 0.42, sign(rnd() - 0.5) * 0.4) * g * 1.25;
    else at = vec3(0.36, 0.05 + 1.9 * rnd(), sign(rnd() - 0.5) * 0.06) * g;
    at.xz = rot(THING.z) * at.xz;
    at.z += (floor(rnd() * (2.0 * MANY + 1.0)) - MANY) * 0.95;
    vec3 e = at + vec3(THING.x, MORE.z, THING.y) - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    vec3 v = vec3(1.0, 0.42, 0.12) * lamp * 0.42 * max(dot(n, e), 0.0) / max(r2, mix(0.12, 0.7, heart()));
    float w = lum(v);
    total += w;
    if (w > 0.0 && rnd() * total < w) { pick = v / w; way = e; far = d - 0.07; bySun = false; }
  }
  vec3 l = normalize(sunDir() + ball() * (SHAPE == 5.0 ? 0.25 : 0.009)), got = vec3(0);
  float straight = sun && (WIN.x != 0.0 || SHAPE == 5.0) ? beam(q) * max(dot(n, l), 0.0) : 0.0;
  // To the lamp that was picked; from there to the sun, if it was the sun's; and to the sun itself
  for (int i = ZERO; i < 3; i++) {
    if (i == 0 ? total < 1e-5 : i == 1 ? !bySun || got == vec3(0) : straight < 0.004) continue;
    float k = visible(i == 1 ? spot : q + n * 0.02, i == 0 ? way : i == 1 ? sunDir() : l, i == 0 ? far : 9.0, i > 0);
    if (i == 0) got = pick * total * k;
    else if (i == 1) got *= mostly() / 0.22 * k;
    else got += uSky * SUN * straight * k;
  }
  return got;
}

// ---- What things are made of
float wetness(vec3 q) { // of the floor: what has melted lies there, and what walked away left a trail
  float n = tex(vec3(q.xz * 0.5, SEED)).x - 0.5, k = 0.0;
  if (PUDDLE.z > 0.02) k = smoothstep(0.08, -0.1, length(q.xz - PUDDLE.xy) - PUDDLE.z + n * 0.7);
  if (TRAIL.x < 90.0) {
    vec2 a = q.xz - TRAIL.xy, b = TRAIL.zw - TRAIL.xy;
    float along = clamp(dot(a, b) / dot(b, b), 0.0, 1.0);
    vec2 side = normalize(vec2(-b.y, b.x));
    float foot = along * length(b) / 0.34, odd = mod(floor(foot), 2.0) * 2.0 - 1.0;
    vec2 e = vec2(dot(a - b * along, side) - odd * 0.09, (fract(foot) - 0.5) * 0.34);
    k = max(k, smoothstep(0.02, -0.03, length(e * vec2(1.5, 0.75)) - 0.075 + n * 0.05));
  }
  if (PUDDLE.w > 1.5) k = max(k, smoothstep(0.45, 0.6, n + 0.5));
  return k;
}
bool closedDoor(vec3 q, out vec2 at) {
  if (SHAPE == 6.0 && abs(q.x) > W + 0.015 && abs(q.z) < D - 0.9) { at = vec2(q.z - (floor(q.z / 1.7) + 0.5) * 1.7, q.y) / vec2(0.42, 2.04); return true; }
  for (int k = 0; k < 4; k++) {
    float s = DA[k].x;
    if (s < 0.0 || s > 3.5 || DA[k].w != -1.0) continue;
    vec2 e = s < 1.5 ? vec2(q.x * (s < 0.5 ? 1.0 : -1.0) - W, q.z) : vec2(q.z * (s < 2.5 ? 1.0 : -1.0) - D, q.x);
    at = vec2(e.y - DA[k].y, q.y - DA[k].z) / vec2(DB[k].w, topOf(DB[k].w));
    if (e.x > 0.015 && abs(at.x) < 1.05 && at.y < 1.05) return true;
  }
  return false;
}
// Walls, floors and ceilings. up: how much it is a floor
vec3 wallPaint(vec3 q, vec3 s, vec4 n1, vec4 n2, float up, out float gloss, out float line) {
  gloss = 0.15; line = 0.0;
  float damp = smoothstep(0.35, 0.7, n1.x + 0.35 * exp(-q.y * 1.2));
  vec2 at;
  if (closedDoor(q, at)) {
    vec2 e = abs(vec2(at.x, fract(at.y * 2.0 + 0.02) * 2.0 - 1.0));
    line = smoothstep(0.03, 0.0, abs(max(e.x - 0.68, e.y - 0.78)));
    gloss = 0.4;
    return mix(vec3(0.2, 0.19, 0.165), vec3(0.1, 0.075, 0.055), smoothstep(0.5, 0.6, hash(SEED + 0.7))) * (0.5 + 0.7 * n2.y) * (1.0 - 0.6 * line);
  }
  vec3 alb;
  if (up > 0.7) {
    if (SHAPE == 5.0) { gloss = 0.25; return mix(vec3(0.62, 0.68, 0.74), vec3(0.17, 0.16, 0.12), 1.0 - (1.0 - min(1.0, uThaw * 1.2) * smoothstep(0.36, 0.64, n1.y + 0.22 * (n2.y - 0.5))) * (1.0 - 0.85 * smoothstep(0.7, 0.95, uThaw))) * (0.8 + 0.3 * n2.x); }
    if (SKIN == 1.0) {
      vec2 g = abs(fract(q.xz / 0.32) - 0.5);
      line = smoothstep(0.47, 0.485, max(g.x, g.y));
      vec2 id = floor(q.xz / 0.32);
      float odd = mod(id.x + id.y, 2.0);
      gloss = 0.75 - 0.5 * line;
      return mix(mix(vec3(0.3, 0.33, 0.3), vec3(0.07, 0.085, 0.08), odd) * (0.6 + 0.5 * n2.x), vec3(0.05), line) * (1.0 - 0.45 * damp);
    }
    if (SKIN == 2.0 || SKIN == 3.0) {
      float x = q.x / 0.17, id = floor(x);
      line = smoothstep(0.47, 0.49, abs(fract(x) - 0.5));
      float cut = smoothstep(0.012, 0.0, abs(fract(q.z / 2.1 + hash(id) * 3.0) - 0.5) * 2.1);
      line = max(line, cut);
      gloss = 0.45;
      return vec3(0.15, 0.1, 0.066) * (0.5 + 0.5 * hash(id + 3.0) + 0.4 * tex(vec3(q.x * 3.0, SEED, q.z * 0.25)).x) * (1.0 - 0.8 * line);
    }
    alb = mix(vec3(0.17, 0.165, 0.145), vec3(0.04, 0.043, 0.037), damp) * (0.45 + 0.9 * n2.z);
    gloss = 0.5;
    return alb;
  }
  if (SKIN == 1.0 && q.y < 2.1 && up > -0.5) {
    vec2 u = vec2(W - abs(q.x) < D - abs(q.z) ? q.z : q.x, q.y) / 0.15;
    vec2 g = abs(fract(u) - 0.5);
    line = smoothstep(0.45, 0.475, max(g.x, g.y));
    float id = hash(dot(floor(u), vec2(1.0, 37.0)));
    float gone = step(0.94, id + 0.1 * damp);
    gloss = 0.7 - 0.55 * max(line, gone);
    alb = mix(vec3(0.36, 0.41, 0.38) * (0.82 + 0.2 * id), vec3(0.13, 0.125, 0.11), max(line, gone));
    return alb * (1.0 - 0.55 * damp) * (0.7 + 0.4 * n2.z);
  }
  if (SKIN == 2.0 && up > -0.5) {
    vec2 u = vec2(W - abs(q.x) < D - abs(q.z) ? q.z : q.x, q.y) * vec2(5.0, 3.4);
    u.x += 0.5 * mod(floor(u.y), 2.0);
    vec2 g = fract(u) - 0.5;
    float leaf = smoothstep(0.05, 0.0, abs(length(g * vec2(1.6, 1.0)) - 0.28 - 0.06 * cos(atan(g.y, g.x) * 5.0)));
    float torn = smoothstep(0.56, 0.6, n1.y + 0.15 * (n2.x - 0.5));
    alb = mix(mix(vec3(0.25, 0.17, 0.1), vec3(0.12, 0.13, 0.08), hash(SEED + 0.9)), vec3(0.3, 0.24, 0.15), leaf * 0.6) * (0.65 + 0.5 * n2.z);
    alb = mix(alb, vec3(0.34, 0.32, 0.27) * (0.5 + 0.7 * n2.z), torn);
    return alb * (1.0 - 0.55 * damp);
  }
  if (SKIN == 3.0) {
    float x = (up < -0.5 ? q.x : q.y) / 0.19, id = floor(x);
    line = smoothstep(0.45, 0.49, abs(fract(x) - 0.5));
    gloss = 0.3;
    return vec3(0.21, 0.145, 0.095) * (0.5 + 0.45 * hash(id + SEED) + 0.45 * tex(vec3(q.x * 0.3, q.y * 3.0, q.z * 0.3)).y) * (1.0 - 0.75 * line);
  }
  if (SKIN == 5.0) {
    gloss = 0.2;
    vec2 u = vec2(W - abs(q.x) < D - abs(q.z) ? q.z : q.x, q.y) / vec2(1.2, 0.8);
    vec2 g = abs(fract(u) - 0.5);
    line = smoothstep(0.49, 0.497, max(g.x, g.y));
    return vec3(0.21, 0.21, 0.2) * (0.4 + 0.75 * n2.z) * (1.0 - 0.6 * damp) * (1.0 - 0.5 * line);
  }
  // Plaster: where water has stood, more than once, and where it has given way
  float age = hash(SEED + 0.4), stood = 0.35 + 0.5 * age, edge = q.y - stood - 0.05 * (n2.y - 0.5) - 0.22 * (n1.z - 0.5), again_ = edge - 0.24 - 0.2 * age;
  float soaked = 0.5 * smoothstep(0.02, -0.1, edge) + 0.22 * smoothstep(0.015, -0.05, again_);
  float ring = exp(-abs(edge) * 60.0) + 0.6 * exp(-abs(again_) * 80.0);
  alb = mix(vec3(0.36, 0.35, 0.305), vec3(0.16, 0.16, 0.14), 0.55 * damp + soaked);
  alb = mix(alb, vec3(0.11, 0.085, 0.055), 0.5 * ring * (0.4 + n2.w));
  vec3 bend = s + 0.12 * (n2.xyz - 0.5);
  float split = abs(tex(bend * 0.42).w - 0.5) + 0.02 * n2.x;
  line = smoothstep(0.02, 0.012, split) * smoothstep(0.45, 0.62, n1.y);
  alb *= 1.0 - 0.75 * line;
  if (up > -0.5 && q.y < 1.25 + 0.05 * n2.x) alb = mix(alb, mix(vec3(0.09, 0.16, 0.14), vec3(0.17, 0.12, 0.08), step(0.55, hash(SEED + 0.2))), 0.65 * smoothstep(0.62, 0.45, n1.y));
  return alb * (0.45 + 0.9 * n2.z);
}

float off; // how far that was from the walls
vec3 paint(vec3 q, vec3 n) {
  float dT = thing(q), dF = furniture(q), cloth = linen, dI = iceBlock(q, false), dX = fittings(q), dR = shell(q);
  float m = min(min(dR, dX), min(dT, min(dF, dI)));
  off = dR;
  if (dI == m) return vec3(0.42, 0.52, 0.57);
  if (dT == m) return THING.w == 1.0 || THING.w == 3.0 ? vec3(0.18, 0.15, 0.12) : mix(vec3(0.035, 0.04, 0.032), vec3(0.1), FORM.y);
  if (dF == m) return cloth < m + 0.01 ? vec3(0.4, 0.39, 0.35) : vec3(0.12, 0.09, 0.07);
  if (dX == m) return vec3(0.1, 0.08, 0.06);
  float gloss, line;
  vec3 s = q + SEED * 3.0;
  vec3 alb = wallPaint(q, s, tex(SKEW * s * 0.31), vec4(0.5), n.y, gloss, line);
  alb = mix(alb, vec3(0.085, 0.07, 0.062), GROWN * 0.85);
  return mix(alb, vec3(0.5, 0.58, 0.62), frost(q) * 0.85);
}

vec3 fogged(vec3 col, float t) { return mix(uNear * 0.35, col, exp(-t * t * 0.0042)); }

vec3 skyAbove(vec3 rd) {
  vec2 o = rd.xz / max(rd.y, 0.15);
  if (uCam.y < uWater) { // from below: the skin of the water, and light coming through it only from nearly overhead
    vec2 w = o * 0.16 + uCam.xz * 0.05;
    w += 0.05 * (tex(vec3(w * 1.7, uTime * 0.012)).zw - 0.5);
    float e = abs(tex(vec3(w, uTime * 0.014)).x - tex(vec3(w * 1.3 + 0.4, 0.5 - uTime * 0.011)).y);
    float thin = exp(-e * 26.0), wide = exp(-e * 7.0);
    return uSky * (0.05 + 0.16 * wide + 0.75 * thin * thin) * mix(0.3, 1.5, smoothstep(0.3, 0.85, rd.y));
  }
  float a = tex(vec3(o * 0.11 + uTime * 0.004, 0.3 + uTime * 0.002)).x, b = tex(vec3(o * 0.33 - uTime * 0.006, 0.6)).y;
  return uSky * (0.12 + 0.5 * smoothstep(0.3, 0.75, a * 0.7 + b * 0.3));
}

bool inWindow(vec3 q) { return WIN.x != 0.0 && q.x * WIN.x > W + 0.2 && length(vec2(q.z - WIN.y, q.y - WIN.z)) < WIN.w - 0.02; }

// What comes from there. home: the room whose window was asked already, or -1.
// lit: it begins on a surface with the normal n, and that is lit first
vec3 follow(vec3 p, vec3 rd, vec3 n, int home, int bounces, bool ice, bool lit) {
  vec3 got = vec3(0), left = vec3(1);
  for (int b = lit ? -1 : 0; b < bounces; b++) {
    vec3 q = vec3(p.x, p.y - BASE, p.z);
    bool sun = SHAPE == 5.0;
    if (b >= 0) {
      float t = trace(p, rd, ice);
      ice = true;
      if (b == 0 && t < 0.012) return got; // it began inside something
      if (open_) return got + (C == home ? vec3(0) : left * skyAbove(rd));
      if (t >= FAR) return got + left * uNear * 0.35;
      if (p.y < LEVEL) left *= exp(-t * vec3(0.42, 0.2, 0.21));
      left *= exp(-t * t * 0.0042);
      q = vec3(p.x, p.y - BASE, p.z);
      if (inWindow(q)) return got + (C == home ? vec3(0) : left * uSky * (home < 0 ? 0.8 : SKY));
      vec4 r;
      for (int i = ZERO; i < 4; i++) r[i] = rough(p + (0.01 + 0.004 * t) * vec3(i == 0, i == 1, i == 2), true);
      n = normalize(vec3(0, 1e-6, 0) + r.xyz - r.w);
      if (dot(n, rd) > 0.0) n = -n;
      left *= paint(q, n);
      if (b > 0) { float go = clamp(lum(left) * 5.0, 0.15, 1.0); if (rnd() > go) return got; left /= go; }
      sun = C != home || !lands() || off > 0.03 + 0.006 * t;
    }
    got += left * direct(q, n, sun);
    home = C;
    if (b >= 0) { p += n * 0.03; rd = normalize(n + ball() * 0.998); }
  }
  return got;
}

// Into the ice: how dark what is in there makes it, and how far the ray went. glow: the lights are not dark.
vec2 inside(vec3 q, vec3 rd, out float glow) {
  float t = 0.02, d = 1.0;
  glow = 0.0;
  float ice = 0.0; // where it was last ice: its skin is uneven, and the small lights melt a hollow round themselves
  for (int i = 0; i < 34; i++) {
    vec3 p = q + rd * t;
    d = thing(p);
    glow += exp(-tip * 48.0) * 0.3 + exp(-tip * 11.0) * 0.018;
    if (d < 0.004 || t > 3.0 || p.y < 0.0 || abs(p.x) > W || abs(p.z) > D) break;
    float e = iceBlock(p, false);
    if (e < 0.02) ice = t;
    else if (t - ice > 0.75) break;
    t += max(min(d, max(abs(e), 0.05)) * 0.9, 0.025);
  }
  return vec2(d < 0.008 ? 1.0 : 0.0, t);
}

vec3 outdoors(vec3 q, vec3 rd) {
  vec2 h = vec2(q.z - WIN.y, q.y - WIN.z);
  float bars = smoothstep(0.02, 0.035, min(abs(h.x), abs(h.y)));
  vec2 o = vec2(rd.z / max(abs(rd.x), 0.2) + SEED * 17.0, rd.y / max(abs(rd.x), 0.2));
  float sky = 0.3 + 0.75 * tex(vec3(o * vec2(0.08, 0.2) + uTime * 0.003, uTime * 0.004)).x + 0.25 * o.y;
  // Land, with trees on it, and then the sea
  float ridge = -0.1 + 0.16 * (tex(vec3(o.x * 0.07, 0.3, 0.1)).x - 0.5);
  float grove = smoothstep(0.35, 0.65, tex(vec3(o.x * 0.09, 0.7, 0.2)).y);
  float trees = 0.0;
  for (float k = 0.0; k < 3.0; k++) {
    float u = o.x * (11.0 + k * 5.3) + k * 3.7;
    float id = floor(u), r1 = hash(id + k * 31.0);
    float tall = (0.08 + 0.3 * r1 * r1) * grove * step(0.3, hash(id * 3.0 + k));
    float up = (o.y - ridge) / max(tall, 0.001);
    float wide = (1.0 - up) * (0.1 + 0.2 * abs(fract(up * 6.0 + r1) - 0.5) + 0.08 * r1);
    trees = max(trees, step(up, 1.0) * step(0.005, tall) * smoothstep(0.05, -0.05, abs(fract(u) - 0.5 + 0.16 * (r1 - 0.5)) - wide) * (0.65 + 0.35 * step(k, 0.5)));
  }
  trees *= step(ridge, o.y);
  float land = smoothstep(0.012, -0.012, o.y - ridge);
  float white = 1.0 - smoothstep(0.1, 0.35, uThaw);
  float see = mix(sky, 0.05, trees);
  see = mix(see, mix(0.07, 0.42, white), land);
  float level = mix(-0.75, 0.75, smoothstep(0.22, 0.86, uThaw)) + 0.012 * sin(o.x * 9.0 + uTime * 0.7);
  float sea = smoothstep(0.01, -0.01, o.y - level);
  see = mix(see, 0.08 + 0.12 * tex(vec3(o.x * 0.3, o.y * 1.6 - uTime * 0.02, uTime * 0.03)).x + 0.3 * smoothstep(0.03, 0.0, abs(o.y - level)), sea);
  float dirt = tex(vec3(h * 0.6, 0.2)).y * 0.6 + 0.4 * smoothstep(WIN.w, WIN.w * 0.4, length(h));
  float pass_ = smoothstep(0.2, 0.75, abs(h.x + uPass) + 0.25 * h.y);
  return uSky * bars * see * (0.45 + 0.75 * dirt) * (0.12 + 0.88 * pass_) * 0.95;
}

// Returns the light; skin: what the surface makes of it; own: what does not depend on it
bool pane = false;
float amber = 0.0; // it is the window of the small house, or what is lit by it
vec3 shade(vec3 p, vec3 rd, float t, bool full, out vec3 skin, out vec3 own, out vec3 n) {
  skin = own = vec3(0); n = -rd;
  vec3 q = vec3(p.x, p.y - BASE, p.z);
  if (inWindow(q)) { own = outdoors(q, rd); return vec3(0); }

#ifdef LIGHT
  n = known;
#else
  n = normal(p, 0.004 + 0.002 * t + (ICE.z > 0.001 && iceBlock(q) < 0.02 ? 0.02 : 0.0));
#endif
  hair = 1.0;
  float dT = thing(q);
  float isHair = smoothstep(0.012, -0.012, hair);
  float lamp = lampOf();
  float lights = tip, own_ = me;
  pane = !peep && THING.w == 1.0 && lights < 0.004 && dT < 0.02 && MANY < 0.5 && FORM.x > 0.2 && FORM.y < 0.3;
  amber = THING.w == 1.0 && dT < 0.02 ? exp(-max(lights, 0.0) * 28.0) : 0.0;
  float dI = iceBlock(q), dF = furniture(q), cloth = linen < dF * 1.15 + 0.003 ? 0.0 : 1.0, bed = hollow, coat = sat, bun_ = bun, wool_ = wool, dR = shell(q), dX = fittings(q);
  vec3 s = q + SEED * 3.0;
  vec4 n1 = tex(SKEW * s * 0.31), n2 = tex(SKEW * s.yzx * 1.1);
  vec3 alb; float gloss = 0.15;
  float near = 0.012 + 0.002 * t;
  bool block = dI < dT && dI < dF && dI < dX && dI < max(dR - 0.02, 0.004 + 0.001 * t);

  if (block) { alb = vec3(0.5, 0.62, 0.68); gloss = 1.0; }
  else if (dX < near && dX < dT) {
    alb = vec3(0.13, 0.1, 0.075) * (0.5 + n2.y); gloss = 0.4;
    if (MORE.x < 0.5 && LAMP.x > 0.01 && length(q - LAMP.yzw) < 0.06) own += lampColour() * LAMP.x * 9.0;
  } else if (dT < dF && dT < near) {
    alb = mix(vec3(0.035, 0.04, 0.032), mix(vec3(0.015, 0.0135, 0.0125), vec3(0.007, 0.006, 0.0055), isHair), FORM.y);
    alb = mix(alb, vec3(0.12, 0.05, 0.045), FORM.z * 0.7) * (0.5 + n2.x);
    if (THING.w == 1.0 || THING.w == 3.0) alb = mix(alb, vec3(0.2, 0.17, 0.13) * (0.4 + n2.y), (1.0 - FORM.y) * FORM.x * (THING.w == 1.0 ? smoothstep(1.35, 1.15, (q.y - MORE.z) / max(FORM.x, 0.1)) : 1.0)); // painted wood, but not whoever comes out of it
    if (THING.w == 1.0 && FORM.y < 0.6) { // boards, and years of weather on them
      float g = 1.25 * FORM.x, wide = 0.13 * max(1.0, 0.42 * g);
      vec3 a = q - vec3(THING.x, MORE.z, THING.y);
      a.xz = rot(-THING.z) * a.xz;
      bool top = a.y > 0.7 * g;
      float u = (top ? a.x : a.y) / wide, id = floor(u), side = abs(a.x) > 0.455 * g ? a.z : a.x;
      vec3 v = top ? vec3(a.x * 9.0, a.y * 0.8, a.z * 0.8) : vec3(side * 0.8, a.y * 9.0, id * 0.37);
      float far = smoothstep(1.2, 4.5, t + already); // finer than the picture is, from there
      float grain = mix(tex(v).x, 0.5, far * 0.8) * 0.6 + mix(tex(v * 2.7).y, 0.5, far) * 0.4, joint = smoothstep(0.43, 0.49, abs(fract(u) - 0.5));
      float run = tex(vec3(side * 2.6, a.y * 0.25, 0.4)).z; // where water has run down
      alb = mix(vec3(0.13, 0.125, 0.115), vec3(0.24, 0.23, 0.205), hash(id * 3.1 + SEED)) * (0.35 + 1.1 * grain) * (0.55 + 0.75 * run);
      alb = mix(alb, vec3(0.17, 0.085, 0.05) * (0.4 + grain), smoothstep(0.5, 0.75, run) * 0.5 * float(!top));
      alb *= 1.0 - 0.8 * joint;
      gloss = 0.2;
    }
    if (SHAPE == 5.0) alb = mix(alb, vec3(0.6, 0.66, 0.7), smoothstep(0.35, 0.7, n.y + 0.4 * (n2.z - 0.5)) * (1.0 - uThaw) * (1.0 - FORM.y));
    gloss = 0.35 + 0.4 * FORM.z * (1.0 - FORM.y) + 0.35 * isHair;
    if (own_ < near) alb = vec3(0.016, 0.014, 0.013) * (0.5 + n2.x);
  } else if (dF < near && (SHAPE != 5.0 || dF < dR)) {
    alb = cloth < 0.012 ? vec3(0.4, 0.385, 0.34) : vec3(0.12, 0.09, 0.07);
    if (SHAPE == 5.0 && cloth < 0.012 && FURN.x < 2.5) alb = mix(alb, vec3(0.6, 0.66, 0.7), smoothstep(0.3, 0.8, n.y) * (1.0 - uThaw) * smoothstep(-0.02, 0.07, bed));
    if (cloth < 0.012) alb *= mix(vec3(0.34, 0.38, 0.46), vec3(1), smoothstep(-0.07, 0.06, bed)); // little light gets down there
    if (FURN.x == 8.0 && cloth < 0.012) alb = vec3(0.07, 0.065, 0.06);
    if (coat < dF * 1.15 + 0.003) { alb = mix(mix(vec3(0.011, 0.014, 0.02), hash(floor(q.z / 0.72 + 0.5) + SEED) < 0.35 ? vec3(0.1, 0.013, 0.011) : vec3(0.075, 0.08, 0.085), smoothstep(0.004, -0.004, wool_)), vec3(0.012, 0.008, 0.006), smoothstep(0.012, -0.012, bun_)); cloth = 1.0; }
    alb *= 0.5 + n2.y; gloss = 0.3;
    if (MORE.x > 0.5) { // the glass of the television
      vec3 e = q - vec3(FURN.y, 0, FURN.z);
      e.xz *= rot(FURN.w);
      if (e.z > 0.17 && abs(e.x + 0.04) < 0.2 && abs(e.y - 0.87) < 0.16) {
        float r = hash(dot(floor(e.xy * 130.0), vec2(1.0, 57.0)) + floor(uTime * 24.0));
        own += lampColour() * LAMP.x * (0.3 + 2.4 * r * r) * smoothstep(0.24, 0.1, length(e.xy - vec2(-0.04, 0.87)));
        alb = vec3(0.02); gloss = 0.8;
      }
    }
  } else {
    float line;
    // Where snow meets something the surface leans, and is snow all the same
    alb = wallPaint(q, s, n1, n2, SHAPE == 5.0 && n.y > -0.2 && q.y < floorAt(q) + 0.06 ? 1.0 : n.y, gloss, line);
    vec4 fine = tex(SKEW * s * 4.3) * 0.6 + tex(SKEW * s.zxy * 2.1) * 0.4;
    vec4 grit = tex(SKEW * s * 15.0), dust = tex(SKEW * s.yzx * 43.0);
    float touch = 1.0 - smoothstep(0.35, 1.6, t + already); // what is only seen from as near as this
    float close = 1.0 - smoothstep(0.8, 4.0, t + already);
    float even = SKIN == 1.0 ? 0.3 : SHAPE == 5.0 ? 0.4 : 1.0; // tiles are smooth
    float pool = n.y > 0.7 && SHAPE != 5.0 ? wetness(q) : 0.0;
#ifndef LIGHT
    // Unevenness finer than a pixel would only glitter
    float foot = (t + already) / (uRes.y * uZoom * max(-dot(n, rd), 0.06));
    n = normalize(n + ((fine.xyz - 0.5) * 0.34 * (1.0 - smoothstep(0.012, 0.06, foot)) + (grit.xyz - 0.5) * 0.3 * close + (dust.xyz - 0.5) * 0.5 * touch) * even * (1.0 - 0.94 * pool));
    n = normalize(n - rd * max(dot(n, rd) + 0.05, 0.0)); // still towards the eye
#endif
    alb *= mix(1.0, (0.6 + 0.8 * fine.w) * (1.0 + (grit.w - 0.5) * 0.9 * close) * (1.0 + (dust.w - 0.5) * 1.3 * touch) * (1.0 - 0.55 * touch * smoothstep(0.62, 0.72, grit.y)), even);
    gloss *= mix(1.0, smoothstep(0.35, 0.6, n1.w + 0.3 * (fine.x - 0.5)) * 1.6, even);
    alb = mix(alb, vec3(0.085, 0.07, 0.062) * (0.4 + 1.2 * fine.w), GROWN * 0.85);
    gloss = mix(gloss, 0.75, GROWN);
    float ff = frost(q);
    alb = mix(alb, vec3(0.5, 0.58, 0.62), ff * 0.85); gloss = mix(gloss, 0.8, ff);
    vec2 g = grown(q);
    if (g.x + g.y > 0.01) {
      float v = veins(s);
      alb = mix(alb, vec3(0.06, 0.088, 0.034) * (0.5 + 1.6 * n2.x), smoothstep(0.16, 0.3, g.x + 0.2 * (fine.y - 0.5)));
      alb = mix(alb, vec3(0.05, 0.033, 0.027) * (0.4 + 1.2 * fine.z), smoothstep(0.2, 0.42, g.y * (0.08 + 1.25 * v) + 0.12 * (fine.y - 0.5)));
      gloss = mix(gloss, 0.95, g.y);
      float tuft = tex(SKEW * s * 27.0 + vec3(0, 0.1 * grit.x, 0)).z; // moss is small leaves, from close by
      alb *= mix(1.0, 0.35 + 2.4 * smoothstep(0.3, 0.75, 0.6 * tuft + 0.4 * dust.y), max(0.8 * touch, 0.35 * close) * smoothstep(0.18, 0.32, g.x + 0.2 * (fine.y - 0.5)) * (1.0 - smoothstep(0.2, 0.4, g.y)));
    }
    alb *= 1.0 - 0.55 * pool; gloss = mix(gloss, 1.6, pool);
  }

  float fres = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0);
  float shine = (0.04 + 0.96 * fres) * gloss;
  vec3 from = p + n * 0.03, way, k = vec3(1), lit = vec3(0);
  vec3 about = n; // the side it is lit from
  bool ice = true, skinlit = true;
  int home = C;
  float u = rnd();
  if (block) {
    vec3 r = refract(rd, normalize(n + (n2.xyz - 0.5) * 0.12), 0.78);
    if (dot(r, r) < 0.1) r = rd;
    float glow;
    vec2 deep = inside(q, r, glow);
    vec4 m = tex((s + r * 0.3) * 0.45), cracks = tex((s + r * (0.08 + 0.3 * m.w)) * 0.7);
    float thick = 0.006 + 0.05 * smoothstep(0.45, 0.75, m.z), crack = smoothstep(thick, 0.0, abs(cracks.x - 0.5)) * smoothstep(0.5, 0.75, m.y) * (0.35 + 0.9 * cracks.y);
    float dim = 1.0 - deep.x * exp(-deep.y * 0.75) * 0.93;
    alb *= (0.45 + 0.6 * m.x + 0.5 * crack) * dim;
    own += glow * lampOf() * vec3(1.0, 0.46, 0.13) * 0.9;
    if (u < 0.15) { // off it
      way = reflect(rd, n); k = vec3(shine / 0.15) / max(alb, 0.03); skinlit = false; home = -1;
    } else if (u < 0.45) { // through it
      from = p + r * deep.y; way = rd; ice = false; skinlit = false; home = -1;
      k = (1.0 - deep.x) * exp(-deep.y * vec3(0.7, 0.34, 0.27)) * (1.0 - fres) / 0.3 / max(alb, 0.03);
    } else { // and what the cloud in it scatters, from either side
      k = vec3(1.0 / 0.55);
      if (rnd() < 0.45) {
        float w = 0.1;
        for (int i = 0; i < 8; i++) { float e = iceBlock(q - n * w, false); if (e > 0.01) break; w += max(-e, 0.08); }
        about = -n; from = p - n * (w + 0.04);
        k *= exp(-w * vec3(0.6, 0.3, 0.24)) * 2.0;
      }
    }
  } else {
    float p1 = gloss > 0.3 && full ? clamp(shine * 3.0, 0.1, 0.5) : 0.0;
    if (u < p1) {
      way = normalize(reflect(rd, n) + ball() * 0.22 * max(1.0 - gloss, 0.0) + n * 0.02);
      k = vec3(min(shine, 1.0) / p1) / max(alb, 0.02); skinlit = false; home = -1;
    } else k = vec3(1.0 / (1.0 - p1));
    if (dT < near) {
      float glow = THING.w == 1.0 ? mix(0.12, 1.0, smoothstep(1.2, 4.0, t)) : 1.0;
      if (THING.w == 1.0 && FORM.x > 2.0) { // curtains, a lamp somewhere behind them, and now and then somebody
        vec3 h = q - vec3(THING.x, MORE.z, THING.y);
        h.xz *= rot(THING.z);
        h /= FORM.x * 1.25;
        vec2 g = vec2(abs(h.x) - 0.22, h.y - 0.42);
        glow *= mix(0.55, 0.13, smoothstep(0.018, 0.05, abs(g.x) + 0.16 * g.y + 0.01 * sin(g.x * 420.0))) * (0.5 + 0.9 * exp(-90.0 * dot(g - vec2(0.02, -0.03), g - vec2(0.02, -0.03))));
        glow *= 0.12 + 0.88 * smoothstep(0.03, 0.045, length((h.xy - vec2(-uPass * 0.2, 0.36)) * vec2(1.0, 0.42)));
      }
      own += exp(-max(lights, 0.0) * 95.0) * lamp * vec3(1.0, 0.45, 0.13) * 7.0 * glow;
    }
  }
#ifndef LIGHT
  // In a reflection there is no second pass to do it
  if (full) skinlit = false; else
#endif
  if (skinlit) {
    way = normalize(about + ball() * 0.998);
  }
  skin = alb;
#ifndef LIGHT
  if (SHAPE != 5.0 || !full) own += alb * sunlight(q, n) * (block ? 0.6 : 1.0);
#endif
  // Under the water line: light moving on things
  if (p.y < LEVEL) {
    float a = tex(vec3(q.xz * 0.6 + uTime * 0.02, uTime * 0.03)).x, b = tex(vec3(q.zx * 0.7 - uTime * 0.016, 0.4 + uTime * 0.021)).y;
    float c = tex(vec3(q.zx * 1.7 + a * 0.3, 0.2 - uTime * 0.04)).z, wide = tex(vec3(q.xz * 0.16, uTime * 0.012)).w;
    float ripple = 0.72 + (0.7 * exp(-abs(a - b) * 13.0) + 0.45 * exp(-abs(c - b) * 9.0)) * smoothstep(0.3, 0.7, wide) + 0.25 * wide;
    skin *= ripple; own *= ripple;
  }
#ifdef LIGHT
  lit = follow(from, way, about, home, uBounces, ice, skinlit);
#else
  if (!full) lit = follow(from, way, about, home, 1, ice, skinlit);
#endif
  return min(lit * k, vec3(full ? 20.0 : 1.5));
}

vec2 folded(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  return n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
}

void toss(ivec2 at) {
  dice = uint(at.x) * 1973u + uint(at.y) * 9277u * 4096u + uint(uFrame) * 26699u + 1u;
  rnd(); dice ^= dice >> 15u; rnd();
}

#ifdef LIGHT
void main() {
  ivec2 at = min(ivec2(gl_FragCoord.xy) * ivec2(3, 2) + uPart, ivec2(uRes) - 1);
  toss(at);
  float t = texelFetch(uDeep, at, 0).a * 32.0;
  oLight = vec4(0, 0, 0, 1);
  if (t > FAR - 0.6) return;
  vec2 jitter = vec2(hash(uFrame), hash(uFrame + 7.0)) - 0.5;
  vec3 rd = uLook * normalize(vec3((vec2(at) + 0.5 + jitter - 0.5 * uRes) / uRes.y, uZoom)), p = uCam, a, b, n;
  enter(0);
  walk(p, rd, t);
  known = vec3(texelFetch(uSkin, at, 0).a, texelFetch(uOwn, at, 0).a, 0);
  known.z = 1.0 - abs(known.x) - abs(known.y);
  known.xy -= vec2(known.x < 0.0 ? -1.0 : 1.0, known.y < 0.0 ? -1.0 : 1.0) * max(-known.z, 0.0);
  known = normalize(known);
  known.xz = quarter(known.xz, TURNED);
  vec3 light = shade(p, rd, t, true, a, b, n);
  oLight.rgb = max(light, 0.0); // if it is a number at all is asked in the next pass: asked here, it doubles the time for a picture
}
#else
void main() {
  toss(ivec2(gl_FragCoord.xy));
  float seed = fract(sin(dot(gl_FragCoord.xy + fract(uFrame * 0.618) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 jitter = vec2(hash(uFrame), hash(uFrame + 7.0)) - 0.5;
  vec2 uv = (gl_FragCoord.xy + jitter - 0.5 * uRes) / uRes.y;
  vec3 look = uLook * normalize(vec3(uv, uZoom));
  enter(0);
  bool under = uCam.y < LEVEL;

  // What the eye meets, and then, if that is water or the window of the small house, what is seen in it
  vec3 p = uCam, rd = look, skin, col, unfolded, pw, dw;
  float t, tw, reach, second = 1.0;
  bool sky, surface, within = false;
  float warm = 0.0;
  float above = 0.35 + 0.9 * smoothstep(-0.5, 0.7, look.y);
  vec3 murk = uSky * vec3(0.014, 0.027, 0.024) + uNear * 0.2;
  vec3 there = vec3(0), onIt = vec3(0);
  for (int go = ZERO; go < 2; go++) {
    bool first = go == 0;
    if (within) { peep = true; C = -1; enter(0); }
    wraith = !first && !within && dot(uGhost.zw, uGhost.zw) > 0.1;
    float far = march(p, rd, first ? FAR - 1.0 : 14.0, first ? 110 : within ? 70 : 40);
    bool up_ = open_;
    vec3 n = -rd, k = vec3(0), e = up_ ? skyAbove(rd) : uNear * 0.35;
    if (first) { sky = up_; t = far; tw = wT; pw = wP; dw = wD; surface = tw < t; }
    int cw = wC, cp = C;
    vec3 l = vec3(0);
    int times = within ? 6 : 1;
    if (far < (first ? FAR - 0.6 : 14.0)) for (int i = ZERO; i < times; i++) { enter(cp); l += shade(p, rd, far, first, k, e, n) / float(times); }
    if (!first) {
      vec3 back = fogged(e, min(far, 20.0));
      onIt = l; there = k * second * exp(-min(far, 20.0) * min(far, 20.0) * 0.0042);
      if (within) { vec3 lamplit = vec3(1.9, 1.4, 0.9) * (1.0 + 5.0 * uLoose); there *= lamplit; back = back * lamplit + vec3(0.02, 0.01, 0.004) * (1.0 - 0.8 * uLoose); }
      col = mix(col, back, second); skin *= 1.0 - second;
      break;
    }
    skin = k; col = e;
    unfolded = vec3(quarter(n.xz, -TURNED), n.y).xzy;
    second = 0.0;
    warm = amber;
    if (t >= FAR - 0.6) t = 30.0;
    else if (pane && cp == 0 && t < 4.5 && !surface) {
      // The room again, the other way round, and whoever is looking, from the far side of it
      within = true;
      second = smoothstep(4.5, 3.0, t);
      float g = 1.25 * FORM.x, s = 0.85 * min(W, D) / (0.46 * g);
      vec3 c = p - vec3(THING.x, BASE + MORE.z, THING.y);
      float when = uTime * 0.21 + SEED * 7.0;
      c.y -= loose() * (0.5 + 0.22 * sin(when));
      c = drift(c, when);
      vec3 a = c / g;
      a.xz = rot(-THING.z) * a.xz;
      vec3 o = c - vec3(rot(THING.z) * (g * vec2(0.22, 0.34) * sign(a.xz)), 0.42 * g).xzy;
      p = vec3(-clamp(c.x * s, 0.4 - W, W - 0.4), BASE + min(1.7, H - 0.4), -clamp(c.z * s, 0.4 - D, D - 0.4));
      vec3 to = vec3(uCam.x, uCam.y - 0.42, uCam.z) - p;
      p += to * max(0.0, 1.0 - 2.7 / length(to));
      vec3 f = normalize(to), right = normalize(vec3(f.z, 0, -f.x));
      rd = normalize(f + (right * (dot(o, uLook[0]) - 0.036 * g) + vec3(0, o.y, 0)) * 2.9 / g);
    }
    reach = t;
    if (surface) {
      vec2 w = pw.xz * 0.5;
      vec3 a = tex(vec3(w + uTime * 0.02, uTime * 0.035)).xyz - 0.5, b = tex(vec3(w * 2.3 - uTime * 0.03, uTime * 0.05)).xyz - 0.5;
      float calm = 0.05 + 0.13 * uThaw;
      enter(cw);
      vec2 drop_ = vec2(0);
      if (PUDDLE.w > 1.5) for (float i = 0.0; i < 3.0; i++) { // rain on it
        vec2 g = pw.xz * 2.2 + i * 0.37, id = floor(g);
        float when = fract(uTime * 0.9 + hash(dot(id, vec2(1.0, 57.0)) + i)), r = length(fract(g) - 0.5);
        drop_ += normalize(fract(g) - 0.501) * smoothstep(0.06, 0.0, abs(r - when * 0.5)) * (1.0 - when) * 0.35;
      }
      // Of ripples smaller than a pixel nothing is left but their middle, which is flat
      float foot = tw / (uRes.y * uZoom * max(abs(dw.y), 0.02));
      drop_ *= 1.0 - smoothstep(0.008, 0.035, foot); b *= 1.0 - smoothstep(0.012, 0.05, foot); a.xy *= 1.0 - 0.85 * smoothstep(0.03, 0.12, foot);
      // Ripples too small to see spread what is reflected, the more the further it is
      vec2 fine = (vec2(rnd(), rnd()) + vec2(rnd(), rnd()) - 1.0) * (0.004 + 0.012 * uThaw) * clamp(-dw.y * 2.5 - 0.15, 0.0, 1.0) / (1.0 + 0.05 * tw * tw); // seen along the water it would only glitter
      vec3 up = normalize(vec3((a.x + b.x * 0.5) * calm + drop_.x + fine.x, 1.0, (a.y + b.y * 0.5) * calm + drop_.y + fine.y));
      // It has no light of its own: only what comes in by the window, or from the lamp, and near it
      vec3 q = pw - vec3(0, BASE, 0), hang = q - LAMP.yzw;
      float day = SHAPE == 5.0 ? 1.0 : WIN.x != 0.0 ? 0.25 + 0.75 * exp(-0.3 * dot(q.xz - vec2(WIN.x * W * 0.3, WIN.y), q.xz - vec2(WIN.x * W * 0.3, WIN.y))) : 0.07;
      vec3 bulb_ = lampColour() * LAMP.x / (0.6 + dot(hang, hang));
      if (!under) {
        vec3 clear = exp(-(t - tw) * vec3(1.5, 0.85, 0.95));
        col = mix(murk * day + bulb_ * vec3(0.02, 0.024, 0.016), col, clear); skin *= clear;
        rd = reflect(dw, up); p = pw + vec3(0, 0.012, 0);
        rd.y = abs(rd.y) + 0.004;
        second = 0.04 + 0.96 * pow(1.0 - clamp(dot(up, -dw), 0.0, 1.0), 4.0);
        reach = already = tw;
      } else {
        col = mix(col, (uSky * 0.4 + uNear) * (0.12 + 0.88 * day) + bulb_ * (0.25 + a.x), 0.35 + a.x); skin *= 0.65 - a.x;
      }
    }
    if (second <= 0.0) break;
  }
  if (peep) C = -1;
  peep = wraith = false;
  enter(0);
  if (under) {
    float d = min(surface ? tw : t, 24.0);
    vec3 dye = mix(vec3(0.5, 0.95, 0.9), vec3(1.25, 0.95, 0.62), warm), thin = exp(-d * mix(vec3(0.42, 0.2, 0.21), vec3(0.15), warm));
    skin *= dye * thin; there *= dye * thin;
    col = mix(murk * 1.1 * above, col * dye, thin);
  } else if (!sky) { float d = min(reach, 24.0); col = fogged(col, d); skin *= exp(-d * d * 0.0042); there *= exp(-d * d * 0.0042); }

  // Air: the light of the windows and the lamps, on dust or on snow
  enter(0);
  vec3 air = vec3(0), pp = uCam, rr = look, motes[13];
  float sum = 0.0, len = min(reach, 13.0), sums[13]; int in_[13];
  // Evenly among each nine neighbours and in time: by chance alone it leaves black dots, and in the same order everywhere it leaves stripes
  vec2 nine = floor(gl_FragCoord.xy / 3.0), in9 = floor(gl_FragCoord.xy) - nine * 3.0;
  float deal = hash(dot(nine, vec2(1.0, 317.0))), turn_ = floor(deal * 6.0);
  float card = mod((in9.x + 3.0 * in9.y) * (turn_ < 3.0 ? turn_ * 1.0 + (turn_ == 2.0 ? 2.0 : 1.0) : turn_ < 5.0 ? turn_ + (turn_ == 3.0 ? 2.0 : 3.0) : 8.0) + floor(fract(deal * 77.0) * 9.0), 9.0);
  float even = fract((card + 0.5) / 9.0 + mod(uFrame, 512.0) * 0.61803399);
  float gone = 0.0;
  for (int i = 0; i < 13; i++) {
    // Closer together near the eye: through a door one sees far, and a shaft on this side of it must not fall between two steps
    float a = (float(i) + even) / 13.0, to = len * a * sqrt(a), dt = len * 1.5 * sqrt(a) / 13.0;
    walk(pp, rr, to - gone);
    gone = to;
    vec3 q = vec3(pp.x, pp.y - BASE, pp.z);
    float m = 0.12 + smoothstep(0.35, 0.75, tex(pp * 0.09 + vec3(SEED, -uTime * 0.006, uTime * 0.004)).x);
    if (SHAPE != 5.0) {
      float w = beam(q) * m * 0.12 * dt * exp(-gone * 0.09) * smoothstep(0.0, 2.2, gone); // not on the eye itself
      sum += w;
    }
    sums[i] = sum; motes[i] = q; in_[i] = C;
    if (LAMP.x > 0.01) { vec3 e = q - LAMP.yzw; air += lampColour() * LAMP.x * 0.012 * dt / (0.012 + dot(e, e) * (1.0 + dot(e, e))); }
  }
  // Which part of a shaft is asked if the sun gets there goes round evenly, among neighbours and in time; by chance, it leaves black dots
  float pick = sum * fract(even * 13.0 + 0.5);
  sum /= 1.0 + 5.0 * sum; // from within, a shaft of light is not a wall of it
  if (sum > 0.002) {
    int i = 0;
    for (; i < 12; i++) if (sums[i] > pick) break;
    enter(in_[i]); air += uSky * sum * visible(motes[i], sunDir(), 9.0, true);
  }
  enter(0);
  pp = uCam; rr = look; gone = 0.0;
  for (int i = 0; i < 9; i++) {
    float d = 0.7 + 0.62 * float(i);
    if (d > min(reach, t)) break;
    walk(pp, rr, d - gone); gone = d;
    vec3 q = vec3(pp.x, pp.y - BASE, pp.z);
    float snow = PUDDLE.w == 1.0 ? 1.0 : 0.0, rain = PUDDLE.w == 2.0 ? 1.0 : 0.0;
    if (snow + rain == 0.0 && i > 3) continue;
    vec3 g = pp * (rain > 0.0 ? vec3(9.0, 0.9, 9.0) : vec3(5.0));
    g += snow > 0.0 ? vec3(sin(uTime * 0.6 + g.y * 0.3) * 0.5, uTime * 3.2, uTime * 0.5) : rain > 0.0 ? vec3(0, uTime * 6.5, 0) : vec3(sin(uTime * 0.2) * 0.4, under ? -uTime * 0.05 : uTime * 0.22, uTime * 0.07);
    vec3 id = floor(g);
    float h = hash(dot(id, vec3(1.0, 57.0, 113.0)));
    if (h > 0.5) continue;
    vec3 o = 0.25 + 0.5 * vec3(h * 2.0, fract(h * 37.0), fract(h * 91.0));
    vec3 e = fract(g) - o;
    float speck = rain > 0.0 ? smoothstep(0.05, 0.0, length(e.xz)) * smoothstep(0.4, 0.0, abs(e.y)) * 0.12 : smoothstep(snow > 0.0 ? 0.09 : 0.045, 0.0, length(e));
    vec3 l = uSky * (0.05 + 0.6 * beam(q)) + uNear;
    if (LAMP.x > 0.01) { vec3 b = q - LAMP.yzw; l += lampColour() * LAMP.x * 0.5 / (0.3 + dot(b, b)); }
    col += speck * l * (snow > 0.0 ? 1.6 : 1.0);
  }
  col += air;

  vec2 f = folded(unfolded);
  // As above, whether these are numbers is asked later
  oLight = vec4(max(onIt, 0.0), min(t, 30.0) / 32.0);
  oThere = vec4(there, 1);
  oSkin = vec4(skin, f.x);
  oOwn = vec4(max(col, 0.0), f.y);
}
#endif`;
// Twice the same rooms: once what each pixel sees, once what light gets there, for one pixel in six at a time.
export const scene = seen(false);
export const paths = seen(true);
