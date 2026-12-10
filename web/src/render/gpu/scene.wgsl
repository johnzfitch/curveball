// The whole scene in one fragment shader, ray cast per pixel.
//
// Geometry lives in "warped" space: a pixel at stage offset `rel` from the
// court centre looks down the ray  P(t) = (rel * (1 + t), t * F).  A point at
// parameter t is drawn at scale s = 1 / (1 + t), so placing an object of sim
// depth z at  t = 1 / scale(z) - 1  puts it exactly where the original's
// arctangent projection did, while walls stay flat planes that can be lit.

struct U { v: array<vec4f, 12> };
@group(0) @binding(0) var<uniform> u: U;

const PI = 3.14159265358979;
const VAR_A = 31.066017;
const DEPTH = 75.0;
const F = 300.0;        // eye distance, only shapes reflections
const KZ = 4.0;         // depth stretch of the space lighting is computed in
const BEVEL = 4.5;    // width of the paddle's bevelled rim, paddle units
const BEND = 7.0;     // how far the rim bends the view, stage units
// Paddle flex: a hit sends a damped bending wave through the plate, which
// then rings in its lowest few modes for about a second. Nothing is drawn:
// the view through the paddle shifts, and the paddle's own markings shift by
// MARKS times as much. FLEX scales the shift (stage units) at flex setting 1
// and a full-speed hit. The outer RIGID units of the plate are held still,
// as if clamped in a frame.
const FLEX = 1.3;
const MARKS = 0.6;
const RIGID = 10.0;

const GREEN = vec3f(0.0, 1.0, 0.4);
const GREEN_FAR = vec3f(0.0, 0.33, 0.13);
const CYAN = vec3f(0.47, 1.0, 0.99);
const BLUE = vec3f(0.12, 0.25, 1.0);
const RED = vec3f(1.0, 0.1, 0.08);

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: VOut;
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}

fn scaleOf(z: f32) -> f32 { return 1.0 - atan(z / VAR_A) * 2.0 / PI; }
fn depthOf(s: f32) -> f32 { return VAR_A * tan((1.0 - clamp(s, 0.2, 1.0)) * PI * 0.5); }

