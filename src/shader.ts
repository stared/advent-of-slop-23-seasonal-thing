// The place. Everything visible is a distance field: rooms in a row, ice, water, and what is in the ice.

export const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const CELLS = 7;
export const SPOTS = 10;

// Twice the same scene: once what each pixel sees, once (light) what light gets there, for one pixel in six at a time.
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
layout(location = 0) out vec4 oLight; // how far it is, in the alpha
layout(location = 1) out vec4 oSkin;  // what the surface makes of it
layout(location = 2) out vec4 oOwn;   // light that is not from a surface being lit; the normal is in the two alphas
#endif

uniform vec2 uRes;
uniform float uTime, uFrame;
uniform vec3 uCam;
uniform mat3 uLook;
uniform float uZoom;
uniform float uThaw;    // 0 frozen, 1 drowned
uniform float uWater;   // height of the water
uniform float uBend;    // how far the row of rooms has stopped being straight
uniform float uSeen;    // how much has been looked at
uniform float uPass;    // something going by outside
uniform vec3 uSky, uFar, uNear;
uniform int uBase;
uniform vec4 uA[${CELLS}];   // x, z, facing, ice
uniform vec4 uB[${CELLS}];   // fir, figure, branching, lights
uniform vec4 uC[${CELLS}];   // side of the window, furniture, where, bulb
uniform vec4 uSpot[${SPOTS}]; // where the gaze stayed; w > 0 moss, w < 0 sinew
uniform float uOther[${CELLS}]; // how much of a room was grown rather than built
uniform float uMany[${CELLS}];  // how many more there are, before and behind
uniform float uLoose;   // under water nothing is held down
uniform float uLean;    // it moves as the visitor moves, later
uniform vec2 uSize[${CELLS}];  // half the width, and the height
uniform float uWhat[${CELLS}]; // 0 fir, 1 house, 2 dog, 3 door, 4 child, 5 nothing
uniform sampler3D uNoise;
uniform int uBounces;

const float L = 7.0;
float W = 2.5, H = 3.3; // of the room last asked about: cellOf() sets them
const float WY = 1.85;
const float WR = 0.78;
const mat3 SKEW = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

float slack = 0.0; // while marching: how much relief a wall may turn out to have
float tip; // distance to the nearest small light, set by thing()

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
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
float bend(float z) { return uBend * (sin(z * 0.21) * 1.4 + sin(z * 0.083 + 1.0) * 2.0 - sin(1.0) * 2.0); }
int cellOf(float z) {
  int c = clamp(int(floor(z / L)) - uBase, 0, ${CELLS - 1});
  W = uSize[c].x; H = uSize[c].y;
  return c;
}

float fir(vec3 p, float g) {
  float top = 2.25 * g;
  if (g < 0.03) return 9.0;
  float d = rod(p, vec3(0), vec3(0, top, 0), 0.03 * g * (1.15 - p.y / top));
  float gap = 0.2 * g;
  float row = clamp(round((p.y + 0.06) / gap), 2.0, 10.0);
  for (float k = -1.0; k <= 1.0; k++) {
    float r = clamp(row + k, 2.0, 10.0);
    float y = r * gap;
    float reach = (1.0 - y / (top * 1.04)) * 0.82 * g;
    float turn = hash(r) * 6.28;
    float a = atan(p.z, p.x) + turn;
    float n = 7.0;
    float id = round(a / 6.2832 * n);
    a -= id * 6.2832 / n;
    float len = length(p.xz);
    vec3 q = vec3(cos(a) * len, p.y - y, sin(a) * len);
    float far = reach * (0.75 + 0.35 * hash(r * 7.0 + mod(id, n)));
    float along = clamp(q.x / max(far, 0.01), 0.0, 1.0);
    vec3 c = vec3(along * far, -0.3 * far * along * along, 0.0);
    vec3 e = q - c;
    d = min(d, length(e * vec3(1.0, 1.35, 0.55)) - (0.033 * (1.0 - along * 0.8) + 0.02 * (tex(p * 2.6).x - 0.5)) * g);
    if (hash(r * 3.0 + mod(id, n) * 11.0) > 0.7) tip = min(tip, length(q - vec3(far, -0.3 * far - 0.03, 0.0)));
  }
  return d * 0.6;
}

