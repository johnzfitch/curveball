// Shared by every shader: placed in front of each one's own source.
//
// Three spaces are in use. Sim space is the game's own: x, y in stage units,
// depth z from 0 at the player to DEPTH at the opponent. Warped space is what
// the scene is ray cast in (see scene.wgsl): a true pinhole view with the eye
// F in front of the court, where sim depth z sits at t = 1 / scaleOf(z) - 1
// and depth t * F. Lighting space is sim space with depth stretched, so the
// court is a box as deep as it is wide: (x, y, z * KZ).

const PI = 3.14159265358979;
const VAR_A = 31.066017;
const DEPTH = 75.0;
const F = 300.0;        // eye distance, only shapes reflections
const KZ = 4.0;         // depth stretch of the space lighting is computed in

// The original's arctangent projection: drawn scale at sim depth z, and back.
fn scaleOf(z: f32) -> f32 { return 1.0 - atan(z / VAR_A) * 2.0 / PI; }
fn depthOf(s: f32) -> f32 { return VAR_A * tan((1.0 - clamp(s, 0.2, 1.0)) * PI * 0.5); }

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

// One triangle that covers the screen; uv has its origin at the top left.
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: VOut;
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}