fn sdRoundRect(p: vec2f, half: vec2f, r: f32) -> f32 {
  let q = abs(p) - half + vec2f(r);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// A neon line: d is the distance from its centre in pixels.
fn neon(d: f32, halfWidth: f32) -> f32 {
  let core = 1.0 - smoothstep(halfWidth - 0.6, halfWidth + 0.6, d);
  return core + 0.12 * exp(-d / (halfWidth * 2.0 + 1.0));
}

fn ringColour(k: f32) -> vec3f { return mix(GREEN, GREEN_FAR, clamp(k / 8.0, 0.0, 1.0)); }

// One source of the bending wave. p and src are in paddle units, t seconds
// since the hit: a single broad swell spreading from the hit point. It is
// kept long and smooth on purpose; short ripples put kinks in the lines seen
// through the paddle, which reads as jagged, not as flex.
fn wavelet(p: vec2f, src: vec2f, t: f32) -> vec2f {
  let d = p - src;
  let r = length(d);
  let u = 200.0 * t - r;
  let w = sin(u * (2.0 * PI / 40.0)) * smoothstep(0.0, 20.0, u) * exp(-u / 50.0) * exp(-t / 0.25);
  // d / (r + 6): the direction, eased to zero at the source so it has no point
  return d / (r + 6.0) * w;
}

// One standing mode of the plate, m half-waves across and n up: its slope at
// p, driven by how much a hit at src excites it, ringing at f Hz and dying
// away over tau seconds. This is what outlasts the hit flash.
fn ring(p: vec2f, src: vec2f, t: f32, m: f32, n: f32, f: f32, tau: f32) -> vec2f {
  let a = (p + vec2f(30.0, 20.0)) * vec2f(m * PI / 60.0, n * PI / 40.0);
  let b = (src + vec2f(30.0, 20.0)) * vec2f(m * PI / 60.0, n * PI / 40.0);
  let drive = cos(b.x) * cos(b.y);
  let slope = vec2f(m * sin(a.x) * cos(a.y), n * cos(a.x) * sin(a.y)) / max(m, n);
  return slope * drive * cos(2.0 * PI * f * t) * exp(-t / tau);
}

// The view shift at paddle point p, in stage units at the player's plane.
// h: hit point (xy, paddle units), age in seconds, strength. sd: signed
// distance to the paddle's edge. The first wave reflects once off each edge
// at half strength; after that the plate rings.
fn flex(p: vec2f, h: vec4f, sd: f32) -> vec2f {
  if (h.w <= 0.0 || sd >= 0.0) { return vec2f(0.0); }
  let s = h.xy;
  let t = h.z;
  let w = wavelet(p, s, t)
    + 0.5 * (wavelet(p, vec2f(60.0 - s.x, s.y), t) + wavelet(p, vec2f(-60.0 - s.x, s.y), t)
      + wavelet(p, vec2f(s.x, 40.0 - s.y), t) + wavelet(p, vec2f(s.x, -40.0 - s.y), t))
    + ring(p, s, t, 1.0, 0.0, 6.0, 0.50) + 0.8 * ring(p, s, t, 0.0, 1.0, 8.5, 0.42)
    + 0.5 * ring(p, s, t, 1.0, 1.0, 11.0, 0.34);
  return w * h.w * FLEX * smoothstep(0.0, RIGID, -sd);
}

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
  g.alpha = inside * (0.2 + 0.1 * sheen + 0.3 * flash);
  g.tint = mix(col, vec3f(1.0), 0.2 + 0.7 * flash);
  g.emit = inside * (col * rim * 1.9 + col * dividers * 0.6 + mix(col, vec3f(1.0), 0.35) * boxRim * 0.9 + vec3f(1.0) * flash * 0.7)
    + col * (1.0 - inside) * exp(-max(sd, 0.0) * 0.45) * (0.35 + 1.2 * max(max(fl.x, fl.y), max(fl.z, max(fl.w, flc))));
  return g;
}

fn over(bg: vec3f, g: Glass) -> vec3f {
  return bg * (1.0 - g.alpha) + g.tint * g.alpha * 0.45 + g.emit;
}

fn flashSum(a: vec4f, c: f32) -> f32 { return max(max(a.x, a.y), max(a.z, max(a.w, c))); }