// A small house, with somebody in
float house(vec3 p, float g) {
  p /= g;
  float d = box(p - vec3(0, 0.36, 0), vec3(0.46, 0.36, 0.34));
  vec3 r = vec3(p.x, p.y - 0.72, abs(p.z));
  float roof = max(dot(r.yz, vec2(0.77, 0.64)) - 0.245, max(abs(p.x) - 0.54, -r.y - 0.06));
  d = min(d, roof);
  d = min(d, box(p - vec3(0.22, 1.05, 0.08), vec3(0.055, 0.17, 0.055)));
  vec3 w = vec3(abs(p.x) - 0.22, p.y - 0.42, abs(p.z) - 0.34);
  tip = min(tip, box(w, vec3(0.05, 0.075, 0.004)) * g);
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

float hair; // set by figure(): below zero where it is hair
float figure(vec3 p, float g, float wrong) {
  float up = clamp(p.y / 1.4, 0.0, 1.0);
  p.x -= (sin(uTime * 0.35) * 0.02 + uLean) * up * up;
  p.z -= 0.07 * up * up * up;                       // stooped
  p.y += p.x * 0.09 * up;                           // one shoulder lower
  vec4 cloth = tex(vec3(p.x * 1.5, p.y * 0.22, p.z * 1.5) + 0.2), strand = tex(vec3(p.x * 5.0, p.y * 0.35, p.z * 5.0));
  float fold = (cloth.x - 0.5) * mix(0.16, 0.05, up) + (strand.y - 0.5) * 0.02;
  float d = length(vec3(p.x, p.y - clamp(p.y, 0.0, 1.26), p.z * 1.4)) - mix(0.25, 0.145, smoothstep(0.0, 0.8, up)) - fold;
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float low = p.x > 0.0 ? 0.0 : 0.05 + wrong * 0.3;  // the arms are not the same
  d = smin(d, rod(q, vec3(0, 1.36, 0), vec3(0.165, 1.31, 0.01), 0.066), 0.12);
  float arm = rod(q, vec3(0.195, 1.28, 0.01), vec3(0.225, 0.99 - low * 0.4, 0.0), 0.05) - fold * 0.35;
  arm = smin(arm, rod(q, vec3(0.225, 0.99 - low * 0.4, 0.0), vec3(0.2, 0.74 - low, 0.05), 0.041) - fold * 0.35, 0.05);
  arm = smin(arm, rod(q, vec3(0.2, 0.72 - low, 0.055), vec3(0.19, 0.6 - low * 1.4, 0.07), 0.02), 0.03);
  d = smin(d, arm, 0.035);
  d = smin(d, rod(p, vec3(0, 1.3, 0), vec3(0.012, 1.5, 0.06), 0.07), 0.05);
  float h = length((p - vec3(0.012, 1.53, 0.07)) * vec3(1.08, 0.86, 0.92)) - 0.098;
  vec3 b = p - vec3(0.0, 0.0, -0.045);
  float fall = clamp((1.56 - b.y) / 0.52, 0.0, 1.0);  // it hangs down the back
  float hang = length(vec3(b.x * 0.9, b.y - clamp(b.y, 1.04, 1.52), b.z * 1.5)) - mix(0.088, 0.115, fall) * (1.0 - 0.45 * smoothstep(0.7, 1.0, fall));
  h = smin(h, hang, 0.05) - (strand.x - 0.5) * 0.045 - (cloth.y - 0.5) * 0.03;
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

float thing(vec3 p, int c) {
  vec4 a = uA[c], b = uB[c];
  p -= vec3(a.x, 0.0, a.y);
  float when = uTime * 0.21 + float(c + uBase) * 2.1;
  p.y -= uLoose * (0.5 + 0.22 * sin(when));
  float place = uMany[c] > 0.5 ? clamp(round(p.z / 0.95), -uMany[c], uMany[c]) : 0.0;
  p.z -= place * 0.95;
  when += place * 0.7;
  // Nothing is worked out in detail from further than it matters
  float kind = uWhat[c], big = b.x < 0.04 || kind > 3.5 ? 0.0 : kind < 0.5 ? 0.95 * b.x : kind < 1.5 ? 0.85 * b.x : 0.62 * b.x;
  float up = b.x < 0.04 || kind > 3.5 ? 0.0 : kind < 0.5 ? 2.3 * b.x : kind < 1.5 ? 1.55 * b.x : kind < 2.5 ? 1.15 * b.x : 2.15 * b.x;
  if (b.y > 0.02) { big = max(big, 0.6); up = max(up, 2.05); }
  if (b.z > 0.04) { big = max(big, 1.5); up = max(up, 3.6); }
  tip = 9.0;
  if (big == 0.0) return 9.0;
  big += 0.6 * uLoose;
  vec2 off = vec2(length(p.xz) - big, p.y - up - 0.5 * uLoose);
  float wide = max(off.x, off.y) > 0.0 ? length(max(off, 0.0)) : -1.0;
  if (wide > 0.25) return wide;
  p.xy *= rot(uLoose * 0.2 * sin(when * 0.8 + 1.0));
  p.yz *= rot(uLoose * 0.24 * cos(when * 0.7));
  p.xz *= rot(a.z);
  float what = uWhat[c], d = 9.0;
  if (b.x > 0.04) {
    if (what < 0.5) d = fir(p, b.x);
    else if (what < 1.5) d = house(p, b.x * 1.25);
    else if (what < 2.5) d = dog(p, b.x * 1.05);
    else if (what < 3.5) d = ajar(p, b.x);
  }
  float only = tip;
  float tall = what > 3.5 && what < 4.5 ? 0.64 : 1.0;
  if (what > 0.5 && what < 3.5) tall = max(0.3, smoothstep(-0.1, 0.65, b.y)); // it gets up
  if (b.y > 0.02) d = smin(d, figure(p / tall, b.y, b.z) * tall, 0.1);
  if (b.z > 0.04) d = smin(d, branching(p, b.z), 0.07);
  tip = only;
  return d;
}

float iceBlock(vec3 p, int c) {
  float i = uA[c].w;
  if (i < 0.04) return 9.0;
  p -= vec3(uA[c].x, 0.0, uA[c].y);
  float d = box(p - vec3(0, 1.12 * i * sqrt(i), 0), vec3(0.62, 1.2 * i * sqrt(i), 0.55) * mix(vec3(1), vec3(0.95 + 0.6 * hash(float(c + uBase) + 0.5), 0.72 + 0.4 * hash(float(c + uBase) + 9.5), 1.15), min(uWhat[c], 1.0)) * vec3(0.45 + 0.55 * i, 1, 0.45 + 0.55 * i)) - 0.18 * min(1.0, i * 2.5);
  if (d > 0.5) return d;
  vec4 n = tex(p * 0.22 + float(c + uBase) * 0.37);
  vec4 m = tex(p * vec3(0.7, 0.25, 0.7) + 0.5);
  return (d + ((n.x - 0.5) * 0.75 + (m.y - 0.5) * 0.18) * min(1.0, 0.25 + i)) * 0.7;
}

float furniture(vec3 p, int c) {
  float kind = uC[c].y;
  if (kind < 0.5) return 9.0;
  float where = uC[c].z;
  p -= vec3(sign(where) * 1.35, 0.0, (abs(where) - 0.5) * 4.0);
  if (kind > 3.5) { p.y = H - p.y; kind -= 3.0; } // on the ceiling, as if it had always been there
  float b = length(p.xz) - (kind < 1.5 ? 0.42 : kind < 2.5 ? 1.2 : 0.68) - uLoose * 0.8;
  if (uLoose == 0.0) b = max(b, p.y - 1.1);
  if (b > 0.2) return b;
  float when = uTime * 0.17 + where * 9.0;
  p.y -= uLoose * (0.9 + 0.3 * sin(when));
  p.xy *= rot(uLoose * (0.5 + 0.3 * sin(when * 0.7)));
  p.yz *= rot(uLoose * 0.5 * cos(when * 0.6));
  p.xz *= rot(kind > 1.5 && kind < 2.5 ? where * 0.5 : where * 9.0);
  if (kind < 1.5) { // chair
    vec3 q = vec3(abs(p.x), p.yz);
    float d = box(p - vec3(0, 0.46, 0), vec3(0.21, 0.018, 0.2));
    d = min(d, rod(q, vec3(0.19, 0, 0.18), vec3(0.19, 0.46, 0.18), 0.016));
    d = min(d, rod(q, vec3(0.19, 0, -0.2), vec3(0.18, 0.98, -0.24), 0.016));
    d = min(d, box(p - vec3(0, 0.88, -0.235), vec3(0.18, 0.06, 0.01)));
    return min(d, box(p - vec3(0, 0.68, -0.225), vec3(0.18, 0.025, 0.01)));
  }
  if (kind < 2.5) { // iron bed
    vec3 q = vec3(abs(p.x), p.y, p.z);
    vec4 crease = tex(p * vec3(1.1, 0.3, 0.8) + where);
    float d = box(p - vec3(0, 0.42, 0), vec3(0.4, 0.06, 0.92)) - 0.05;
    d = smin(d, length((p - vec3(0, 0.54, -0.68)) * vec3(0.8, 1.9, 1.2)) * 0.5 - 0.1, 0.09);
    d = (d - 0.05 * (crease.x - 0.4) * smoothstep(0.35, 0.5, p.y)) * 0.85;
    vec3 e = vec3(p.x, p.y, abs(p.z) - 0.98);
    d = min(d, rod(vec3(abs(e.x), e.yz), vec3(0.42, 0, 0), vec3(0.42, 1.0, 0), 0.022));
    d = min(d, rod(e, vec3(-0.42, 1.0, 0), vec3(0.42, 1.0, 0), 0.02));
    float bar = clamp(round(e.x / 0.14), -2.0, 2.0) * 0.14;
    d = min(d, rod(e, vec3(bar, 0.45, 0), vec3(bar, 1.0, 0), 0.01));
    return d;
  }
  // table, and a cup on it
  float d = box(p - vec3(0, 0.74, 0), vec3(0.5, 0.02, 0.34));
  vec3 q = vec3(abs(p.x), p.y, abs(p.z));
  d = min(d, rod(q, vec3(0.45, 0, 0.29), vec3(0.45, 0.74, 0.29), 0.022));
  return min(d, rod(p, vec3(0.2, 0.79, 0.1), vec3(0.2, 0.84, 0.1), 0.035));
}

// x: moss, y: sinew
vec2 grown(vec3 p) {
  vec2 g = vec2(0);
  for (int i = 0; i < ${SPOTS}; i++) {
    float w = uSpot[i].w;
    vec3 e = p - uSpot[i].xyz;
    float k = abs(w) * exp(-dot(e, e) / (0.15 + 1.6 * abs(w)));
    if (w > 0.0) g.x += k; else g.y += k;
  }
  vec4 n = tex(p * 0.37);
  return min(g * (0.25 + 1.5 * smoothstep(0.3, 0.7, n.zw)), 1.0);
}
float veins(vec3 p) {
  vec4 n = tex(p * 0.16), m = tex(p * 0.41 + 0.3);
  float a = 1.0 - abs(n.x - 0.5) * 9.0, b = 1.0 - abs(m.y - 0.5) * 7.0;
  return max(max(a, 0.0), max(b, 0.0) * 0.6);
}
float frost(vec3 p) {
  float cold = 1.0 - smoothstep(0.0, 0.75, uThaw);
  float n = tex(p * 0.11).x * 0.65 + tex(p * 0.33).y * 0.35;
  float low = exp(-p.y * 1.3) + 0.6 * exp(-(H - p.y) * 1.8);
  return smoothstep(0.62, 0.3, n - 0.32 * cold - 0.12 * low * cold) * cold;
}

float shell(vec3 p, int c, float lz) {
  float side = W - abs(p.x);
  if (sign(p.x) == uC[c].x) {
    float ring = length(vec2(lz, p.y - WY)) - WR;
    side = min(max(side, -ring), W + 0.35 - abs(p.x));
  }
  float o = uOther[c];
  float d = min(side, min(p.y, H - p.y));
  if (o > 0.02) {
    // Vaulted, ribbed: closer to the inside of something
    float arch = W + 0.12 - length(vec2(p.x, max(p.y - 0.75, 0.0) * (W + 0.12) / (H - 0.8)));
    float rib = pow(abs(cos(p.z * 3.1416 * 0.857 + sin(p.y * 1.7) * 0.25)), 4.0);
    if (sign(p.x) == uC[c].x) rib *= smoothstep(0.0, 0.5, length(vec2(lz, p.y - WY)) - WR);
    float grownSide = smin(arch, p.y + 0.02, 0.9) - 0.34 * rib * smoothstep(-0.2, 0.9, p.y) + 0.1 * sin(p.z * 2.1 + p.y * 3.0) * 0.4;
    if (sign(p.x) == uC[c].x) grownSide = max(grownSide, -(length(vec2(lz, p.y - WY)) - WR));
    d = mix(d, smin(grownSide, d + 0.3, 0.3), o);
  }
  float across = L * 0.5 - abs(lz) - 0.16;
  vec2 door = abs(vec2(p.x, p.y - 1.0)) - vec2(0.68, 1.28);
  float gate = length(max(door, 0.0)) + min(max(door.x, door.y), 0.0);
  return min(d, max(across, -gate));
}

float map(vec3 p) {
  p.x -= bend(p.z);
  int c = cellOf(p.z);
  float lz = p.z - (float(c + uBase) + 0.5) * L;
  float d = shell(p, c, lz);
  float rim = 1.0; // nothing grows over the glass
  if (sign(p.x) == uC[c].x) rim = smoothstep(0.02, 0.3, length(vec2(lz, p.y - WY)) - WR);
  vec2 jamb = abs(vec2(p.x, p.y - 1.0)) - vec2(0.68, 1.28);
  if (L * 0.5 - abs(lz) < 0.45) rim *= mix(0.2, 1.0, smoothstep(0.02, 0.35, length(max(jamb, 0.0))));
  if (d >= 0.35) d -= slack;
  else if (abs(p.x) < W) {
    vec4 n = tex(p * 0.27);
    d -= frost(p) * (0.05 + 0.2 * n.z) * rim;
    d += (n.w - 0.5) * 0.03;
    vec2 g = grown(p);
    if (g.x + g.y > 0.02) {
      d -= g.y * veins(p) * 0.15 * rim;
      d -= g.x * (0.02 + 0.09 * tex(p * 1.3).x + 0.05 * tex(p * 4.0).y) * rim;
    }
  }
  vec3 q = vec3(p.x, p.y, lz);
  d = min(d, furniture(q, c));
  d = min(d, thing(q, c));
  d = min(d, iceBlock(q, c));
  // The cell next door may be nearer than anything in this one.
  return min(d, max(L * 0.5 - abs(lz), 0.0) + 0.12);
}

float march(vec3 ro, vec3 rd, float t, float far, int steps) {
  slack = 0.26;
  for (int i = 0; i < steps; i++) {
    float d = map(ro + rd * t);
    if (d < 0.0012 * t + 0.0008) break;
    t += d * 0.82;
    if (t > far) break;
  }
  slack = 0.0;
  return t;
}

vec3 normal(vec3 p, float e) {
  vec2 k = vec2(1, -1);
  return normalize(vec3(0, 1e-6, 0) + k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e)
    + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e));
}

