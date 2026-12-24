// What is done to the picture after the rays: memory, sharing, joining, print.
export const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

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
// What went wrong on the way is dark, or it would never go away
vec3 lightAt(ivec2 p) { vec3 c = texelFetch(uNow, p, 0).rgb; return any(isnan(c)) || any(isinf(c)) ? vec3(0) : c; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 now = vec4(lightAt(min(at / ivec2(3, 2), textureSize(uNow, 0) - 1)), texelFetch(uDeep, at, 0).a);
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
  // All count the same at first: if those asked counted for more, they would stand out as stripes
  float n = 1.0; vec3 c = now.rgb;
  if (w > 0.05) {
    sum /= w; n = sum.a; c = sum.rgb;
    if (mine) { n = min(n + 1.0, 28.0); c = mix(c, now.rgb, 1.0 / n); }
  } else if (!mine) { // just come into sight: between the nearest that were asked, or the blocks would show
    vec2 f = vec2(at - uPart) / vec2(3, 2);
    ivec2 b = ivec2(floor(f)), end = textureSize(uNow, 0); f -= floor(f);
    vec4 all_ = vec4(0);
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1), r = b + o, q = r * ivec2(3, 2) + uPart;
      if (any(lessThan(r, ivec2(0))) || any(greaterThanEqual(r, end)) || any(greaterThanEqual(q, ivec2(uRes)))) continue;
      if (abs(texelFetch(uDeep, q, 0).a - now.a) > 0.05 * now.a) continue;
      all_ += vec4(lightAt(r), 1) * (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
    }
    if (all_.a > 0.05) c = all_.rgb / all_.a;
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
  if (uStep < 1.5 || uStep == 4.0) { // one lucky path is not a light, nor are a few in a corner
    float most = 0.0;
    for (int i = 0; i < 9; i++) if (i != 4) most += lum(texelFetch(uNow, clamp(at + (ivec2(i % 3, i / 3) - 1) * (uStep < 1.5 ? 2 : 7), ivec2(0), ivec2(uRes) - 1), 0).rgb);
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

// The light on what is seen in water: one path for each pixel, so neighbours have to help. Only the light is shared,
// so what it falls on stays as sharp as the ripples let it.
export const ripple = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uDeep, uThere;
uniform float uStep;
uniform vec2 uRes;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
vec3 lightAt(ivec2 p) { vec3 c = texelFetch(uNow, p, 0).rgb; return any(isnan(c)) || any(isinf(c)) ? vec3(0) : c; }
bool seen(ivec2 p) { return lum(texelFetch(uThere, p, 0).rgb) > 1e-4; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 me = lightAt(at);
  frag = vec4(me, 1);
  if (!seen(at)) return;
  float far = texelFetch(uDeep, at, 0).a, l = lum(me), w = 1.0;
  vec3 sum = me;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = at + ivec2(x, y) * int(uStep);
    if ((x == 0 && y == 0) || any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ivec2(uRes))) || !seen(q)) continue;
    vec3 c = lightAt(q);
    float lc = lum(c), k = (x == 0 || y == 0 ? 0.6 : 0.36) * exp(-abs(texelFetch(uDeep, q, 0).a - far) / (0.03 * far + 1e-4) / uStep);
    k *= exp(-abs(lc - l) / ((uStep < 3.0 ? 4.0 : 1.5) * (0.5 * (l + lc) + 0.004)));
    sum += c * k; w += k;
  }
  frag = vec4(sum / w, 1);
}`;

// Light on skin, and what shines by itself
export const join = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uDeep, uSkin, uOwn, uThere, uOnIt;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  frag = vec4(texelFetch(uNow, p, 0).rgb * texelFetch(uSkin, p, 0).rgb + texelFetch(uOwn, p, 0).rgb + texelFetch(uOnIt, p, 0).rgb * texelFetch(uThere, p, 0).rgb, texelFetch(uDeep, p, 0).a);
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
  vec3 lo = vec3(1e3), hi = vec3(0);
  for (int i = 0; i < 9; i++) { // all around, as the beams in the air are asked in turn by the pixels of such a square
    if (i == 4) continue;
    vec3 s = textureLod(uNow, uv + vec2(i % 3 - 1, i / 3 - 1) / uRes, 0.0).rgb;
    lo = min(lo, s); hi = max(hi, s);
  }
  // A single bright point among dark ones is chance, not light
  now = min(now, hi * 1.25 + 0.01);
  lo = min(lo, now); hi = max(hi, now);
  // Sharper than between four neighbours, which blurs a little more every frame
  vec2 at0 = uv0 * uRes - 0.5, k = fract(at0), m = floor(at0) + 0.5;
  vec2 w0 = k * (-0.5 + k * (1.0 - 0.5 * k)), w1 = 1.0 + k * k * (-2.5 + 1.5 * k), w2 = k * (0.5 + k * (2.0 - 1.5 * k)), w3 = k * k * (-0.5 + 0.5 * k);
  vec2 w12 = w1 + w2, c12 = (m + w2 / w12) / uRes, c0 = (m - 1.0) / uRes, c3 = (m + 2.0) / uRes;
  vec4 old = vec4(textureLod(uThen, c12, 0.0).rgb, 1.0) * w12.x * w12.y
    + vec4(textureLod(uThen, vec2(c0.x, c12.y), 0.0).rgb, 1.0) * w0.x * w12.y + vec4(textureLod(uThen, vec2(c3.x, c12.y), 0.0).rgb, 1.0) * w3.x * w12.y
    + vec4(textureLod(uThen, vec2(c12.x, c0.y), 0.0).rgb, 1.0) * w12.x * w0.y + vec4(textureLod(uThen, vec2(c12.x, c3.y), 0.0).rgb, 1.0) * w12.x * w3.y;
  vec3 then = clamp(max(old.rgb / old.a, 0.0), lo * 0.8, hi * 1.2);
  // Averaged as the eye sees it, so that edges against the bright windows come out smooth
  vec3 c = mix(now / (1.0 + now), then / (1.0 + then), keep);
  c = c / max(1.0 - c, 0.02);
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0); // or it would never go away
  frag = vec4(c, 1.0);
}`;

