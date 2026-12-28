import { badge, black, graphite, panel, pattern, rubber, silver, trim } from './suit.js'

const { cos, sin, PI } = Math

// Both boots point along -Z in their own binding. A broad toe box rolls
// into the instep and forward-leaning cuff, keeping the ankle inside it.
const soft = pattern([
  [0.019, 0, 0], [0.019, 0.066, 0.151, -0.019],
  [0.039, 0.073, 0.16, -0.019], [0.056, 0.074, 0.161, -0.019],
  [0.063, 0.073, 0.16, -0.019], [0.089, 0.074, 0.159, -0.019],
  [0.103, 0.073, 0.153, -0.015], [0.119, 0.072, 0.126, 0.005],
  [0.135, 0.072, 0.098, 0.02], [0.149, 0.069, 0.08, 0.03],
  [0.16, 0.063, 0.07, 0.032], [0.177, 0.056, 0.059, 0.039],
  [0.193, 0.045, 0.048, 0.04], [0.193, 0, 0, 0.04],
], (p, a, i) => {
  if (i < 9) p[0] *= 1 + 0.49 * cos(a) ** 2
  if (i <= 5) p[1] += 0.012 * Math.max(0, -cos(a)) ** 8
})

// Padded straps wrap over the tongue. Use the same curve to seat both
// the ratchets and the binding's ladder straps on the sides.
function strap(b, row, height) {
  const edge = (u, t, lift) => {
    const a = PI + (u - 0.5) * 3.64
    return soft(a, row + t * height + 1.07 * cos(a) ** 2, lift)
  }
  b.patch(20, 6, (u, t) => edge(u, t, 0.009 + 0.007 * sin(PI * t)), black)
  for (const k of [0, 1]) {
    b.patch(20, 1, (u, t) => edge(u, k, 0.009 * t), rubber)
    b.patch(20, 1, (u, t) => edge(u, k + (0.5 - k) * t * 0.19, 0.012), graphite)
  }
  b.patch(20, 3, (u, t) => edge(u, 0.31 + t * 0.38, 0.018), graphite)
  for (const k of [0.08, 0.92]) {
    const [x, y, z] = edge(k, 0.5, 0.017)
    const side = Math.sign(x)
    const anchor = [side * 0.07, 0.012, z + 0.043]
    b.rod(anchor, [x, y, z], 0.015, black, 0.012, 8)
    b.rod(anchor, [side * 0.086, 0.012, anchor[2]], 0.009, graphite, 0.009, 10)
    b.round(x, y, z, 0.018, 0.031, 0.053, 0.006, rubber, null, 1)
    b.box(x + side * 0.01, y, z, 0.009, 0.019, 0.05, trim, 0, [0.17, 0, 0])
    b.box(x + side * 0.015, y - 0.003, z + 0.011, 0.005, 0.009, 0.022, black, 0, [0.17, 0, 0])
    b.rod([x, y, z - 0.013], [x + side * 0.017, y, z - 0.013], 0.008, black, 0.008, 10)
  }
}

export function boardBoot(b, accent) {
  b.round(0, -0.003, -0.009, 0.159, 0.022, 0.278, 0.01, black, null, 1)
  b.round(0, 0.013, -0.009, 0.152, 0.015, 0.284, 0.007, rubber, null, 1)
  panel(b, soft, 0, 2, black, 28)
  panel(b, soft, 2, 4, graphite, 28)
  panel(b, soft, 4, 6, rubber, 28)
  panel(b, soft, 6, 9, graphite, 28)
  panel(b, soft, 9, 13, black, 28)
  b.patch(10, 4, (u, t) => soft(PI + (u - 0.5) * 1.14, 6 + 4 * t, 0.004), rubber)
  // Scuff guard and separate rubber lugs along the outside of the sole.
  const insert = [accent[0] * 0.28, accent[1] * 0.28, accent[2] * 0.28, 8]
  for (const k of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const a = k * (0.36 + 0.24 * i)
      const [x, y, z] = soft(a, 1.75, -0.003)
      const [tx, , tz] = soft(a + 0.01, 1.75, -0.003)
      const tread = i === 1 || i === 8 ? insert : black
      b.box(x, y, z, 0.014, 0.021, 0.024, tread, 0, [0, Math.atan2(tx - x, tz - z), 0])
    }
    b.patch(10, 4, (u, v) => soft(k * (0.97 + 1.09 * u), 3.8 + v * (1.84 + sin(PI * u)), 0.003), black)
    badge(b, (x, y) => soft(k * (2.43 + x / 0.1), 4.3 + y / 0.026, 0.003), 0.013, accent)
  }
  strap(b, 4.9, 1.55)
  strap(b, 7.13, 1.96)
  // Highback sweeps around the heel with a narrow reflective top edge.
  const back = (u, v, lift = 0) => {
    const a = (u - 0.5) * (3.4 - 1.64 * v)
    return [(0.088 + lift) * sin(a), 0.012 + 0.213 * v - 0.046 * a * a * v, 0.046 + (0.117 + lift) * cos(a) - 0.038 * v]
  }
  b.patch(16, 5, back, graphite)
  b.patch(16, 1, (u, v) => back(u, 1 + 0.038 * v), accent)
  b.patch(16, 2, (u, v) => back(u, 0.06 + 0.23 * v, 0.003), black)
  b.patch(16, 1, (u, v) => back(u, 0.29 + 0.039 * v, 0.003), trim)
  b.patch(10, 4, (u, v) => back(0.26 + 0.48 * u, 0.24 + 0.76 * v, 0.005 * sin(PI * u) + 0.002), rubber)
  badge(b, (x, y) => back(0.5 + x / 0.24, 0.48 + y / 0.2, 0.009), 0.021, trim)
}