vec3 sunDir(int c) { return normalize(vec3(uC[c].x, 0.5, -0.36)); }

// How much of the light of the window reaches q (in its own room)
float beam(vec3 q, int c) {
  float s = uC[c].x;
  if (s == 0.0) return 0.0;
  vec3 l = sunDir(c);
  float t = (W * s - q.x) / l.x;
  if (t < 0.0) return 0.0;
  vec2 h = vec2(q.z, q.y - WY) + l.zy * t;
  float in1 = smoothstep(WR, WR - 0.16 - 0.03 * t, length(h));
  float bars = smoothstep(0.02, 0.05 + 0.02 * t, min(abs(h.x), abs(h.y)));
  float pass = smoothstep(0.2, 0.75, abs(h.x + uPass) + 0.25 * h.y);
  return in1 * bars * pass;
}

vec3 bulbAt(int c) { return vec3(sin(uTime * 0.6 + float(c + uBase)) * 0.09, 2.35, cos(uTime * 0.47) * 0.06); }

// Light. Every path is a real one: it leaves a surface at random, meets another, and at each of them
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
const float SUN = 15.0; // of what comes straight through it

float rough(vec3 p, bool ice) {
  p.x -= bend(p.z);
  int c = cellOf(p.z);
  float lz = p.z - (float(c + uBase) + 0.5) * L;
  vec3 q = vec3(p.x, p.y, lz);
  float d = min(min(shell(p, c, lz), furniture(q, c)), thing(q, c));
  if (ice) d = min(d, iceBlock(q, c));
  return min(d, max(L * 0.5 - abs(lz), 0.0) + 0.12);
}

