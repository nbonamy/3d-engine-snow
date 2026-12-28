import { badge, black, graphite, panel, pattern, rubber, silver, trim } from './suit.js'

const { sin, cos, abs, PI } = Math

// The face tucks into the neck warmer. Shape the cheeks, bridge and chin
// on one surface so the nose still fits the visor when the head turns.
const skin = [0.78, 0.353, 0.208, 8]
const bridge = [0, 0, 0, 0, 0, 0, 0.003, 0.022, 0.033, 0.032, 0.023, 0.012, 0]
const wing = [0, 0, 0, 0, 0, 0, 0, 0.011, 0.01, 0.004, 0, 0, 0]
const face = pattern([
  [-0.116, 0.017, 0.034, -0.063],
  [-0.111, 0.046, 0.064, -0.054],
  [-0.098, 0.065, 0.082, -0.044],
  [-0.084, 0.073, 0.087, -0.036],
  [-0.068, 0.079, 0.094, -0.034],
  [-0.056, 0.082, 0.097, -0.034],
  [-0.038, 0.088, 0.1, -0.028],
  [-0.029, 0.091, 0.102, -0.026],
  [-0.021, 0.092, 0.103, -0.025],
  [-0.013, 0.094, 0.106, -0.021],
  [0.002, 0.096, 0.107, -0.018],
  [0.036, 0.097, 0.11, -0.014],
  [0.073, 0.1, 0.116, -0.008],
], (p, a, i) => {
  const centre = Math.max(0, -cos(a)), x = abs(p[0])
  p[2] -= bridge[i] * Math.exp(-((x / 0.012) ** 2))
  p[2] -= wing[i] * Math.exp(-(((x - 0.015) / 0.006) ** 2))
  p[2] -= centre ** 5 * (1 - centre ** 20) * (i > 5 ? 0.012 : 0.006)
})

function jaw(b) {
  // Concentrate the vertices on the front half of the head.
  b.patch(56, 12, (u, t) => {
    const x = 2 * u - 1
    return face(PI + x * (0.78 + 0.82 * x * x), Math.round(12 * t))
  }, skin)
  b.oval(0, 0, 0.02, 0.107, 0.11, 0.108, black)
  b.oval(0, -0.093, 0.022, 0.089, 0.121, 0.086, rubber)
  for (const k of [-1, 1])
    b.oval(k * 0.011, -0.03, -0.143, 0.004, 0.0015, 0.003, [0.17, 0.055, 0.031, 8], null, 8)
  for (const lip of [-1, 0, 1]) {
    const tone = lip > 0 ? [0.53, 0.179, 0.12, 8] : lip < 0 ? [0.74, 0.257, 0.18, 8] : [0.155, 0.039, 0.025, 8]
    b.patch(16, 3, (u, t) => {
      const x = 2 * u - 1
      const a = PI - 0.31 * x
      const full = 1 - x * x
      const width = lip > 0 ? 0.0035 + 0.0014 * sin(PI * abs(x)) : 0.0055
      const edge = lip ? lip * (0.0007 + t * width) : (2 * t - 1) * 0.0007
      const y = -0.057 + 0.0015 * x * x + edge * full
      const p = face(a, 5 + (y + 0.056) / (y < -0.056 ? 0.012 : 0.018))
      p[2] -= (0.0009 + (lip ? 0.0028 * sin((1 - t) * 2.3) : 0.0021)) * full
      return p
    }, tone)
  }
}

const shell = pattern([
  [0.003, 0.118, 0.138, -0.003],
  [0.008, 0.126, 0.149, -0.004],
  [0.016, 0.13, 0.153, -0.005],
  [0.036, 0.132, 0.155, -0.005],
  [0.062, 0.131, 0.155, -0.003],
  [0.092, 0.128, 0.151],
  [0.116, 0.118, 0.142, 0.002],
  [0.139, 0.102, 0.126, 0.003],
  [0.158, 0.078, 0.096, 0.005],
  [0.17, 0.049, 0.067, 0.006],
  [0.176, 0.025, 0.034, 0.006],
  [0.178, 0, 0, 0.006],
], (p, a, i) => {
  // Raise and extend the brim above the lens, drop the back below the strap.
  const front = Math.max(0, -cos(a))
  p[1] += (0.067 * (1 - (1 - front) ** 2.4) - 0.019 * Math.max(0, cos(a))) * Math.max(0, 1 - Math.max(0, i - 2) / 6)
  p[2] -= 0.008 * front ** 4 * Math.max(0, 1 - abs(i - 2) / 3)
})