const petrol = [0.009, 0.063, 0.112, 9]
const midnight = [0.006, 0.037, 0.071, 9]
const ocean = [0.013, 0.249, 0.419, 9]
const cyan = [0.115, 0.522, 0.73, 9]
const copper = [0.69, 0.211, 0.048, 9]

// The instep slopes down into a small toe welt. The heel notch fits under
// the lever while the shin pivots inside the trouser cuff.
const hard = pattern([
  [0.053, 0, 0], [0.053, 0.062, 0.16, -0.035], [0.058, 0.067, 0.16, -0.035],
  [0.064, 0.068, 0.16, -0.035], [0.067, 0.067, 0.148, -0.032],
  [0.095, 0.071, 0.149, -0.033], [0.111, 0.07, 0.147, -0.032],
  [0.127, 0.068, 0.138, -0.023], [0.144, 0.068, 0.114, -0.004],
  [0.162, 0.07, 0.094, 0.011], [0.189, 0.068, 0.08, 0.015],
  [0.211, 0.063, 0.07, 0.015], [0.228, 0.054, 0.059, 0.015],
  [0.242, 0.047, 0.054, 0.015], [0.242, 0, 0, 0.015],
], (p, a, i) => {
  if (i < 9) p[0] *= 1 + 0.5 * cos(a) ** 2
})

// Keep the small decoration and buckle feet on the curved shell, including
// the taper towards the toes. z is measured from the binding centre.
function angleAt(z, row) {
  const heel = hard(0, row)[2], toe = hard(PI, row)[2]
  return Math.acos(Math.max(-1, Math.min(1, (2 * z - heel - toe) / (heel - toe))))
}

function flank(side, z, row, lift = 0) {
  const p = hard(side * angleAt(z, row), row)
  p[0] += side * lift
  return p
}

function buckle(b, side, row, centre, width, height) {
  // A wire bail hooks over the tongue. The small copper lever closes on
  // the outside, mirrored on the other foot.
  const z = (t, y) => centre + width * t - y * 0.008
  const level = (t, y) => row + y * height + t * 0.33
  const catchAt = (t, y, lift) => flank(side, z(t, y), level(t, y), lift)
  const band = (u, t, lift) => {
    const r = level(t, 1)
    const arc = PI - angleAt(z(t, 1), r)
    return hard(side * (PI + arc * (2 * u - 1)), r + 0.81 * height * sin(PI * u), lift)
  }
  b.patch(16, 3, (u, t) => band(u, t * 2 - 1, 0.006), black)
  b.patch(16, 1, (u, t) => band(u, t * 0.8 - 0.4, 0.008), trim)
  b.patch(6, 4, (u, t) => catchAt(2 * u - 1, t, 0.004), black)
  const wire = [[-1, 1], [-1, 0.6], [-1, 0.15], [-0.78, 0], [0.78, 0], [1, 0.15], [1, 0.6], [1, 1]]
  b.tube(wire.map(([t, y]) => catchAt(t, y, 0.008)), 0.0036, cyan, false, 16)
  b.rod(catchAt(0, 0.24, 0.009), catchAt(0, 1, 0.012), 0.0045, copper, 0.006, 8)
  b.rod(catchAt(-1, 1, 0.008), catchAt(1, 1, 0.008), 0.004, silver, 0.004, 8)
  b.rod(band(1, -1, 0.006), band(1, 1, 0.006), 0.005, graphite, 0.005, 8)
}

