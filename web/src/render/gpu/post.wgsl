// Bloom (dual filter: 13-tap downsample, tent upsample) and the final
// composite: tone map, vignette, a touch of chromatic aberration, dither.

@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: VOut;
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}

fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(src, samp, uv, 0.0).rgb; }

@fragment fn down(in: VOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(src));
  let uv = in.uv;
  let a = tap(uv + t * vec2f(-2.0, -2.0));
  let b = tap(uv + t * vec2f(0.0, -2.0));
  let c = tap(uv + t * vec2f(2.0, -2.0));
  let d = tap(uv + t * vec2f(-2.0, 0.0));
  let e = tap(uv);
  let f = tap(uv + t * vec2f(2.0, 0.0));
  let g = tap(uv + t * vec2f(-2.0, 2.0));
  let h = tap(uv + t * vec2f(0.0, 2.0));
  let i = tap(uv + t * vec2f(2.0, 2.0));
  let j = tap(uv + t * vec2f(-1.0, -1.0));
  let k = tap(uv + t * vec2f(1.0, -1.0));
  let l = tap(uv + t * vec2f(-1.0, 1.0));
  let m = tap(uv + t * vec2f(1.0, 1.0));
  let col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  return vec4f(col, 1.0);
}

// First bloom level: keep only what is brighter than the threshold (soft
// knee), so neon lines glow but a large, moderately lit area adds no haze.
@fragment fn prefilter(in: VOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(src));
  let uv = in.uv;
  var col = (tap(uv + t * vec2f(-1.0, -1.0)) + tap(uv + t * vec2f(1.0, -1.0)) + tap(uv + t * vec2f(-1.0, 1.0)) + tap(uv + t * vec2f(1.0, 1.0))) * 0.25;
  let l = max(col.r, max(col.g, col.b));
  let knee = 0.35;
  let thr = 0.85;
  let soft = clamp(l - thr + knee, 0.0, 2.0 * knee);
  let gain = max(soft * soft / (4.0 * knee), l - thr) / max(l, 1e-4);
  return vec4f(col * gain, 1.0);
}

@fragment fn up(in: VOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(src));
  let uv = in.uv;
  var col = tap(uv) * 4.0;
  col += (tap(uv + t * vec2f(-1.0, 0.0)) + tap(uv + t * vec2f(1.0, 0.0)) + tap(uv + t * vec2f(0.0, -1.0)) + tap(uv + t * vec2f(0.0, 1.0))) * 2.0;
  col += tap(uv + t * vec2f(-1.0, -1.0)) + tap(uv + t * vec2f(1.0, -1.0)) + tap(uv + t * vec2f(-1.0, 1.0)) + tap(uv + t * vec2f(1.0, 1.0));
  return vec4f(col / 16.0, 1.0);
}

@group(0) @binding(2) var bloomTex: texture_2d<f32>;
struct P { v: vec4f };   // x: bloom strength, y: 1 if the canvas wants sRGB-encoded output, z: HDR highlight boost (0 = SDR)
@group(0) @binding(3) var<uniform> p: P;

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn composite(in: VOut) -> @location(0) vec4f {
  let uv = in.uv;
  let dir = uv - vec2f(0.5);
  let ca = dir * dot(dir, dir) * 0.006;
  var col = vec3f(tap(uv + ca).r, tap(uv).g, tap(uv - ca).b);
  col += textureSampleLevel(bloomTex, samp, uv, 0.0).rgb * p.v.x;
  col *= 1.0 - 0.35 * dot(dir, dir);
  col = aces(col);
  // HDR: the picture up to mid-brightness is exactly the SDR one; only the
  // brightest parts (neon cores, highlights) are pushed past SDR white.
  if (p.v.z > 0.0) {
    let l = max(col.r, max(col.g, col.b));
    col *= 1.0 + p.v.z * smoothstep(0.55, 1.0, l);
  }
  if (p.v.y > 0.5) { col = pow(col, vec3f(1.0 / 2.2)); }
  let n = fract(sin(dot(in.pos.xy, vec2f(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) / 255.0;
  return vec4f(col, 1.0);
}