// The bottom edge follows the cheek and rises around the nose. A single
// toric lens wraps into the two strap mounts just in front of the ears.
function lens(u, v, rim = 0, depth = 0) {
  const x = 2 * u - 1
  const side = abs(x)
  const angle = x * (1.33 + rim * 4)
  const edge = 1 - Math.sqrt(1 - Math.min(1, side ** 12))
  const low = -0.017 + 0.017 * x * x + 0.028 * Math.exp(-55 * x * x) + 0.012 * edge - rim
  const high = 0.072 - 0.012 * x * x - 0.011 * edge + rim
  // Bend a single sheet, then cut the outline. Bending along the cut
  // edge would warp the reflection above the nose.
  const y = low + (high - low) * v
  const dome = 1 - ((y - 0.027) / 0.046) ** 2
  return [
    sin(angle) * (0.103 + depth + 0.068 * y + 0.003 * dome),
    y,
    -0.018 - (0.137 + depth + 0.009 * dome) * cos(angle),
  ]
}

function goggles(b, { accent }) {
  const glass = [0.007, 0.32, 1.58, 19]
  b.patch(48, 12, (u, v) => lens(u, v), glass)
  b.patch(36, 6, (u, v) => lens(u, v, 0.006, -0.004), rubber)
  for (const k of [0, 1]) {
    b.patch(36, 1, (u, t) => lens(u, k, 0.006, -0.004 - 0.031 * t), black)
    b.patch(8, 1, (v, t) => lens(k, v, 0.006, -0.004 - 0.028 * t), black)
  }
  // Wrap the elastic round the shell, with a reflective welt and a rear clip.
  const band = (a, t, lift = 0) => {
    const rear = cos(a)
    return [(0.132 + lift) * sin(a), 0.002 + 0.042 * t + 0.008 * rear, (0.155 + lift) * rear - 0.004]
  }
  b.patch(36, 2, (u, v) => band(3.64 * (u - 0.5), v), black)
  for (const y of [0, 0.94])
    b.patch(36, 1, (u, v) => band(3.64 * (u - 0.5), y + 0.06 * v, 0.001), trim)
  for (const k of [-1, 1]) {
    for (const a of [0.5, 0.68, 0.86])
      b.patch(3, 1, (u, v) => band(k * (a + 0.09 * u + 0.09 * v), 0.1 + 0.8 * v, 0.002), accent)
    b.round(k * 0.114, 0.023, -0.048, 0.033, 0.048, 0.059, 0.01, black, [0, k * 0.47, 0], 1)
    b.rod([k * 0.12, 0.023, -0.051], [k * 0.133, 0.023, -0.058], 0.018, graphite, 0.016, 16)
    b.rod([k * 0.131, 0.023, -0.057], [k * 0.134, 0.023, -0.059], 0.011, rubber, 0.011, 12)
    b.box(k * 0.135, 0.023, -0.06, 0.002, 0.014, 0.003, trim, 0, [0.3, k * 0.47, 0])
  }
  b.round(0, 0.031, 0.155, 0.032, 0.063, 0.014, 0.006, graphite, null, 1)
  b.box(0, 0.024, 0.163, 0.021, 0.005, 0.002, silver)
}

// A raised moulding around each air inlet follows the shell curvature.
function vent(b, side, a, row, width, height, sweep) {
  const inlet = (u, t, scale, lift) => {
    const v = (t - 0.5) * scale
    const x = (u - 0.5) * scale * (1 - 0.38 * v - 0.23 * (2 * v) ** 4)
    return shell(side * (a + x * width + sweep * v), row + height * v, lift)
  }
  b.patch(5, 6, (u, v) => inlet(u, v, 1, 0.0027), graphite)
  b.patch(5, 6, (u, v) => inlet(u, v, 0.81, 0.004), black)
}

export function helmet(b, palette) {
  jaw(b)
  b.patch(40, 1, (u, t) => shell(2 * PI * u, 0, -0.048 * t), black)
  panel(b, shell, 0, 2, black, 40)
  panel(b, shell, 2, 11, [0.024, 0.032, 0.046, 9], 48)
  badge(b, (x, y) => shell(PI - x / 0.132, 2.45 + y / 0.013, 0.002), 0.013, trim)
  for (const k of [-1, 1]) {
    b.oval(k * 0.107, -0.016, 0.007, 0.022, 0.062, 0.061, black, [0.25, 0, 0])
    b.oval(k * 0.121, -0.019, 0.009, 0.01, 0.043, 0.044, graphite, [0.25, 0, 0], 12)
    b.rod([k * 0.116, -0.012, -0.04], [k * 0.068, -0.097, -0.055], 0.009, black)
    for (const row of [4.68, 5.58])
      b.patch(6, 2, (u, v) => shell(k * (0.151 + 0.48 * u), row + 0.35 * v - u * 0.3, 0.0018), black)
    vent(b, k, 0.71, 7.6, 0.19, 2, -0.15)
    vent(b, k, 2.5, 7.23, 0.22, 2.4, -0.12)
    vent(b, k, 2.11, 4.12, 0.48, 1.02, -0.16)
  }
  goggles(b, palette)
}