export function skiBoot(b, side) {
  // Two rubber pads leave a gap under the arch between the binding jaws.
  for (const [z, length] of [[-0.134, 0.114], [0.078, 0.09]]) {
    b.round(0, 0.048, z, 0.109, 0.016, length, 0.008, black, null, 1)
    for (let i = -2; i <= 2; i++)
      b.box(0, 0.047, z + i * 0.016, 0.121 - 0.004 * i * i, 0.013, 0.012, rubber)
  }
  panel(b, hard, 0, 2, black, 24)
  panel(b, hard, 2, 4, midnight, 24)
  panel(b, hard, 4, 13, petrol, 32)
  panel(b, hard, 13, 14, black, 32)
  // Overlapping tongue, heel cup and articulated ankle cuff.
  b.patch(16, 5, (u, t) => hard(PI + (u - 0.5) * 1.22, 6.1 + 5 * t, 0.003), petrol)
  b.patch(24, 4, (u, v) => {
    const a = PI * (u - 0.5)
    return hard(a, 3.97 + v * (1.1 + 2.45 * cos(a)), 0.002)
  }, midnight)
  b.patch(20, 5, (u, v) => {
    const a = 3.9 * (u - 0.5)
    return hard(a, 6.4 + (1 - cos(a)) * 1.98 + v * 3.5, 0.003)
  }, petrol)
  for (const k of [-1, 1]) {
    const axle = lift => flank(k, 0.024, 9.24, lift)
    b.rod(axle(0), axle(0.006), 0.022, black, 0.018, 16)
    b.rod(axle(0.006), axle(0.007), 0.012, copper, 0.012, 12)
    b.rod(axle(0.007), axle(0.008), 0.008, graphite, 0.008, 10)
    for (const z of [-0.079, -0.053])
      b.patch(4, 4, (u, v) => flank(k, z + 0.018 * u - 0.03 * v, 4.18 + 1.25 * v, 0.002), ocean)
    badge(b, (x, y) => flank(k, -0.043 + x, 4.84 + y / 0.019 - x / 0.066, 0.004), 0.024, silver)
  }
  buckle(b, side, 7.09, -0.054, 0.015, 1.63)
  buckle(b, side, 5.9, -0.119, 0.012, 1.36)
}

export function binding(b) {
  // Low mounting rails and toe stop.
  b.round(0, 0.026, -0.035, 0.095, 0.017, 0.44, 0.006, rubber, null, 1)
  for (const z of [-0.16, 0.09]) b.box(0, 0.036, z, 0.102, 0.01, 0.125, black)
  b.round(0, 0.053, -0.216, 0.092, 0.05, 0.075, 0.016, rubber, null, 1)
  b.box(0, 0.082, -0.215, 0.077, 0.012, 0.046, trim, 0, [-0.22, 0, 0])
  b.box(0, 0.088, -0.218, 0.045, 0.009, 0.039, graphite, 0, [-0.22, 0, 0])
  for (const k of [-1, 1]) {
    b.round(k * 0.043, 0.072, -0.197, 0.031, 0.031, 0.063, 0.009, silver, [0.52, k * 0.24, 0], 1)
    b.rod([k * 0.049, 0.039, 0.114], [k * 0.063, 0.028, 0.034], 0.003, trim, 0.003, 6)
    b.rod([k * 0.063, 0.028, 0.034], [k * 0.067, 0.027, -0.021], 0.005, black, 0.005, 6)
  }
  b.round(0, 0.056, 0.153, 0.092, 0.051, 0.106, 0.011, black, null, 1)
  b.round(0, 0.111, 0.147, 0.072, 0.122, 0.031, 0.012, black, [0.58, 0, 0], 1)
  b.box(0, 0.11, 0.129, 0.073, 0.079, 0.014, silver, 0, [0.58, 0, 0])
  b.round(0, 0.159, 0.184, 0.094, 0.032, 0.058, 0.012, rubber, [0.58, 0, 0], 1)
  for (const y of [-0.007, 0.004])
    b.box(0, 0.159 + y, 0.21 + y * 0.65, 0.069, 0.004, 0.008, graphite, 0, [0.58, 0, 0])
  b.rod([-0.053, 0.077, 0.13], [0.053, 0.077, 0.13], 0.027, silver, 0.027, 16)
  b.rod([-0.054, 0.077, 0.13], [0.054, 0.077, 0.13], 0.013, graphite, 0.013, 12)
  b.rod([-0.055, 0.077, 0.13], [0.055, 0.077, 0.13], 0.01, trim, 0.01, 12)
}
