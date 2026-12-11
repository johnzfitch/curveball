// The whole scene in one fragment shader, ray cast per pixel.
//
// Geometry lives in "warped" space: a pixel at stage offset `rel` from the
// court centre looks down the ray  P(t) = (rel * (1 + t), t * F).  A point at
// parameter t is drawn at scale s = 1 / (1 + t), so placing an object of sim
// depth z at  t = 1 / scale(z) - 1  puts it exactly where the original's
// arctangent projection did, while walls stay flat planes that can be lit.
//
// common.wgsl comes first: the projection, the constants of the three spaces
// and the full-screen vertex stage.

struct U { v: array<vec4f, 12> };
@group(0) @binding(0) var<uniform> u: U;
// bounce light: left, right, top, bottom walls (u down the tunnel), back wall
@group(0) @binding(1) var lightMap: texture_2d_array<f32>;
@group(0) @binding(2) var lightSamp: sampler;

const BEVEL = 4.5;    // width of the paddle's bevelled rim, paddle units
const BEND = 7.0;     // how far the rim bends the view, stage units

// A hit must read as a hit without the whole picture pulsing: a flash that
// covers the screen, repeated every rally, is a strobe. So the flash stays
// on the paddle. These are how much of it is allowed to spill further.
const FLASH_FACE = 0.42;    // white added to the struck part of the paddle
const FLASH_HALO = 0.45;    // extra glow just outside the paddle's edge
const FLASH_WALLS = 0.6;    // extra paddle light on the walls (base 1.2)
const FLASH_MIRROR = 0.2;   // extra paddle reflection in the walls (base 0.22)
const HANDOVER_SHAPE = 0.65;   // tuned so the handover is even after tone mapping
const SURGE_WALLS = 0.15;   // share of the serve surge that reaches the walls

const GREEN = vec3f(0.0, 1.0, 0.4);
const GREEN_FAR = vec3f(0.0, 0.33, 0.13);
const CYAN = vec3f(0.47, 1.0, 0.99);
const BLUE = vec3f(0.12, 0.25, 1.0);
const RED = vec3f(1.0, 0.1, 0.08);