export const print = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uPic;
uniform vec2 uRes, uGaze;
uniform float uTime, uSeen, uLid, uColour, uUnder, uStare;
uniform sampler2D uEye;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// As the eye sees it: what is much brighter than the rest counts for little more
vec3 soft(vec2 uv) { vec3 c = textureLod(uPic, uv, 0.0).rgb * 4.0; return c / (1.0 + c); }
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
  // Along an edge, not across it, so that it is a line and not stairs, also while everything moves
  vec2 px = 0.75 / vec2(textureSize(uPic, 0));
  const vec3 L = vec3(0.3, 0.55, 0.15);
  float nw = dot(soft(uv + vec2(-1, 1) * px), L), ne = dot(soft(uv + px), L), sw = dot(soft(uv - px), L), se = dot(soft(uv + vec2(1, -1) * px), L);
  vec2 way = vec2(sw + se - nw - ne, ne + se - nw - sw);
  float edge = smoothstep(0.06, 0.3, length(way)) * (1.0 - min(1.0, lod));
  if (edge > 0.0) {
    way = normalize(way).xy * px * 1.333;
    vec3 s = (soft(uv + way * 0.6) + soft(uv - way * 0.6)) * 0.3 + (soft(uv + way * 1.8) + soft(uv - way * 1.8)) * 0.2;
    c = mix(c, s / max(1.0 - s, 0.004) / 4.0, edge);
  }
  vec3 bloom = textureLod(uPic, uv, 3.5).rgb * 0.4 + textureLod(uPic, uv, 5.0).rgb * 0.35 + textureLod(uPic, uv, 6.2).rgb * 0.25;
  c = mix(c, bloom, 0.07) + max(bloom - 0.35, 0.0) * 0.3;

  float g = dot(c, vec3(0.3, 0.55, 0.15));
  c = mix(g * mix(vec3(0.92, 1.0, 1.06), vec3(1.1, 0.98, 0.78), 0.45), c, uColour);
  c += max(c.g - 1.2 * max(c.r, c.b), 0.0) * vec3(0.3, -0.4, 0.36); // water is green, not a sign over a shop
  vec2 v = (gl_FragCoord.xy / uRes - 0.5) * vec2(1.0, 0.9);
  c *= 1.0 - smoothstep(0.1, 0.62, dot(v, v) * 1.6) * 0.66;
  // The eye gets used to the dark, slowly and not wholly
  float eye = texelFetch(uEye, ivec2(0), 0).r;
  c *= eye;
  c = c * c / (c + mix(0.13, 0.05, smoothstep(3.0, 9.0, eye)) * mix(1.0, 0.3, smoothstep(10.0, 30.0, eye))); // the dark stays dark, but where there is nothing else one begins to see in it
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

// How bright it is, in all, and how wide the eye has opened for it: one pixel that remembers.
export const adapt = `#version 300 es
precision highp float;
out vec4 frag;
uniform sampler2D uNow, uThen;
uniform float uRate;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
void main() {
  float sum = 0.0, most = 0.0;
  for (int i = 0; i < 64; i++) {
    vec2 uv = (vec2(i & 7, i >> 3) + 0.5) / 8.0;
    float l = lum(textureLod(uNow, uv, 4.0).rgb);
    sum += log(0.004 + l);
    most = max(most, l);
  }
  float goal = clamp(pow(0.085 / exp(sum / 64.0), 0.62) * 2.2, 0.9, 10.0);
  goal *= 1.0 + 3.0 * smoothstep(0.012, 0.002, most); // where nothing at all is lit, it goes on opening
  float was = texelFetch(uThen, ivec2(0), 0).r;
  if (isnan(goal)) goal = 1.0;
  frag = vec4(!(was >= 0.01) || isinf(was) ? goal : exp(mix(log(was), log(goal), uRate * (goal < was ? 2.5 : 1.0))), 0, 0, 1);
}`;
