import { PlaneGeometry } from 'three'
import { upperArm, forearm, legSegment } from './rig.js'

const { sin, cos, abs, PI } = Math
export const black = [0.009, 0.014, 0.026, 8],
  rubber = [0.025, 0.032, 0.047, 8]
const pants = [0.076, 0.134, 0.178, 26]
export const orange = {
  shell: [2.58, 0.16, 0.022, 26],
  dark: [0.85, 0.029, 0.006, 8],
  accent: [1.45, 0.49, 0.032, 8],
}
export const blue = {
  shell: [0.014, 0.35, 2.85, 26],
  dark: [0.011, 0.086, 0.83, 8],
  accent: [0.085, 1.64, 2.1, 8],
}
export const navy = [0.038, 0.064, 0.084, 26],
  white = [0.96, 0.965, 0.9, 9],
  trim = [0.34, 0.4, 0.43, 9]

export const graphite = [0.048, 0.067, 0.092, 8]
export const silver = [0.74, 0.82, 0.86, 8]

// A row gives the height, half-width, half-depth and fore/aft offset.
// Interpolate along the same pattern for panels, seams and snow deposits.
// The angle starts on the rider's back, increasing towards the right.
export function pattern(rows, shape) {
  function sample(a, i, lift) {
    const [y, x, z = x, offset = 0] = rows[i]
    const p = [(x + lift) * sin(a), y, (z + lift) * cos(a) + offset]
    if (shape) shape(p, a, i)
    return p
  }
  return (a, row, lift = 0) => {
    const i = Math.floor(row), p = sample(a, i, lift)
    if (i === row) return p
    const q = sample(a, i + 1, lift)
    return p.map((v, k) => v + (q[k] - v) * (row - i))
  }
}

export function panel(b, point, from, to, material, segments = 32) {
  // Measure the cloth along its length so a short cuff or a narrow fold
  // doesn't get an entire square of nylon squeezed into a few millimetres.
  const g = new PlaneGeometry(1, 1, segments, to - from)
  const { position, uv } = g.attributes
  const width = point === trouser || point === sleeve ? 0.46 : 1
  for (let i = 0; i < position.count; i++) {
    const u = (i % (segments + 1)) / segments
    const row = to - Math.floor(i / (segments + 1))
    const p = point(2 * PI * u - PI / 2, row)
    position.setXYZ(i, ...p)
    uv.setXY(i, u * width, 0.28 + p[1] * 0.64)
  }
  g.computeVertexNormals()
  b.emit(g, material)
}

// The hem hangs lower at the rear and the high yoke climbs under each arm.
// Put the slack towards the waist, leaving the shoulders taut.
const jacket = pattern([
  [0.045, 0.1, 0.09], [0.045, 0.205, 0.164],
  [0.065, 0.206, 0.166], [0.082, 0.218, 0.176],
  [0.107, 0.215, 0.169], [0.134, 0.199, 0.157],
  [0.155, 0.21, 0.166], [0.179, 0.198, 0.155],
  [0.223, 0.2, 0.15], [0.272, 0.214, 0.155],
  [0.335, 0.229, 0.163], [0.343, 0.231, 0.163],
  [0.356, 0.232, 0.164], [0.399, 0.229, 0.16],
  [0.442, 0.204, 0.142], [0.464, 0.162, 0.128],
  [0.473, 0.108, 0.103],
], (p, a, i) => {
  const waist = Math.max(0, 1 - abs(i - 5) / 5)
  const fold = waist * (0.005 * sin(a * 3 + i) + 0.0025 * sin(a * 6 - 0.72 * i))
  p[0] += fold * sin(a)
  p[2] += fold * cos(a)
  p[1] += waist * 0.009 * sin(a * 2 + i * 0.39) - 0.021 * cos(a) * Math.max(0, 1 - i / 7)
  p[1] -= Math.max(0, cos(a)) ** 4 * (i >= 10 && i <= 12 ? 0.067 : i === 9 ? 0.044 : 0)
})