float trace(vec3 ro, vec3 rd, bool ice) {
  float t = 0.0;
  for (int i = 0; i < 36; i++) {
    float d = rough(ro + rd * t, ice);
    if (d < 0.004 + 0.006 * t) break;
    t += d;
    if (t > 20.0) break;
  }
  return t;
}

// Within one room. Ice lets some of it by.
float visible(vec3 q, vec3 l, float far, int c, bool sun) {
  float t = 0.03, k = 1.0;
  bool ice = uA[c].w >= 0.04, walls = uOther[c] > 0.02 || abs(q.z) > L * 0.5 - 0.3;
  for (int i = 0; i < 22; i++) {
    vec3 p = q + l * t;
    if (t > far || (sun && abs(p.x) > W - 0.04)) break;
    float d = min(thing(p, c), furniture(p, c));
    if (walls) d = min(d, shell(p, c, p.z));
    if (d < 0.003 + 0.003 * t) return 0.0;
    if (ice) {
      float e = iceBlock(p, c);
      if (e < 0.004) { ice = false; k = 0.4; } else d = min(d, e);
    }
    t += max(d, 0.02);
  }
  return k;
}

vec3 sunlight(vec3 q, vec3 n, int c) {
  if (uC[c].x == 0.0) return vec3(0);
  vec3 l = normalize(sunDir(c) + ball() * 0.025);
  float b = beam(q, c) * max(dot(n, l), 0.0);
  return b > 0.004 ? uSky * SUN * b * visible(q + n * 0.02, l, 9.0, c, true) : vec3(0);
}

float lampOf(int c) { return uB[c].w * smoothstep(0.1, 0.6, uB[c].x); }

vec3 direct(vec3 q, vec3 n, int c) {
  vec3 pick = vec3(0), way = vec3(0);
  float total = 0.0, far = 0.0, s = uC[c].x;
  if (s != 0.0) {
    float a = rnd() * 6.2832, o = sqrt(rnd()) * (WR - 0.03);
    vec2 h = vec2(cos(a), sin(a)) * o;
    vec3 e = vec3(W * s, WY + h.y, h.x) - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    float g = max(dot(n, e), 0.0) * max(e.x * s, 0.0) * WR * WR / max(r2, 0.05);
    vec3 v = uSky * SKY * g * smoothstep(0.2, 0.75, abs(h.x + uPass) + 0.25 * h.y);
    float w = lum(v);
    if (w > 0.0) { total += w; pick = v / w; way = e; far = d - 0.03; }
  }
  if (uC[c].w > 0.01) {
    vec3 e = bulbAt(c) + ball() * 0.05 - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    vec3 v = vec3(1.0, 0.44, 0.14) * uC[c].w * 1.0 * max(dot(n, e), 0.0) / max(r2, 0.03);
    float w = lum(v);
    total += w;
    if (w > 0.0 && rnd() * total < w) { pick = v / w; way = e; far = d - 0.06; }
  }
  float what = uWhat[c], lamp = lampOf(c);
  if (lamp > 0.01 && (what < 1.5 || what == 3.0)) {
    // One of the small ones
    vec3 at;
    float g = uB[c].x;
    if (what < 0.5) {
      float y = 0.35 + 1.6 * rnd(), a = rnd() * 6.2832;
      at = vec3(vec2(cos(a), sin(a)) * 0.82 * (1.0 - y / 2.34) * g, y * g).xzy;
    } else if (what < 1.5) at = vec3(sign(rnd() - 0.5) * 0.22, 0.42, sign(rnd() - 0.5) * 0.4) * g * 1.25;
    else at = vec3(0.36, 0.05 + 1.9 * rnd(), sign(rnd() - 0.5) * 0.06) * g;
    at.xz = rot(uA[c].z) * at.xz;
    at.z += (floor(rnd() * (2.0 * uMany[c] + 1.0)) - uMany[c]) * 0.95;
    vec3 e = at + vec3(uA[c].x, 0.0, uA[c].y) - q;
    float r2 = dot(e, e), d = sqrt(r2);
    e /= d;
    vec3 v = vec3(1.0, 0.42, 0.12) * lamp * 0.42 * max(dot(n, e), 0.0) / max(r2, 0.06);
    float w = lum(v);
    total += w;
    if (w > 0.0 && rnd() * total < w) { pick = v / w; way = e; far = d - 0.07; }
  }
  if (total < 1e-5) return vec3(0);
  return pick * total * visible(q + n * 0.02, way, far, c, false);
}

vec3 paint(vec3 q, vec3 p, int c) {
  float dT = thing(q, c), dF = furniture(q, c), dI = iceBlock(q, c), dR = shell(q, c, q.z);
  float m = min(dR, min(dT, min(dF, dI)));
  if (dI == m) return vec3(0.42, 0.52, 0.57);
  if (dT == m) return uWhat[c] == 1.0 || uWhat[c] == 3.0 ? vec3(0.18, 0.15, 0.12) : mix(vec3(0.035, 0.04, 0.032), vec3(0.1), uB[c].y);
  if (dF == m) return uC[c].y == 2.0 && q.y > 0.4 && q.y < 0.7 ? vec3(0.34, 0.33, 0.29) : vec3(0.12, 0.09, 0.07);
  vec3 alb = mix(vec3(0.4, 0.385, 0.33), vec3(0.1, 0.105, 0.09), smoothstep(0.35, 0.7, tex(p * 0.31).x + 0.35 * exp(-q.y * 1.2)));
  if (q.y < 0.05) alb *= 0.5;
  alb = mix(alb, vec3(0.085, 0.07, 0.062), uOther[c] * 0.85);
  return mix(alb, vec3(0.5, 0.58, 0.62), frost(p) * 0.85);
}

vec3 fogged(vec3 col, vec3 rd, float t);

