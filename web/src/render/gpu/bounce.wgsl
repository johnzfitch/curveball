// Bounce light, worked out on the GPU each frame (bounce.ts is the reference
// it is checked against; see there for what the light map is).
//
// Three compute entry points. `rings` runs once: the steady glow of the neon
// lines on every map texel. `direct` runs each frame: the light of the ball
// and the two paddles on a coarse grid of source patches. `gather` runs each
// frame: every map texel sums what every source patch sends it, through the
// form factor between the two, and adds the rings. Nothing is kept from the
// frame before, so the light cannot trail the ball.
//
// common.wgsl comes first, for the constants.

struct U { v: array<vec4f, 12> };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var ringOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(2) var srcOut: texture_storage_2d_array<rgba32float, write>;
@group(0) @binding(3) var mapOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(4) var srcIn: texture_2d_array<f32>;
@group(0) @binding(5) var ringIn: texture_2d_array<f32>;

const LW = 32u;
const LH = 24u;
const SW = 16u;
const SH = 12u;
const ZD = DEPTH * KZ;
const RING_EMIT = 0.3;   // how strongly the neon lines light the walls
const GREEN = vec3f(0.0, 1.0, 0.4);
const GREEN_FAR = vec3f(0.0, 0.33, 0.13);
const BLUE = vec3f(0.12, 0.25, 1.0);
const RED = vec3f(1.0, 0.1, 0.08);
const BALL = vec3f(0.3, 1.0, 0.1);

struct Patch { p: vec3f, n: vec3f, area: f32 };

// Patch (ui, vi) of a w x h grid on a layer: left, right, top, bottom walls
// (u down the tunnel), then the back wall.
fn patchAt(layer: u32, ui: u32, vi: u32, w: u32, h: u32) -> Patch {
  let hw = u.v[9].z;
  let hh = u.v[9].w;
  let a = (f32(ui) + 0.5) / f32(w);
  let b = (f32(vi) + 0.5) / f32(h);
  let fw = f32(w);
  let fh = f32(h);
  var q: Patch;
  switch layer {
    case 0u { q = Patch(vec3f(-hw, (2.0 * b - 1.0) * hh, a * ZD), vec3f(1.0, 0.0, 0.0), (ZD / fw) * (2.0 * hh / fh)); }
    case 1u { q = Patch(vec3f(hw, (2.0 * b - 1.0) * hh, a * ZD), vec3f(-1.0, 0.0, 0.0), (ZD / fw) * (2.0 * hh / fh)); }
    case 2u { q = Patch(vec3f((2.0 * b - 1.0) * hw, -hh, a * ZD), vec3f(0.0, 1.0, 0.0), (ZD / fw) * (2.0 * hw / fh)); }
    case 3u { q = Patch(vec3f((2.0 * b - 1.0) * hw, hh, a * ZD), vec3f(0.0, -1.0, 0.0), (ZD / fw) * (2.0 * hw / fh)); }
    default { q = Patch(vec3f((2.0 * a - 1.0) * hw, (2.0 * b - 1.0) * hh, ZD), vec3f(0.0, 0.0, -1.0), (2.0 * hw / fw) * (2.0 * hh / fh)); }
  }
  return q;
}

// One small lamp of a neon line, on a map texel.
fn lamp(r: Patch, at: vec3f, col: vec3f, size: f32) -> vec3f {
  let d = at - r.p;
  let d2 = dot(d, d);
  let ca = dot(r.n, d);
  if (ca <= 0.0) { return vec3f(0.0); }
  return col * (RING_EMIT * (ca / sqrt(d2)) * size / (d2 + 400.0));
}