const hood = pattern([
  [0.407, 0.154, 0.112, 0.019], [0.416, 0.165, 0.148, 0.026],
  [0.44, 0.177, 0.178, 0.032], [0.46, 0.175, 0.174, 0.03],
  [0.489, 0.186, 0.183, 0.024], [0.514, 0.18, 0.184, 0.017],
  [0.543, 0.173, 0.179, 0.006], [0.551, 0.162, 0.167, 0.003],
  [0.541, 0.14, 0.15], [0.422, 0.109, 0.115],
], (p, a, i) => {
  const rear = Math.max(0, cos(a))
  p[1] += (0.006 * (i / 9) ** 2 - 0.036 * Math.max(0, 1 - i / 5)) * rear
  p[1] += 0.008 * sin(3 * a + i * 0.25) - 0.037 * Math.max(0, -cos(a)) ** 10
  p[2] += (0.01 * sin(5 * a - i * 0.55) - 0.012) * rear
})

// A webbing strip or zip follows the sewing pattern, including the folds.
function tape(b, cut, start, end, angle, width, material, lift = 0.003) {
  b.patch(2, end - start, (u, t) => cut(angle(t) + (u - 0.5) * width, start + t * (end - start), lift), material)
}

// Twin peaks sewn onto the face of the fabric.
export function badge(b, point, size, colour) {
  for (const [x, y, w, h] of [[-1, 0, 0.88, 1], [-0.12, 1, 0.88, -1], [0.22, 0.54, 0.22, 0.23], [0.44, 0.77, 0.67, -0.77]])
    b.patch(4, 1, (u, v) => point((x + w * u) * size, (y + h * u + 0.18 * v) * size), colour)
}

export function coat(b, palette) {
  const { shell, dark, accent } = palette
  panel(b, jacket, 0, 2, graphite)
  panel(b, jacket, 2, 10, shell)
  panel(b, jacket, 10, 11, accent)
  panel(b, jacket, 11, 12, dark)
  panel(b, jacket, 12, 16, navy)
  panel(b, hood, 0, 6, graphite)
  panel(b, hood, 6, 7, black)
  panel(b, hood, 7, 9, rubber)
  tape(b, jacket, 2, 15, () => PI, 0.114, rubber)
  tape(b, jacket, 2, 15, () => PI, 0.025, trim, 0.005)
  tape(b, hood, 0, 7, () => PI, 0.143, black)
  tape(b, hood, 0, 7, () => PI, 0.032, trim, 0.006)
  b.rod(hood(PI, 6, 0.009), hood(PI + 0.053, 4, 0.013), 0.005, accent, 0.007)
  for (const k of [-1, 1]) {
    const pocket = t => PI + k * (0.78 + 0.24 * t)
    tape(b, jacket, 4, 8, pocket, 0.07, dark)
    tape(b, jacket, 4, 8, pocket, 0.033, black, 0.006)
    b.rod(jacket(pocket(1), 8, 0.008), jacket(pocket(0.82), 7.3, 0.011), 0.005, accent)
    tape(b, hood, 2, 6, () => k * 0.74, 0.026, black)
  }
  badge(b, (x, y) => jacket(PI + 0.42 - x / 0.225, 12.35 + y / 0.043, 0.004), 0.021, white)
  badge(b, (x, y) => jacket(x / 0.23, 12.07 + y / 0.117, 0.004), 0.045, silver)
}

export const jacketSnow = [
  [75, 0.009, rand => jacket(rand() - 0.5, 8 + 5 * rand(), 0.006)],
  [95, 0.012, rand => jacket(rand() * 1.6 - 0.8, 7 + 3 * rand(), 0.004)],
  [55, 0.012, rand => hood(rand() * 1.5 - 0.75, 4 + 2.7 * rand(), 0.003)],
]

const seat = pattern([
  [-0.108, 0], [-0.086, 0.126, 0.1], [-0.055, 0.176, 0.143],
  [0.002, 0.194, 0.163], [0.045, 0.184, 0.14], [0.085, 0.163, 0.105],
  [0.135, 0.14, 0.096], [0.14, 0],
])