// What comes from there. home: the room whose window was asked already, or -1.
vec3 follow(vec3 p, vec3 rd, int home, int bounces, bool ice) {
  vec3 got = vec3(0), left = vec3(1);
  for (int b = 0; b < bounces; b++) {
    float t = trace(p, rd, ice);
    ice = true;
    if (b == 0 && t < 0.012) return got; // it began inside something
    vec3 air = fogged(vec3(0), rd, t);
    if (t >= 20.0) return got + left * uFar;
    if (p.y < uWater) left *= exp(-t * vec3(0.42, 0.2, 0.21));
    got += left * air;
    left *= exp(-t * t * 0.0036);
    p += rd * t;
    int c = cellOf(p.z);
    vec3 q = vec3(p.x - bend(p.z), p.y, p.z - (float(c + uBase) + 0.5) * L);
    if (uC[c].x != 0.0 && q.x * uC[c].x > W + 0.2 && length(vec2(q.z, q.y - WY)) < WR - 0.02)
      return got + (c == home ? vec3(0) : left * uSky * (home < 0 ? 0.8 : SKY));
    left *= paint(q, p, c);
    if (b > 0) { float go = clamp(lum(left) * 5.0, 0.15, 1.0); if (rnd() > go) return got; left /= go; }
    vec2 k = vec2(0.01 + 0.004 * t, 0);
    float d0 = rough(p, true);
    vec3 n = normalize(vec3(0, 1e-6, 0) + vec3(rough(p + k.xyy, true), rough(p + k.yxy, true), rough(p + k.yyx, true)) - d0);
    if (dot(n, rd) > 0.0) n = -n;
    cellOf(p.z);
    got += left * (direct(q, n, c) + sunlight(q, n, c));
    home = c;
    p += n * 0.03;
    rd = normalize(n + ball() * 0.998);
  }
  return got;
}

// Into the ice: how dark what is in there makes it, and how far the ray went. glow: the lights are not dark.
vec2 inside(vec3 p, vec3 rd, int c, float mid, out float glow) {
  float t = 0.02, d = 1.0;
  glow = 0.0;
  for (int i = 0; i < 34; i++) {
    vec3 q = p + rd * t;
    q = vec3(q.x - bend(q.z), q.y, q.z - mid);
    d = thing(q, c);
    glow += exp(-tip * 48.0) * 0.3 + exp(-tip * 11.0) * 0.018;
    if (d < 0.004 || t > 2.6 || q.y < 0.0) break;
    float e = iceBlock(q, c);
    if (t > 0.15 && e > 0.02) break;
    t += max(min(d, max(-e, 0.05)) * 0.9, 0.025);
  }
  return vec2(d < 0.008 ? 1.0 : 0.0, t);
}

// Returns the light; skin: what the surface makes of it; own: what does not depend on it
vec3 shade(vec3 p, vec3 rd, float t, bool full, out vec3 skin, out vec3 own, out vec3 n) {
  skin = own = vec3(0); n = -rd;
  int c = cellOf(p.z);
  float mid = (float(c + uBase) + 0.5) * L;
  vec3 q = vec3(p.x - bend(p.z), p.y, p.z - mid);
  float s = uC[c].x;

  // The window itself
  if (s != 0.0 && q.x * s > W + 0.2 && length(vec2(q.z, q.y - WY)) < WR - 0.02) {
    vec2 h = vec2(q.z, q.y - WY);
    float bars = smoothstep(0.02, 0.035, min(abs(h.x), abs(h.y)));
    vec3 out_ = normalize(rd + vec3(0, 0, 1e-4));
    vec2 o = vec2(out_.z / max(abs(out_.x), 0.2) + float(c + uBase) * 1.7, out_.y / max(abs(out_.x), 0.2));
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
    float dirt = tex(vec3(h * 0.6, 0.2)).y * 0.6 + 0.4 * smoothstep(WR, WR * 0.4, length(h));
    float pass = smoothstep(0.2, 0.75, abs(h.x + uPass) + 0.25 * h.y);
    own = uSky * bars * see * (0.45 + 0.75 * dirt) * (0.12 + 0.88 * pass) * 0.95;
    return vec3(0);
  }

#ifdef LIGHT
  n = known;
#else
  n = normal(p, 0.004 + 0.002 * t);
#endif
  cellOf(p.z);
  hair = 1.0;
  float dT = thing(q, c);
  float isHair = smoothstep(0.012, -0.012, hair);
  float lamp = uB[c].w * smoothstep(0.1, 0.6, uB[c].x);
  float lights = tip;
  float dI = iceBlock(q, c), dF = furniture(q, c), dR = shell(q, c, q.z);
  vec4 n1 = tex(p * 0.31), n2 = tex(p * 1.1);
  vec3 alb; float gloss = 0.15, icy = 0.0;
  vec2 g = vec2(0);
  float ff = 0.0;
  bool wall = false;
  bool block = dI < dT && dI < dF && dI < dR - 0.03;

  if (block) { alb = vec3(0.5, 0.62, 0.68); gloss = 1.0; icy = 1.0; }
  else if (dT < dF && dT < 0.012 + 0.002 * t) {
    alb = mix(vec3(0.035, 0.04, 0.032), mix(vec3(0.12, 0.112, 0.1), vec3(0.016, 0.013, 0.012), isHair), uB[c].y);
    alb = mix(alb, vec3(0.12, 0.05, 0.045), uB[c].z * 0.7) * (0.5 + n2.x);
    float made = uWhat[c]; // houses and doors are painted wood
    if (made == 1.0 || made == 3.0) alb = mix(alb, vec3(0.2, 0.17, 0.13) * (0.4 + n2.y), (1.0 - uB[c].y) * uB[c].x);
    gloss = 0.35 + 0.4 * uB[c].z * (1.0 - uB[c].y) + 0.35 * isHair;
  } else if (dF < 0.012 + 0.002 * t) { alb = uC[c].y == 2.0 && q.y > 0.4 && q.y < 0.7 ? vec3(0.34, 0.33, 0.29) : vec3(0.12, 0.09, 0.07); alb *= 0.5 + n2.y; }
  else {
    wall = true;
    float damp = smoothstep(0.35, 0.7, n1.x + 0.35 * exp(-q.y * 1.2));
    alb = mix(vec3(0.38, 0.37, 0.32), vec3(0.09, 0.095, 0.082), damp);
    if (q.y < 1.25 + 0.05 * n2.x && abs(q.y - 1.28) > 0.02) alb = mix(alb, vec3(0.09, 0.16, 0.14), 0.65 * smoothstep(0.62, 0.45, n1.y));
    alb *= 0.45 + 0.9 * n2.z;
    if (n.y > 0.7) { alb *= 0.45; gloss = 0.5; }
    vec4 fine = tex(SKEW * p * 4.3) * 0.6 + tex(SKEW * p.zxy * 2.1) * 0.4;
#ifndef LIGHT
    n = normalize(n + (fine.xyz - 0.5) * 0.34);
#endif
    vec4 grit = tex(SKEW * p * 15.0);
    float close = 1.0 - smoothstep(0.8, 4.0, t);
#ifndef LIGHT
    n = normalize(n + (grit.xyz - 0.5) * 0.3 * close);
#endif
    alb *= (0.6 + 0.8 * fine.w) * (1.0 + (grit.w - 0.5) * 0.9 * close);
    gloss *= smoothstep(0.35, 0.6, n1.w + 0.3 * (fine.x - 0.5)) * 1.6;
    alb = mix(alb, vec3(0.085, 0.07, 0.062) * (0.4 + 1.2 * fine.w), uOther[c] * 0.85);
    gloss = mix(gloss, 0.75, uOther[c]);
    ff = frost(p);
    alb = mix(alb, vec3(0.5, 0.58, 0.62), ff * 0.85); gloss = mix(gloss, 0.8, ff);
    g = grown(vec3(p.x - bend(p.z), p.yz));
    float v = veins(vec3(p.x - bend(p.z), p.yz));
    alb = mix(alb, vec3(0.06, 0.088, 0.034) * (0.5 + 1.6 * n2.x), smoothstep(0.16, 0.3, g.x + 0.2 * (fine.y - 0.5)));
    alb = mix(alb, vec3(0.05, 0.033, 0.027) * (0.4 + 1.2 * fine.z), smoothstep(0.2, 0.42, g.y * (0.08 + 1.25 * v) + 0.12 * (fine.y - 0.5)));
    gloss = mix(gloss, 0.95, g.y);
  }

  float fres = pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
  float shine = (0.04 + 0.96 * fres) * gloss;
  vec3 from = p + n * 0.03, way, k = vec3(1), lit = vec3(0);
  vec3 about = n; // the side it is lit from
  bool ice = true, skinlit = true;
  int home = c;
  float u = rnd();
  if (block) {
    vec3 r = refract(rd, normalize(n + (n2.xyz - 0.5) * 0.12), 0.78);
    if (dot(r, r) < 0.1) r = rd;
    float glow;
    vec2 deep = inside(p, r, c, mid, glow);
    vec4 m = tex((p + r * 0.3) * 0.45), cracks = tex((p + r * 0.12) * 0.9);
    float crack = smoothstep(0.035, 0.0, abs(cracks.x - 0.5)) * smoothstep(0.4, 0.7, m.y);
    float seen = 1.0 - deep.x * exp(-deep.y * 0.75) * 0.93;
    alb *= (0.3 + 0.6 * m.x + 0.35 * crack) * 0.75 * seen;
    own += glow * lampOf(c) * vec3(1.0, 0.46, 0.13) * 0.9;
    if (u < 0.15) { // off it
      way = reflect(rd, n); k = vec3(shine / 0.15) / max(alb, 0.03); skinlit = false; home = -1;
    } else if (u < 0.45) { // through it
      from = p + r * deep.y; way = rd; ice = false; skinlit = false; home = -1;
      k = (1.0 - deep.x) * exp(-deep.y * vec3(0.95, 0.5, 0.42)) * (1.0 - fres) / 0.3 / max(alb, 0.03);
    } else { // and what the cloud in it scatters, from either side
      k = vec3(1.0 / 0.55);
      if (rnd() < 0.45) {
        float w = 0.1;
        for (int i = 0; i < 8; i++) { float e = iceBlock(q - n * w, c); if (e > 0.01) break; w += max(-e, 0.08); }
        about = -n; from = p - n * (w + 0.04);
        k *= exp(-w * vec3(0.8, 0.45, 0.38)) * 1.6;
      }
    }
  } else {
    float p1 = gloss > 0.3 && full ? clamp(shine * 3.0, 0.1, 0.5) : 0.0;
    if (u < p1) {
      way = normalize(reflect(rd, n) + ball() * 0.22 * (1.0 - gloss) + n * 0.02);
      k = vec3(min(shine, 1.0) / p1) / max(alb, 0.02); skinlit = false; home = -1;
    } else k = vec3(1.0 / (1.0 - p1));
    if (dT < 0.012 + 0.002 * t) own += exp(-lights * 95.0) * lamp * vec3(1.0, 0.45, 0.13) * 7.0;
  }
  // In a reflection there is no second pass to do it
#ifndef LIGHT
  if (full) skinlit = false; else
#endif
  if (skinlit) {
    way = normalize(about + ball() * 0.998);
    cellOf(p.z);
    lit = direct(vec3(from.x - bend(from.z), from.y, from.z - mid), about, c);
  }
#ifdef LIGHT
  lit += follow(from, way, home, uBounces, ice);
#else
  if (!full) lit += follow(from, way, home, 1, ice);
#endif
  lit = min(lit * k, vec3(full ? 10.0 : 1.5));
  cellOf(p.z);
  skin = alb;
#ifndef LIGHT
  own += alb * sunlight(q, n, c) * (block ? 0.6 : 1.0);
#endif

  // Under the water line: light moving on things
  if (q.y < uWater) {
    float a = tex(vec3(q.xz * 0.6 + uTime * 0.02, uTime * 0.03)).x, b = tex(vec3(q.zx * 0.7 - uTime * 0.016, 0.4 + uTime * 0.021)).y;
    float ripple = 0.8 + 1.1 * pow(smoothstep(0.09, 0.0, abs(a - b)), 3.0);
    skin *= ripple; own *= ripple;
  }
  return lit;
}

