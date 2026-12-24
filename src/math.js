// Metres, seconds. Distance s increases down the mountain along world -Z.
export const dt = 1 / 120
export const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
export const mix = (a, b, t) => a + (b - a) * t
export const approach = (a, b, rate, seconds) => mix(a, b, 1 - Math.exp(-rate * seconds))
// Smooth transitions keep the bank normals continuous as the run opens up.
export function zone(s, from, to, ramp) {
  const t = clamp(Math.min(s - from, to - s) / ramp)
  return t * t * (3 - 2 * t)
}