export function bib(b) {
  panel(b, seat, 0, 7, pants)
}

export const seatSnow = [[84, 0.011, rand => seat((rand() - 0.5) * PI, 2.2 + 1.8 * rand(), 0.003)]]

// Limb patterns run down the arm or leg. The seam at the pivot is shared
// by the two sections, including when a rigid rider bends a joint.
function fold(p, a, i) {
  const ripple = 0.003 * sin(3 * a + i) + 0.0015 * sin(7 * a - i)
  p[0] += ripple * sin(a)
  p[2] += ripple * cos(a)
  p[1] += 0.007 * sin(2 * a + i * 0.43)
}

const ankle = 2 * legSegment
const trouser = pattern([
  [-0.064, 0], [-0.045, 0.079], [-0.014, 0.103, 0.111],
  [0.035, 0.109, 0.117], [0.093, 0.11, 0.116], [0.138, 0.102, 0.108],
  [0.187, 0.104, 0.114], [0.236, 0.098, 0.106], [0.281, 0.096, 0.099],
  [0.314, 0.087, 0.091], [0.339, 0.095, 0.099], [0.36, 0.089, 0.094],
  [0.376, 0.095, 0.096], [legSegment, 0.091, 0.098],
  [0.443, 0.089, 0.096], [0.478, 0.085, 0.089], [0.513, 0.093, 0.094],
  [0.541, 0.088, 0.1], [0.58, 0.094, 0.102], [0.622, 0.092, 0.097],
  [0.67, 0.088, 0.093], [0.696, 0.095], [0.724, 0.089],
  [0.756, 0.093], [ankle - 0.009, 0.09], [ankle + 0.026, 0.096], [ankle + 0.029, 0.063],
], (p, a, i) => {
  if (i > 0) fold(p, a, i)
  if (i >= 10 && i <= 16) p[1] -= cos(a) * 0.016
})

function thigh(b, side) {
  panel(b, trouser, 0, 13, pants, 24)
  // The welded pocket follows the thigh, even in a deep crouch.
  const pocket = (u, t, lift = 0) => {
    const a = side * (0.82 + u * 1.37 + 0.08 * t)
    return trouser(a, 4.7 + 3.3 * t + 0.22 * u, 0.003 + lift + 0.009 * sin(PI * u) * sin(PI * t))
  }
  b.patch(8, 6, (u, t) => pocket(u, t), graphite)
  b.patch(8, 1, (u, t) => pocket(0.06 + 0.88 * u, 0.11 + 0.07 * t, 0.003), black)
  b.rod(pocket(0.22, 0.14, 0.006), pocket(0.26, 0.31, 0.009), 0.004, trim, 0.005, 6)
}

function calf(b, side) {
  panel(b, trouser, 13, 21, pants, 24)
  panel(b, trouser, 21, 25, navy, 24)
  panel(b, trouser, 25, 26, black, 24)
  tape(b, trouser, 15, 25, t => side * (1.34 + 0.27 * sin(PI * t)), 0.042, black)
  // The storm flap covers the foot of the zip, with a press stud at the hem.
  const flap = (u, t, lift) => trouser(side * (1.07 + 0.7 * u), 24 + t - (1 - t) * (1 - u) ** 3, lift)
  b.patch(8, 3, (u, t) => flap(u, t, 0.004), graphite)
  b.rod(flap(0.76, 0.52, 0.003), flap(0.76, 0.52, 0.008), 0.011, black, 0.011, 12)
  b.rod(flap(0.76, 0.52, 0.008), flap(0.76, 0.52, 0.011), 0.009, silver, 0.0075, 12)
}