vec3 fogged(vec3 col, vec3 rd, float t) {
  float ahead = smoothstep(-0.3, 1.0, rd.z);
  vec3 f = mix(uNear * 0.1, uFar, ahead * ahead) * mix(0.55, 1.0, smoothstep(8.0, 18.0, t));
  return mix(col, f, 1.0 - exp(-t * t * 0.0036));
}

vec2 folded(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  return n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
}

#ifdef LIGHT
void main() {
  ivec2 at = min(ivec2(gl_FragCoord.xy) * ivec2(3, 2) + uPart, ivec2(uRes) - 1);
  dice = uint(at.x) * 1973u + uint(at.y) * 9277u * 4096u + uint(uFrame) * 26699u + 1u;
  rnd(); dice ^= dice >> 15u; rnd();
  float t = texelFetch(uDeep, at, 0).a * 32.0;
  oLight = vec4(0, 0, 0, 1);
  if (t > 20.4) return;
  known = vec3(texelFetch(uSkin, at, 0).a, texelFetch(uOwn, at, 0).a, 0);
  known.z = 1.0 - abs(known.x) - abs(known.y);
  known.xy -= vec2(known.x < 0.0 ? -1.0 : 1.0, known.y < 0.0 ? -1.0 : 1.0) * max(-known.z, 0.0);
  known = normalize(known);
  vec2 jitter = vec2(hash(uFrame), hash(uFrame + 7.0)) - 0.5;
  vec3 rd = uLook * normalize(vec3((vec2(at) + 0.5 + jitter - 0.5 * uRes) / uRes.y, uZoom)), a, b, n;
  vec3 light = shade(uCam + rd * t, rd, t, true, a, b, n);
  if (!any(isnan(light)) && !any(isinf(light))) oLight.rgb = max(light, 0.0);
}
#else
void main() {
  dice = uint(gl_FragCoord.x) * 1973u + uint(gl_FragCoord.y) * 9277u * 4096u + uint(uFrame) * 26699u + 1u;
  rnd(); dice ^= dice >> 15u; rnd();
  float seed = fract(sin(dot(gl_FragCoord.xy + fract(uFrame * 0.618) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 jitter = vec2(hash(uFrame), hash(uFrame + 7.0)) - 0.5;
  vec2 uv = (gl_FragCoord.xy + jitter - 0.5 * uRes) / uRes.y;
  vec3 rd = uLook * normalize(vec3(uv, uZoom));
  vec3 ro = uCam;
  bool under = ro.y < uWater;

  float t = march(ro, rd, 0.03, 20.5, 100);
  float tw = (uWater - ro.y) / rd.y;
  bool surface = tw > 0.0 && tw < t && uWater > 0.005;

  vec3 skin = vec3(0), col = uFar, n = -rd;
  if (t < 20.5) shade(ro + rd * t, rd, t, true, skin, col, n);
  float above = 0.35 + 0.9 * smoothstep(-0.5, 0.7, rd.y);
  vec3 murk = uSky * vec3(0.012, 0.024, 0.02) + uFar * vec3(0.028, 0.055, 0.047) + uNear * 0.2;
  float reach = t;

  if (surface) {
    vec3 p = ro + rd * tw;
    vec2 w = p.xz * 0.5;
    vec3 a = tex(vec3(w + uTime * 0.02, uTime * 0.035)).xyz - 0.5, b = tex(vec3(w * 2.3 - uTime * 0.03, uTime * 0.05)).xyz - 0.5;
    float calm = 0.09 + 0.12 * uThaw;
    vec3 up = normalize(vec3((a.x + b.x * 0.5) * calm, 1.0, (a.y + b.y * 0.5) * calm));
    if (!under) {
      vec3 clear = exp(-(t - tw) * vec3(1.9, 1.05, 1.15));
      col = mix(murk, col, clear); skin *= clear;
      vec3 r = reflect(rd, up);
      r.y = abs(r.y);
      float t2 = march(p + vec3(0, 0.01, 0), r, 0.05, 14.0, 40);
      vec3 back = uFar;
      if (t2 < 14.0) { vec3 k, e, m; vec3 l = shade(p + r * t2, r, t2, false, k, e, m); back = e + k * l; }
      back = fogged(back, r, t2);
      float f = 0.04 + 0.96 * pow(1.0 - max(dot(up, -rd), 0.0), 4.0);
      col = mix(col, back, f); skin *= 1.0 - f;
      reach = tw;
    } else {
      col = mix(col, uSky * 0.5 + uFar * 0.4, 0.35 + a.x); skin *= 0.65 - a.x;
    }
  }
  if (under) {
    float d = surface ? tw : t;
    skin *= vec3(0.5, 0.95, 0.9) * exp(-d * vec3(0.42, 0.2, 0.21));
    col = mix(murk * 1.1 * above + uFar * 0.2 * smoothstep(-0.4, 1.0, rd.z) * vec3(0.4, 0.9, 0.85), col * vec3(0.5, 0.95, 0.9), exp(-d * vec3(0.42, 0.2, 0.21)));
  } else { col = fogged(col, rd, reach); skin *= exp(-reach * reach * 0.0036); }

  // Air: the light of the windows and the lamps, on dust or on snow
  vec3 air = vec3(0), mote = vec3(0);
  float sum = 0.0; int cm = 0;
  float len = min(reach, 16.0), dt = len / 14.0;
  for (int i = 0; i < 14; i++) {
    vec3 p = ro + rd * dt * (float(i) + seed);
    int c = cellOf(p.z);
    vec3 q = vec3(p.x - bend(p.z), p.y, p.z - (float(c + uBase) + 0.5) * L);
    float n = tex(p * 0.09 + vec3(0, -uTime * 0.006, uTime * 0.004)).x;
    float m = 0.12 + smoothstep(0.35, 0.75, n);
    float w = beam(q, c) * m * 0.17 * dt * exp(-dt * float(i) * 0.09);
    sum += w;
    if (w > 0.0 && rnd() * sum < w) { mote = q; cm = c; }
    if (uC[c].w > 0.01) { vec3 e = q - bulbAt(c); air += vec3(1.0, 0.45, 0.15) * uC[c].w * 0.012 * dt / (0.012 + dot(e, e) * (1.0 + dot(e, e))); }
  }
  if (sum > 0.002) { W = uSize[cm].x; H = uSize[cm].y; air += uSky * sum * visible(mote, sunDir(cm), 9.0, cm, true); }
  for (int i = 0; i < 4; i++) {
    float d = 0.8 + 0.75 * float(i);
    if (d > reach) break;
    vec3 p = ro + rd * d;
    int c = cellOf(p.z);
    vec3 q = vec3(p.x - bend(p.z), p.y, p.z - (float(c + uBase) + 0.5) * L);
    vec3 g = p * 5.0 + vec3(sin(uTime * 0.2) * 0.4, under ? -uTime * 0.05 : uTime * 0.22, uTime * 0.07);
    vec3 id = floor(g);
    float h = hash(dot(id, vec3(1.0, 57.0, 113.0)));
    if (h > 0.5) continue;
    vec3 o = 0.25 + 0.5 * vec3(h * 2.0, fract(h * 37.0), fract(h * 91.0));
    float speck = smoothstep(0.045, 0.0, length(fract(g) - o));
    col += speck * (uSky * (0.05 + 0.6 * beam(q, c)) + uFar * 0.5);
  }
  col += air;

  vec2 f = folded(n);
  oLight = vec4(0, 0, 0, min(t, 30.0) / 32.0);
  oSkin = vec4(skin, f.x);
  oOwn = vec4(max(col, 0.0), f.y);
}
#endif`;
export const scene = seen(false);
export const paths = seen(true);

// The light of this moment added to what is known of it: each point keeps its own memory as the eye moves.
export const gather = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uThen, uOld, uDeep; // light; its average, with how many; how far things were, and are
uniform ivec2 uPart; // which of each six was asked
uniform vec3 uCam, uCam0;
uniform mat3 uLook, uLook0;
uniform float uZoom;
uniform vec2 uRes;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 now = vec4(texelFetch(uNow, min(at / ivec2(3, 2), textureSize(uNow, 0) - 1), 0).rgb, texelFetch(uDeep, at, 0).a);
  bool mine = all(equal(at % ivec2(3, 2), uPart));
  vec3 p = uCam + uLook * normalize(vec3((gl_FragCoord.xy - 0.5 * uRes) / uRes.y, uZoom)) * now.a * 32.0 - uCam0;
  vec3 was = p * uLook0;
  float far = length(p);
  vec4 sum = vec4(0); float w = 0.0;
  if (was.z > 0.01) {
    vec2 f = was.xy / was.z * uZoom * uRes.y + 0.5 * uRes - 0.5;
    ivec2 b = ivec2(floor(f)); f -= floor(f);
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1), q = b + o;
      if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ivec2(uRes)))) continue;
      float d = texelFetch(uOld, q, 0).a * 32.0;
      if (abs(d - far) > 0.05 * far + 0.02) continue;
      float k = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
      sum += texelFetch(uThen, q, 0) * k; w += k;
    }
  }
  float n = mine ? 1.0 : 0.3; vec3 c = now.rgb;
  if (w > 0.05) {
    sum /= w; n = sum.a; c = sum.rgb;
    if (mine) { n = min(n + 1.0, 28.0); c = mix(c, now.rgb, 1.0 / n); }
  }
  frag = vec4(c, n);
}`;

// Neighbours that lie on the same surface share what they know, less so the more each knows.
export const share = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uDeep, uSkin, uOwn;
uniform mat3 uLook;
uniform float uZoom, uStep;
uniform vec2 uRes;
vec3 normal(ivec2 p) {
  vec2 f = vec2(texelFetch(uSkin, p, 0).a, texelFetch(uOwn, p, 0).a);
  vec3 n = vec3(f, 1.0 - abs(f.x) - abs(f.y));
  float t = max(-n.z, 0.0);
  n.xy -= vec2(n.x < 0.0 ? -t : t, n.y < 0.0 ? -t : t);
  return normalize(n);
}
vec3 place(ivec2 p) { return uLook * normalize(vec3((vec2(p) + 0.5 - 0.5 * uRes) / uRes.y, uZoom)) * texelFetch(uDeep, p, 0).a * 32.0; }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 me = texelFetch(uNow, at, 0);
  if (uStep < 1.5) { // one lucky path is not a light
    float most = 0.0;
    for (int i = 0; i < 9; i++) if (i != 4) most += lum(texelFetch(uNow, clamp(at + (ivec2(i % 3, i / 3) - 1) * 2, ivec2(0), ivec2(uRes) - 1), 0).rgb);
    float l0 = lum(me.rgb);
    me.rgb *= min(1.0, (most / 8.0 * 2.0 + 0.002) / max(l0, 1e-4));
  }
  vec3 n = normal(at), p = place(at);
  float l = lum(me.rgb), loose = mix(6.0, 1.1, smoothstep(3.0, 26.0, me.a)), flat_ = 0.012 + 0.006 * length(p);
  vec3 sum = me.rgb; float w = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    if (x == 0 && y == 0) continue;
    ivec2 q = at + ivec2(x, y) * int(uStep);
    if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ivec2(uRes)))) continue;
    vec4 c = texelFetch(uNow, q, 0);
    float lc = lum(c.rgb);
    float k = (x == 0 || y == 0 ? 0.6 : 0.36) * min(c.a, 12.0) / min(me.a, 12.0);
    k *= pow(max(dot(n, normal(q)), 0.0), 20.0) * exp(-abs(dot(n, place(q) - p)) / flat_);
    k *= exp(-abs(lc - l) / (loose * (0.5 * (l + lc) + 0.004)));
    sum += c.rgb * k; w += k;
  }
  frag = vec4(sum / w, me.a);
}`;