@compute @workgroup_size(8, 8, 1) fn rings(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= LW || id.y >= LH) { return; }
  let hw = u.v[9].z;
  let hh = u.v[9].w;
  let r = patchAt(id.z, id.x, id.y, LW, LH);
  var sum = vec3f(0.0);
  for (var k = 0u; k <= 8u; k++) {
    let col = mix(GREEN, GREEN_FAR, f32(k) / 8.0);
    let z = f32(k) / 8.0 * ZD;
    for (var i = 0u; i < 24u; i++) {
      let f = (f32(i) + 0.5) / 24.0 * 2.0 - 1.0;
      sum += lamp(r, vec3f(f * hw, -hh, z), col, 2.0 * hw / 24.0);
      sum += lamp(r, vec3f(f * hw, hh, z), col, 2.0 * hw / 24.0);
      sum += lamp(r, vec3f(-hw, f * hh, z), col, 2.0 * hh / 24.0);
      sum += lamp(r, vec3f(hw, f * hh, z), col, 2.0 * hh / 24.0);
    }
  }
  for (var i = 0u; i < 48u; i++) {
    let f = (f32(i) + 0.5) / 48.0;
    let col = mix(GREEN, GREEN_FAR, f);
    sum += lamp(r, vec3f(-hw, -hh, f * ZD), col, ZD / 48.0);
    sum += lamp(r, vec3f(-hw, hh, f * ZD), col, ZD / 48.0);
    sum += lamp(r, vec3f(hw, -hh, f * ZD), col, ZD / 48.0);
    sum += lamp(r, vec3f(hw, hh, f * ZD), col, ZD / 48.0);
  }
  textureStore(ringOut, id.xy, id.z, vec4f(sum, 1.0));
}

// A point light on a patch, as scene.wgsl lights the walls.
fn lit(q: Patch, at: vec3f, col: vec3f, falloff: f32) -> vec3f {
  let d = at - q.p;
  let d2 = dot(d, d);
  return col * (max(dot(q.n, d) / sqrt(d2 + 1e-3), 0.0) / (1.0 + d2 / falloff));
}

// The hit flash and the serve surge are left out: a flash spread round the
// whole tunnel would be a sudden event.
@compute @workgroup_size(8, 8, 1) fn direct(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= SW || id.y >= SH) { return; }
  let centre = u.v[9].xy;
  let q = patchAt(id.z, id.x, id.y, SW, SH);
  var sum = vec3f(0.0);
  if (u.v[1].w > 0.0) {
    let col = mix(BALL, RED, u.v[2].x) * (1.75 * u.v[2].y * u.v[1].w);
    sum += lit(q, vec3f(u.v[1].xy - centre, max(u.v[1].z, 0.0) * KZ), col, 2200.0);
  }
  if (u.v[3].z > 0.5) { sum += lit(q, vec3f(u.v[3].xy - centre, -12.0), BLUE * 1.2, 1500.0); }
  if (u.v[4].z > 0.5) { sum += lit(q, vec3f(u.v[4].xy - centre, ZD - 12.0), RED * 1.2, 1500.0); }
  textureStore(srcOut, id.xy, id.z, vec4f(sum, 1.0));
}

@compute @workgroup_size(8, 8, 1) fn gather(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= LW || id.y >= LH) { return; }
  let r = patchAt(id.z, id.x, id.y, LW, LH);
  var sum = textureLoad(ringIn, id.xy, id.z, 0).rgb;
  for (var layer = 0u; layer < 5u; layer++) {
    // a wall sends nothing to itself
    if (layer == id.z) { continue; }
    for (var vi = 0u; vi < SH; vi++) {
      for (var ui = 0u; ui < SW; ui++) {
        let s = patchAt(layer, ui, vi, SW, SH);
        let d = s.p - r.p;
        let d2 = dot(d, d);
        let ca = dot(r.n, d);
        let cb = -dot(s.n, d);
        if (ca > 0.0 && cb > 0.0) {
          // the patch's own size keeps the term finite where two walls meet
          sum += textureLoad(srcIn, vec2u(ui, vi), layer, 0).rgb * (ca * cb * s.area / (PI * d2 * d2 + s.area * d2));
        }
      }
    }
  }
  textureStore(mapOut, id.xy, id.z, vec4f(sum, 1.0));
}