const wrist = upperArm + forearm
const sleeve = pattern([
  [-0.074, 0], [-0.064, 0.047], [-0.042, 0.075], [-0.008, 0.09, 0.1],
  [0.033, 0.093, 0.103], [0.074, 0.09, 0.096], [0.084, 0.089, 0.095],
  [0.103, 0.088, 0.093], [0.144, 0.084, 0.089], [0.194, 0.085, 0.092],
  [0.242, 0.08, 0.084], [0.264, 0.086, 0.089], [0.286, 0.078, 0.083],
  [0.313, 0.087, 0.09], [upperArm, 0.082, 0.088],
  [0.353, 0.084, 0.09], [0.376, 0.078], [0.406, 0.082, 0.086],
  [0.45, 0.077, 0.083], [0.481, 0.08], [0.503, 0.073], [0.525, 0.078],
  [wrist - 0.103, 0.081], [wrist - 0.071, 0.072], [wrist - 0.049, 0.065],
  [wrist - 0.03, 0.055], [wrist - 0.02, 0.05],
], (p, a, i) => {
  if (i > 3 && i < 22) fold(p, a, i)
  if (i >= 4 && i <= 8) p[1] += 0.022 * sin(a) ** 2 - 0.012 * cos(a)
})

function shoulder(b, side, { shell, accent, dark }) {
  panel(b, sleeve, 0, 5, navy, 24)
  panel(b, sleeve, 5, 6, dark, 24)
  panel(b, sleeve, 6, 7, accent, 24)
  panel(b, sleeve, 7, 14, shell, 24)
  if (side < 0) {
    // Lift pass pocket on the outside of the left arm.
    const zip = t => -1.19 - 0.18 * t
    tape(b, sleeve, 8, 11, zip, 0.136, dark)
    tape(b, sleeve, 8, 11, zip, 0.06, black, 0.004)
    b.rod(sleeve(zip(0), 8, 0.007), sleeve(zip(0.23), 8.6, 0.009), 0.004, trim, 0.005, 6)
  }
}

function glove(b, side, { shell, dark }) {
  panel(b, sleeve, 14, 21, shell, 24)
  panel(b, sleeve, 21, 22, dark, 24)
  panel(b, sleeve, 22, 23, black, 24)
  panel(b, sleeve, 23, 24, graphite, 24)
  panel(b, sleeve, 24, 26, black, 24)
  // The thumb closes on the inside of the grip. The knuckle pad follows
  // the back of the hand as the wrist turns to plant the pole or grab.
  b.oval(0, wrist + 0.005, 0, 0.055, 0.072, 0.057, rubber, null, 14)
  b.oval(-side * 0.043, wrist + 0.006, 0.023, 0.026, 0.049, 0.03, black, [0.35, 0, -side * 0.32], 12)
  b.oval(side * 0.039, wrist + 0.006, 0, 0.02, 0.053, 0.047, black, null, 12)
  b.rod([side * 0.058, wrist, -0.02], [side * 0.058, wrist + 0.009, 0.017], 0.003, trim, 0.003, 6)
}

// Skis and board use the entire sleeve or trouser leg on one skin.
// The snowmobile uses the same pattern with independently posed halves.
export function limb(b, leg, side, palette, upper) {
  const pivot = leg ? legSegment : upperArm
  if (upper !== false) {
    if (leg) thigh(b, side)
    else shoulder(b, side, palette)
    if (upper) {
      const r = leg ? 0.094 : 0.086
      b.oval(0, pivot, 0, r, r, r, leg ? pants : palette.shell, null, 12)
    }
  }
  if (!upper) b.group(0, upper === false ? -pivot : 0, 0, 0, () => {
    if (leg) calf(b, side)
    else glove(b, side, palette)
  })
}

function deposit(pattern, row, end, pivot = 0) {
  return rand => {
    const p = pattern(2 * PI * rand(), row + (end - row) * rand(), 0.002)
    p[1] -= pivot
    return p
  }
}

export const limbSnow = [
  [[156, 0.013, deposit(trouser, 3, 10)]],
  [[270, 0.013, deposit(trouser, 16, 24, legSegment)]],
  [[49, 0.009, deposit(sleeve, 4, 10)]],
  [[94, 0.009, deposit(sleeve, 17, 23, upperArm)]],
]