// Light on skin, and what shines by itself
export const join = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uDeep, uSkin, uOwn;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  frag = vec4(texelFetch(uNow, p, 0).rgb * texelFetch(uSkin, p, 0).rgb + texelFetch(uOwn, p, 0).rgb, texelFetch(uDeep, p, 0).a);
}`;

// Averages with what was there before: the picture settles where the eye rests.
export const settle = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uThen;
uniform vec3 uCam, uCam0;
uniform mat3 uLook, uLook0;
uniform float uZoom;
uniform vec2 uRes;
uniform float uKeep;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 pic = textureLod(uNow, uv, 0.0);
  vec3 now = pic.rgb;
  // Where this point was in the last picture
  vec3 at = uCam + uLook * normalize(vec3((gl_FragCoord.xy - 0.5 * uRes) / uRes.y, uZoom)) * pic.a * 32.0 - uCam0;
  vec3 was = at * uLook0;
  vec2 uv0 = was.xy / max(was.z, 0.01) * uZoom * uRes.y / uRes + 0.5;
  float keep = was.z > 0.01 && all(lessThan(abs(uv0 - 0.5), vec2(0.5))) ? uKeep : 0.0;
  vec3 lo = now, hi = now;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 ? 1 : i == 1 ? -1 : 0, i == 2 ? 1 : i == 3 ? -1 : 0);
    vec3 s = textureLod(uNow, uv + o / uRes, 0.0).rgb;
    lo = min(lo, s); hi = max(hi, s);
  }
  vec3 then = clamp(textureLod(uThen, uv0, 0.0).rgb, lo * 0.8, hi * 1.2);
  // Averaged as the eye sees it, so that edges against the bright windows come out smooth
  vec3 c = mix(now / (1.0 + now), then / (1.0 + then), keep);
  frag = vec4(c / max(1.0 - c, 0.02), 1.0);
}`;