fn sdRoundRect(p: vec2f, half: vec2f, r: f32) -> f32 {
  let q = abs(p) - half + vec2f(r);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// A neon line: d is the distance from its centre in pixels.
fn neon(d: f32, halfWidth: f32) -> f32 {
  let core = 1.0 - smoothstep(halfWidth - 0.6, halfWidth + 0.6, d);
  return core + 0.12 * exp(-d / (halfWidth * 2.0 + 1.0));
}

fn hash3(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}

// Dust: motes that never move, on a jittered grid, seen only while the ball
// is near enough to light them. Look test: no simulation behind it.
// Returns how much of the ball's colour to add at this pixel.
const DUST_DZ = 2.5;     // depth of one layer of motes, sim units
const DUST_CELL = 14.0;  // grid pitch across the court, stage units
const DUST_SIZE = 0.3;   // a mote's radius, stage units
fn dust(rel: vec2f, scale: f32, hw: f32, hh: f32, bRel: vec2f, bz: f32) -> f32 {
  let reach = u.v[10].z;                 // lit distance across the court, sim depth units
  let deep = reach * u.v[11].x;          // and along it
  let k0 = i32(floor((bz - deep) / DUST_DZ));
  var sum = 0.0;
  for (var i = 0; i < 26; i++) {
    let k = k0 + i;
    let cellZ = f32(k) * DUST_DZ;
    if (cellZ > bz + deep) { break; }
    // a first guess at the layer's scale finds the cell; the mote's own depth refines it
    let s0 = scaleOf(cellZ + 0.5 * DUST_DZ);
    let cell = floor(rel / s0 / DUST_CELL);
    let h = hash3(vec3f(cell, f32(k)));
    let g = hash3(vec3f(cell.yx + 17.0, f32(k) + 5.0));
    if (g.x > u.v[10].w) { continue; }
    let zk = cellZ + (0.15 + 0.7 * h.z) * DUST_DZ;
    if (zk < 1.0 || zk > DEPTH - 1.0) { continue; }
    let s = scaleOf(zk);
    let c = (cell + 0.2 + 0.6 * h.xy) * DUST_CELL;
    if (abs(c.x) > hw - 2.0 || abs(c.y) > hh - 2.0) { continue; }
    let dpx = length(rel - c * s) * scale;
    // never thinner than a pixel and a half, and dimmer to make up for it
    let want = DUST_SIZE * s * scale * (0.6 + 0.8 * g.y);
    let r = max(want, 0.9);
    let across = (c - bRel) / (reach * KZ);
    let along = (zk - bz) / deep;
    let q = dot(across, across) + along * along;
    if (q >= 1.0) { continue; }
    let lit = (1.0 - q) * (1.0 - q);
    sum += exp(-dpx * dpx / (r * r)) * (want * want) / (r * r) * lit;
  }
  return sum;
}

fn ringColour(k: f32) -> vec3f { return mix(GREEN, GREEN_FAR, clamp(k / 8.0, 0.0, 1.0)); }

struct Glass { tint: vec3f, alpha: f32, emit: vec3f };

// A paddle seen face on. p is in paddle units (60 x 40), px is pixels per unit.
fn paddle(p: vec2f, px: f32, col: vec3f, fl: vec4f, flc: f32) -> Glass {
  var g: Glass;
  let sd = sdRoundRect(p, vec2f(30.0, 20.0), 7.5);
  let aa = 0.75 / px;
  let inside = 1.0 - smoothstep(-aa, aa, sd);
  let wRim = max(0.9, 0.9 / px);
  let rim = exp(-pow((sd + 1.1) / wRim, 2.0));
  let sdc = sdRoundRect(p, vec2f(6.0, 4.0), 2.5);
  let inBox = 1.0 - smoothstep(-aa, aa, sdc);
  let boxRim = exp(-pow(sdc / max(0.5, 0.7 / px), 2.0));
  let wDiv = max(0.35, 0.6 / px);
  let dividers = (exp(-pow(p.x / wDiv, 2.0)) + exp(-pow(p.y / wDiv, 2.0))) * (1.0 - inBox);
  var flash = fl.w;                       // BR
  if (p.x > 0.0 && p.y < 0.0) { flash = fl.x; }        // UR
  else if (p.x <= 0.0 && p.y < 0.0) { flash = fl.y; }  // UL
  else if (p.x <= 0.0) { flash = fl.z; }               // BL
  flash = mix(flash, flc, inBox);
  let sheen = 0.5 + 0.5 * (p.y / -20.0);  // brighter toward the top edge
  g.alpha = inside * (0.2 + 0.1 * sheen + 0.22 * flash);
  g.tint = mix(col, vec3f(1.0), 0.2 + 0.7 * flash);
  g.emit = inside * (col * rim * 1.9 + col * dividers * 0.6 + mix(col, vec3f(1.0), 0.35) * boxRim * 0.9 + vec3f(1.0) * flash * FLASH_FACE)
    + col * (1.0 - inside) * exp(-max(sd, 0.0) * 0.45) * (0.35 + FLASH_HALO * max(max(fl.x, fl.y), max(fl.z, max(fl.w, flc))));
  return g;
}

fn over(bg: vec3f, g: Glass) -> vec3f {
  return bg * (1.0 - g.alpha) + g.tint * g.alpha * 0.45 + g.emit;
}

// The ball's depth ring sweeps past the fixed rings. Drawn on top of one, the
// two lines add up past the bloom threshold for the single frame they meet:
// a ring-sized blink, and a strobe once the ball is fast. So a fixed ring
// dims as the depth ring nears it and comes back as it leaves. `dz` is the
// depth between them. The weights of neighbouring rings always sum to one,
// so exactly one ring's worth of light is handed over wherever the ball is,
// and the picture's brightness does not ripple as the ball travels.
fn handover(dz: f32, ballOn: f32) -> f32 {
  let c = cos(min(abs(dz) / (DEPTH / 8.0), 1.0) * PI * 0.5);
  return ballOn * pow(c * c, HANDOVER_SHAPE);
}

fn flashSum(a: vec4f, c: f32) -> f32 { return max(max(a.x, a.y), max(a.z, max(a.w, c))); }

// Everything behind the player's paddle.
fn scene(rel: vec2f) -> vec3f {
  let scale = u.v[0].z;
  let centre = u.v[9].xy;
  let hw = u.v[9].z;
  let hh = u.v[9].w;
  let ax = abs(rel.x);
  let ay = abs(rel.y);
  let lw = max(0.7, scale * 0.3);

  let ballOn = u.v[1].w;
  let bz = max(u.v[1].z, 0.0);
  let bRel = u.v[1].xy - centre;
  let bS = scaleOf(u.v[1].z);
  // the depth ring stops at the mouth when a missed ball carries on past it
  let ringS = scaleOf(bz);
  let stopped = u.v[2].x;
  let ballCol = mix(vec3f(0.3, 1.0, 0.1), RED, stopped);
  // The ball is dark until the serve powers it up; `glow` scales every bit of
  // light it gives off, with a short surge at the moment it is hit.
  let power = u.v[2].y;
  let glow = power * (1.0 + 1.2 * u.v[2].z);
  // what of that reaches the walls: the surge stays on the ball itself
  let wallGlow = ballOn * power * (1.0 + 1.2 * SURGE_WALLS * u.v[2].z);
  let pRel = u.v[3].xy - centre;
  let pOn = u.v[3].z;
  let eRel = u.v[4].xy - centre;
  let eOn = u.v[4].z;
  let pFlash = flashSum(u.v[5], u.v[6].x);
  let eFlash = flashSum(u.v[7], u.v[8].x);

  var col = vec3f(0.0);

  if (ax > hw || ay > hh) {
    // Outside the tunnel mouth: just the glow of the front ring.
    let d = length(max(vec2f(ax - hw, ay - hh), vec2f(0.0))) * scale;
    col = GREEN * neon(d, lw) * 1.5 * (1.0 - handover(bz, ballOn));
    if (ballOn > 0.0) {
      // the outer half of the depth ring's glow, when the ball is at the mouth
      col += CYAN * neon(d + (1.0 - ringS) * hh * scale, lw) * 1.6 * ballOn * clamp((100.0 - bz) / 100.0, 0.0, 1.0);
    }
  } else {
    let tx = hw / max(ax, 1e-4) - 1.0;
    let ty = hh / max(ay, 1e-4) - 1.0;
    let t = min(min(tx, ty), 3.0);
    let s = 1.0 / (1.0 + t);
    let back = t >= 3.0 - 1e-5;
    var z = DEPTH;
    var n = vec3f(0.0, 0.0, -1.0);
    var half = hw;
    var cornerD = 1e6;
    var along = 0.0;   // coordinate across the wall, for the panel pattern
    if (!back) {
      z = depthOf(s);
      if (tx < ty) {
        n = vec3f(-sign(rel.x), 0.0, 0.0);
        half = hw;
        cornerD = (hh * s - ay) * scale;
        along = rel.y / s;
      } else {
        n = vec3f(0.0, -sign(rel.y), 0.0);
        half = hh;
        cornerD = (hw * s - ax) * scale;
        along = rel.x / s;
      }
    }

    // --- lighting, in a space with uniform depth ---
    let P = vec3f(rel * (1.0 + t), z * KZ);
    let albedo = vec3f(0.035, 0.05, 0.055);
    var light = vec3f(0.0);
    if (ballOn > 0.0) {
      let L = vec3f(bRel, bz * KZ) - P;
      let d2 = dot(L, L);
      let ndl = max(dot(n, L) / sqrt(d2 + 1e-3), 0.0);
      light += ballCol * wallGlow * 1.75 * ndl / (1.0 + d2 / 2200.0);
    }
    if (pOn > 0.5) {
      let L = vec3f(pRel, -12.0) - P;
      let d2 = dot(L, L);
      light += BLUE * (1.2 + FLASH_WALLS * pFlash) * max(dot(n, L) / sqrt(d2 + 1e-3), 0.0) / (1.0 + d2 / 1500.0);
    }
    if (eOn > 0.5) {
      let L = vec3f(eRel, DEPTH * KZ - 12.0) - P;
      let d2 = dot(L, L);
      light += RED * (1.2 + FLASH_WALLS * eFlash) * max(dot(n, L) / sqrt(d2 + 1e-3), 0.0) / (1.0 + d2 / 1500.0);
    }
    // light that has already met a wall once, and the glow of the neon lines
    let bounce = u.v[10].x;
    if (bounce > 0.0) {
      let W = rel * (1.0 + t);
      var uv = vec2f(W.x / (2.0 * hw) + 0.5, W.y / (2.0 * hh) + 0.5);
      var layer = 4;
      if (!back) {
        if (tx < ty) {
          uv = vec2f(z / DEPTH, uv.y);
          layer = select(1, 0, rel.x < 0.0);
        } else {
          uv = vec2f(z / DEPTH, uv.x);
          layer = select(3, 2, rel.y < 0.0);
        }
      }
      light += bounce * textureSampleLevel(lightMap, lightSamp, uv, layer, 0.0).rgb;
    }
    // faint panel seams so the lit surface reads as a surface
    var seams = 0.0;
    if (!back) {
      let gz = abs(fract(z / (DEPTH / 32.0) + 0.5) - 0.5);
      let ga = abs(fract(along / 25.0 + 0.5) - 0.5);
      seams = (1.0 - smoothstep(0.0, 0.06, gz)) * 0.5 + (1.0 - smoothstep(0.0, 0.03, ga)) * 0.5;
    }
    col = albedo * light * (1.0 + 0.9 * seams);

    // --- the ball mirrored in the glossy wall ---
    if (ballOn > 0.0) {
      let V = normalize(vec3f(rel, F));
      let R = reflect(V, n);
      let w = vec3f(bRel, F * (1.0 / bS - 1.0)) - vec3f(rel * (1.0 + t), t * F);
      let along2 = dot(w, R);
      if (along2 > 0.0) {
        let miss = length(w - R * along2);
        let fres = 0.08 + 0.92 * pow(1.0 - abs(dot(V, n)), 4.0);
        col += ballCol * wallGlow * fres * (0.275 * exp(-miss * miss / 420.0) + 0.045 * exp(-miss * miss / 8000.0));
      }
    }

    // --- the paddles mirrored in the walls, as soft colour ---
    {
      let V = normalize(vec3f(rel, F));
      let R = reflect(V, n);
      let here = vec3f(rel * (1.0 + t), t * F);
      let fres = 0.08 + 0.92 * pow(1.0 - abs(dot(V, n)), 4.0);
      if (pOn > 0.5) {
        let w = vec3f(pRel, 0.0) - here;
        let a = dot(w, R);
        let miss = length(w - R * a);
        col += BLUE * fres * (0.22 + FLASH_MIRROR * pFlash) * exp(-miss * miss / 1800.0) * step(0.0, a);
      }
      if (eOn > 0.5) {
        let w = vec3f(eRel, 3.0 * F) - here;
        let a = dot(w, R);
        let miss = length(w - R * a);
        col += RED * fres * (0.22 + FLASH_MIRROR * eFlash) * exp(-miss * miss / 1800.0) * step(0.0, a);
      }
    }

    // --- neon: the nine rings, the four long edges, the depth ring ---
    if (back) {
      let d = min(hw * 0.25 - ax, hh * 0.25 - ay) * scale;
      col += ringColour(8.0) * neon(d, lw) * 1.2;
    } else {
      var rings = vec3f(0.0);
      for (var k = 0; k < 9; k++) {
        let sk = scaleOf(f32(k) * DEPTH / 8.0);
        let d = abs(s - sk) * half * scale;
        rings += ringColour(f32(k)) * neon(d, lw) * 1.5 * (1.0 - handover(bz - f32(k) * DEPTH / 8.0, ballOn));
      }
      rings += ringColour(z / DEPTH * 8.0) * neon(cornerD, lw) * 1.5;
      col += rings;
      if (ballOn > 0.0) {
        let d = abs(s - ringS) * half * scale;
        col += CYAN * neon(d, lw) * 1.6 * ballOn * clamp((100.0 - bz) / 100.0, 0.0, 1.0);
      }
    }
  }

  // --- enemy paddle, on the far plane ---
  if (eOn > 0.5) {
    let g = paddle((rel - eRel * 0.25) / 0.25, scale * 0.25, RED, u.v[7], u.v[8].x);
    col = over(col, g);
  }

  // --- dust in the ball's light: its steady power, never the serve surge ---
  if (u.v[10].y > 0.0 && ballOn > 0.0) {
    col += ballCol * (u.v[10].y * power * ballOn * dust(rel, scale, hw, hh, bRel, bz));
  }

  // --- ball ---
  if (ballOn > 0.0) {
    let c = bRel * bS;
    let r = 15.0 * bS;
    let dv = rel - c;
    let d = length(dv);
    let aa = 0.75 / scale;
    let cov = 1.0 - smoothstep(r - aa, r + aa, d);
    col += ballCol * ballOn * glow * 0.0275 * exp(-max(d - r, 0.0) / (r * 0.45));
    if (cov > 0.0) {
      let nz = sqrt(max(r * r - d * d, 0.0)) / r;
      let nrm = vec3f(dv / r, -nz);
      let ndl = max(dot(nrm, normalize(vec3f(0.35, -0.45, -0.8))), 0.0);
      var shade = ballCol * (0.3 + 0.7 * ndl) + vec3f(1.0) * pow(ndl, 14.0) * 1.1;
      shade += ballCol * pow(1.0 - nz, 2.5) * 0.9;
      // the paddles' colours catch the ball as it nears them
      shade += BLUE * pOn * 0.6 * (1.0 - nz) * clamp(1.0 - bz / 30.0, 0.0, 1.0);
      shade += RED * eOn * 0.6 * (1.0 - nz) * clamp(1.0 - (DEPTH - bz) / 30.0, 0.0, 1.0);
      // unpowered: a dark sphere, just enough shading and rim to find it
      let dim = ballCol * (0.035 + 0.09 * ndl) + ballCol * pow(1.0 - nz, 2.5) * 0.14 + vec3f(1.0) * pow(ndl, 14.0) * 0.08;
      col = mix(col, mix(dim, shade * 1.15 * (1.0 + 0.5 * u.v[2].z), power), cov * ballOn);
    }
  }
  return col;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let scale = u.v[0].z;
  let rel = in.pos.xy / scale - u.v[9].xy;
  var col: vec3f;
  if (u.v[3].z > 0.5) {
    let pl = rel - (u.v[3].xy - u.v[9].xy);
    let g = paddle(pl, scale, BLUE, u.v[5], u.v[6].x);
    // Thick glass. The flat interior draws what is behind it slightly
    // magnified, as before. The outer few units are a rounded bevel: there
    // the view is bent along the edge normal, a little differently for red,
    // green and blue, so lines crossing the rim bend and split into colour.
    let sd = sdRoundRect(pl, vec2f(30.0, 20.0), 7.5);
    let inside = 1.0 - smoothstep(-1.0, 1.0, sd);
    let base = rel - pl * 0.05 * inside;
    let bevel = inside * smoothstep(-BEVEL, 0.0, sd);
    if (bevel > 0.001) {
      let e = 0.25;
      let grad = normalize(vec2f(
        sdRoundRect(pl + vec2f(e, 0.0), vec2f(30.0, 20.0), 7.5) - sdRoundRect(pl - vec2f(e, 0.0), vec2f(30.0, 20.0), 7.5),
        sdRoundRect(pl + vec2f(0.0, e), vec2f(30.0, 20.0), 7.5) - sdRoundRect(pl - vec2f(0.0, e), vec2f(30.0, 20.0), 7.5)) + vec2f(1e-6));
      // a convex edge pulls the view inward, more steeply toward the outside
      let bend = grad * bevel * bevel * BEND;
      let r = scene(base - bend * 0.88).r;
      let gch = scene(base - bend).g;
      let bl = scene(base - bend * 1.12).b;
      col = over(vec3f(r, gch, bl), g);
    } else {
      col = over(scene(base), g);
    }
  } else {
    col = scene(rel);
  }
  return vec4f(col, 1.0);
}
