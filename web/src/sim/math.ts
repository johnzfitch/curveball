// Deterministic math for the sim.
//
// Math.atan is not guaranteed bit-identical across JS engines, and the hit test
// depends on the projection scale. This atan uses only + - * / and sqrt, which
// IEEE 754 defines exactly, so a replay gives the same result everywhere.

const HALF_PI = 1.5707963267948966;

export function atan(x: number): number {
  if (x !== x) return x;
  let sign = 1;
  if (x < 0) {
    sign = -1;
    x = -x;
  }
  let inv = false;
  if (x > 1) {
    inv = true;
    x = 1 / x;
  }
  // atan(x) = 2 atan(x / (1 + sqrt(1 + x^2))), three times: x <= 1 -> x < 0.1
  x = x / (1 + Math.sqrt(1 + x * x));
  x = x / (1 + Math.sqrt(1 + x * x));
  x = x / (1 + Math.sqrt(1 + x * x));
  const x2 = x * x;
  // Taylor series, Horner form. x2 < 0.01, 12 terms is below 1 ulp.
  let s = 0;
  for (let k = 11; k >= 0; k--) {
    s = (k % 2 === 0 ? 1 : -1) / (2 * k + 1) + x2 * s;
  }
  let r = 8 * x * s;
  if (inv) r = HALF_PI - r;
  return sign * r;
}

/** The original's `varA`: 75 * (sqrt(2) - 1), so scale(0) = 1 and scale(75) = 0.25. */
export const VAR_A = 31.066017;

const RAD_TO_DEG = 180 / 3.141592653589793;

/** Depth scale of the original arctangent projection. */
export function depthScale(z: number): number {
  return (90 - atan(z / VAR_A) * RAD_TO_DEG) / 90;
}