export const print = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uPic;
uniform vec2 uRes, uGaze;
uniform float uTime, uSeen, uLid, uColour, uUnder, uStare;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  uv += uUnder * 0.004 * vec2(sin(uv.y * 14.0 + uTime * 0.8), cos(uv.x * 11.0 + uTime * 0.6));
  // The longer it is looked at, the less of it there is to see.
  vec2 e = (uv - uGaze) * asp;
  float centre = exp(-dot(e, e) * 22.0) * uStare;
  float a = centre * 0.6 * sin(length(e) * 18.0 - uTime * 0.25);
  uv += (mat2(cos(a), -sin(a), sin(a), cos(a)) * e - e) / asp * 0.35;
  float lod = centre * 3.2;
  vec2 ca = (uv - 0.5) * 0.0022;
  vec3 c = vec3(textureLod(uPic, uv + ca, lod).r, textureLod(uPic, uv, lod).g, textureLod(uPic, uv - ca, lod).b);
  vec3 bloom = textureLod(uPic, uv, 3.5).rgb * 0.4 + textureLod(uPic, uv, 5.0).rgb * 0.35 + textureLod(uPic, uv, 6.2).rgb * 0.25;
  c = mix(c, bloom, 0.07) + max(bloom - 0.35, 0.0) * 0.3;

  float g = dot(c, vec3(0.3, 0.55, 0.15));
  c = mix(g * mix(vec3(0.92, 1.0, 1.06), vec3(1.1, 0.98, 0.78), 0.45), c, uColour);
  vec2 v = (gl_FragCoord.xy / uRes - 0.5) * vec2(1.0, 0.9);
  c *= 1.0 - smoothstep(0.1, 0.62, dot(v, v) * 1.7) * 0.8;
  c *= 2.2;
  c = c * c / (c + 0.13); // the dark stays dark
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  float n = hash(gl_FragCoord.xy + fract(uTime) * 311.0) + hash(gl_FragCoord.xy * 1.3 - fract(uTime * 1.7) * 173.0) - 1.0;
  c += n * (0.022 + 0.016 * uSeen) * (0.35 + 1.0 - g);

  // Eyelids
  float y = abs(gl_FragCoord.y / uRes.y - 0.5) * 2.0 + 0.16 * pow(abs(v.x) * 2.0, 2.0);
  float open = (1.0 - uLid) * 1.5;
  c *= smoothstep(open, open - 0.42, y) * (1.0 - uLid);
  frag = vec4(c, 1.0);
}`;