// Everything behind the player's paddle.
fn scene(rel0: vec2f) -> vec3f {
  let scale = u.v[0].z;
  let centre = u.v[9].xy;
  // What lies behind the enemy paddle is seen through it, flex included.
  var rel = rel0;
  var eFlex = vec2f(0.0);
  if (u.v[4].z > 0.5 && u.v[11].w > 0.0) {
    let pe = (rel0 - (u.v[4].xy - centre) * 0.25) / 0.25;
    eFlex = flex(pe, u.v[11], sdRoundRect(pe, vec2f(30.0, 20.0), 7.5));
    rel = rel0 + eFlex * 0.25;
  }
  let hw = u.v[9].z;
  let hh = u.v[9].w;
  let ax = abs(rel.x);
  let ay = abs(rel.y);
  let lw = max(0.7, scale * 0.3);

  let ballOn = u.v[1].w;
  let bz = max(u.v[1].z, 0.0);
  let bRel = u.v[1].xy - centre;
  let bS = scaleOf(u.v[1].z);
  let stopped = u.v[2].x;
  let ballCol = mix(vec3f(0.3, 1.0, 0.1), RED, stopped);
  // The ball is dark until the serve powers it up; `glow` scales every bit of
  // light it gives off, with a short surge at the moment it is hit.
  let power = u.v[2].y;
  let glow = power * (1.0 + 1.2 * u.v[2].z);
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
    col = GREEN * neon(d, lw) * 1.5;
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
    if (ballOn > 0.5) {
      let L = vec3f(bRel, bz * KZ) - P;
      let d2 = dot(L, L);
      let ndl = max(dot(n, L) / sqrt(d2 + 1e-3), 0.0);
      light += ballCol * glow * 1.75 * ndl / (1.0 + d2 / 2200.0);
    }
    if (pOn > 0.5) {
      let L = vec3f(pRel, -12.0) - P;
      let d2 = dot(L, L);
      light += BLUE * (1.2 + 9.0 * pFlash) * max(dot(n, L) / sqrt(d2 + 1e-3), 0.0) / (1.0 + d2 / 1500.0);
    }
    if (eOn > 0.5) {
      let L = vec3f(eRel, DEPTH * KZ - 12.0) - P;
      let d2 = dot(L, L);
      light += RED * (1.2 + 9.0 * eFlash) * max(dot(n, L) / sqrt(d2 + 1e-3), 0.0) / (1.0 + d2 / 1500.0);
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
    if (ballOn > 0.5) {
      let V = normalize(vec3f(rel, F));
      let R = reflect(V, n);
      let w = vec3f(bRel, F * (1.0 / bS - 1.0)) - vec3f(rel * (1.0 + t), t * F);
      let along2 = dot(w, R);
      if (along2 > 0.0) {
        let miss = length(w - R * along2);
        let fres = 0.08 + 0.92 * pow(1.0 - abs(dot(V, n)), 4.0);
        col += ballCol * glow * fres * (0.275 * exp(-miss * miss / 420.0) + 0.045 * exp(-miss * miss / 8000.0));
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
        col += BLUE * fres * (0.22 + 0.8 * pFlash) * exp(-miss * miss / 1800.0) * step(0.0, a);
      }
      if (eOn > 0.5) {
        let w = vec3f(eRel, 3.0 * F) - here;
        let a = dot(w, R);
        let miss = length(w - R * a);
        col += RED * fres * (0.22 + 0.8 * eFlash) * exp(-miss * miss / 1800.0) * step(0.0, a);
      }
    }

    // --- neon: the nine rings, the four long edges, the depth ring ---
    if (back) {
      let d = min(hw * 0.25 - ax, hh * 0.25 - ay) * scale;
      col += ringColour(8.0) * neon(d, lw) * 1.2;
    } else {
      for (var k = 0; k < 9; k++) {
        let sk = scaleOf(f32(k) * DEPTH / 8.0);
        let d = abs(s - sk) * half * scale;
        col += ringColour(f32(k)) * neon(d, lw) * 1.5;
      }
      col += ringColour(z / DEPTH * 8.0) * neon(cornerD, lw) * 1.5;
      if (ballOn > 0.5) {
        let d = abs(s - bS) * half * scale;
        col += CYAN * neon(d, lw) * 1.6 * clamp((100.0 - bz) / 100.0, 0.0, 1.0);
      }
    }
  }

  // --- enemy paddle, on the far plane ---
  if (eOn > 0.5) {
    let g = paddle((rel0 - eRel * 0.25) / 0.25 + eFlex * MARKS, scale * 0.25, RED, u.v[7], u.v[8].x);
    col = over(col, g);
  }

  // --- ball ---
  if (ballOn > 0.5) {
    let c = bRel * bS;
    let r = 15.0 * bS;
    let dv = rel0 - c;
    let d = length(dv);
    let aa = 0.75 / scale;
    let cov = 1.0 - smoothstep(r - aa, r + aa, d);
    col += ballCol * glow * 0.0275 * exp(-max(d - r, 0.0) / (r * 0.45));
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
      col = mix(col, mix(dim, shade * 1.15 * (1.0 + 0.5 * u.v[2].z), power), cov);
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
    let sd = sdRoundRect(pl, vec2f(30.0, 20.0), 7.5);
    let fx = flex(pl, u.v[10], sd);
    let g = paddle(pl + fx * MARKS, scale, BLUE, u.v[5], u.v[6].x);
    // Thick glass. The flat interior draws what is behind it slightly
    // magnified, as before. The outer few units are a rounded bevel: there
    // the view is bent along the edge normal, a little differently for red,
    // green and blue, so lines crossing the rim bend and split into colour.
    let inside = 1.0 - smoothstep(-1.0, 1.0, sd);
    let base = rel - pl * 0.05 * inside + fx;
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
