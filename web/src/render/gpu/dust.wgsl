// Dust motes: one soft dot each, added to the scene before the bloom.
// common.wgsl comes first.

struct U { v: array<vec4f, 12> };
@group(0) @binding(0) var<uniform> u: U;

struct DOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) col: vec3f,
  @location(2) depth: f32,
  @location(3) shape: f32,
};

@vertex fn dvs(@builtin(vertex_index) i: u32, @location(0) a: vec4f, @location(1) c: vec4f) -> DOut {
  let corner = vec2f(f32(i & 1u), f32((i >> 1u) & 1u)) * 2.0 - 1.0;
  let scale = u.v[0].z;
  let s = scaleOf(a.z);
  let centre = (u.v[9].xy + a.xy * s) * scale;
  // never thinner than a pixel and a half across, and dimmer to make up for it
  let want = a.w * s * scale;
  let r = max(want, 1.0);
  // a dot needs room for its soft edge; a disc ends at its rim
  let ext = select(2.6, 1.15, c.w > 0.5);
  let px = centre + corner * r * ext;
  var o: DOut;
  o.pos = vec4f(px.x / u.v[0].x * 2.0 - 1.0, 1.0 - px.y / u.v[0].y * 2.0, 0.0, 1.0);
  o.q = corner * ext;
  o.shape = c.w;
  o.col = c.rgb * (want * want) / (r * r);
  o.depth = a.z;
  return o;
}

@fragment fn dfs(in: DOut) -> @location(0) vec4f {
  var g = exp(-dot(in.q, in.q));
  if (in.shape > 0.5) {
    // out of focus: an even disc, a little brighter towards its rim
    let d = length(in.q);
    g = (1.0 - smoothstep(0.85, 1.05, d)) * (0.55 + 0.45 * smoothstep(0.3, 0.95, d)) * 0.6;
  }
  // the ball hides what is behind it
  if (u.v[1].w > 0.0 && in.depth > u.v[1].z) {
    let scale = u.v[0].z;
    let bS = scaleOf(u.v[1].z);
    let c = (u.v[9].xy + (u.v[1].xy - u.v[9].xy) * bS) * scale;
    g *= mix(1.0, smoothstep(-1.0, 1.0, distance(in.pos.xy, c) - 15.0 * bS * scale), u.v[1].w);
  }
  return vec4f(in.col * g, 0.0);
}
