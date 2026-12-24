import { ExtrudeGeometry, Matrix4, Shape, Vector2 } from 'three'

// Local axes for both pairs of runners: nose toward -Z, centre underfoot.
const charcoal = [0.015, 0.023, 0.039, 8]
const rubber = [0.006, 0.009, 0.014, 8]
const alloy = [0.4, 0.48, 0.58, 9]
const enamel = [0.012, 0.51, 0.65, 8]
const flame = [1.32, 0.125, 0.02, 8]
const ivory = [0.93, 0.94, 1, 8]
const reflector = [4, 0.032, 0.012, 29]
const { sin, cos, PI } = Math

function runner(b, width, length, curve, color, thickness = () => 0.031) {
  function surface(u, t, layer, stripe = 0) {
    const x = 2 * u - 1,
      z = 2 * t - 1
    const round = 1 - (1 - Math.sqrt(1 - x * x)) * 0.075
    const y = layer * thickness(z) + stripe
    return [width * x * (0.81 + 0.19 * z * z), y + curve * (z < 0 ? 1 : 0.38) * z ** 10, length * z * round]
  }
  for (const [layer, m] of [
    [0, charcoal],
    [1, color],
  ])
    b.patch(10, 36, (u, t) => surface(u, t, layer), m)
  for (const k of [0, 1]) {
    b.patch(36, 1, (t, h) => surface(k, t, h), charcoal)
    b.patch(10, 1, (u, h) => surface(u, k, h), charcoal)
  }
  for (const t of [0.09, 0.84, 0.9])
    b.patch(10, 4, (u, v) => surface(u, t + 0.026 * v + 0.014 * u, 1, 0.002), ivory)
}

function boot(b) {
  b.round(0, 0.098, -0.035, 0.133, 0.125, 0.318, 0.04, charcoal)
  b.round(0, 0.18, 0.018, 0.14, 0.238, 0.162, 0.04, rubber, [-0.14, 0, 0])
  for (const y of [0.137, 0.196, 0.248]) b.round(0, y, -0.007, 0.152, 0.025, 0.175, 0.012, alloy)
}

export function ski(b) {
  runner(b, 0.072, 0.91, 0.09, enamel, (z) => 0.018 - 0.012 * z ** 2)
  b.round(0, 0.026, -0.035, 0.108, 0.02, 0.432, 0.006, rubber)
  for (const z of [-0.21, 0.154]) {
    b.round(0, 0.068, z, 0.105, 0.083, 0.101, 0.02, rubber)
    b.box(0, 0.1, z, 0.088, 0.025, 0.073, flame)
  }
  boot(b)
}

// Pivot at the glove. The downhill basket trails the hand.
export function pole(b) {
  b.cyl(0, 0, 0, 0.022, 0.18, rubber)
  b.cyl(0, -0.565, 0, 0.009, 1.02, alloy)
  b.cyl(0, -0.25, 0, 0.011, 0.32, flame)
  b.cyl(0, -1, 0, 0.054, 0.013, charcoal)
  b.cyl(0, -1.082, 0, 0.007, 0.084, charcoal)
}

export function sledSki(b) {
  runner(b, 0.096, 0.63, 0.162, charcoal)
  b.rod([0, 0.17, -0.55], [0, 0.24, -0.38], 0.019, flame)
  b.rod([0, 0.24, -0.38], [0, 0.032, -0.24], 0.019, flame)
  b.round(0, 0.092, 0, 0.105, 0.14, 0.175, 0.035, alloy)
}

const graphite = [0.047, 0.065, 0.087, 8]
const gunmetal = [0.145, 0.192, 0.235, 9]
const lens = [0.48, 0.009, 0.006, 9]
const axleZ = 1.075,
  axleY = 0.211,
  span = 1.2,
  radius = 0.165
const arc = PI * radius
export const beltLength = 2 * (arc + span)

// Start at the rear contact patch, wrap up over the idler, return under
// the tunnel and come down around the drive sprocket. Local -Y faces out.
export function beltPose(distance) {
  const d = ((distance % beltLength) + beltLength) % beltLength
  const rear = d < arc + span
  const u = rear ? d : d - arc - span
  const angle = Math.min(PI, u / radius)
  const dz = radius * sin(angle) - Math.max(0, u - arc)
  return {
    y: axleY + (rear ? -radius : radius) * cos(angle),
    z: rear ? axleZ + dz : axleZ - span - dz,
    pitch: rear ? -angle : PI - angle,
  }
}

function undercarriage(b) {
  // Hollow belt with separate sidewalls. Leave the bogies visible between runs.
  const path = Array.from({ length: 97 }, (_, i) => beltPose((beltLength * i) / 96))
  function surface(u, v, depth) {
    const { y, z, pitch } = path[Math.round(v * 96)]
    return [(u - 0.5) * 0.424, y + depth * cos(pitch), z + depth * sin(pitch)]
  }
  for (const d of [0, 0.021]) b.patch(1, 96, (u, v) => surface(u, v, d), rubber)
  for (const side of [0, 1]) b.patch(1, 96, (u, v) => surface(side, v, u * 0.021), graphite)
  for (const k of [-1, 1]) {
    const x = 0.17 * k
    b.rod([x, 0.104, -0.16], [x, 0.104, 1.08], 0.027, gunmetal)
    b.rod([x, 0.39, 0.26], [x, 0.107, 0.79], 0.031, alloy)
    b.rod([x, 0.39, 0.98], [x, 0.12, 0.61], 0.025, gunmetal)
    const coil = Array.from({ length: 73 }, (_, i) => {
      const t = i / 72
      const a = 16 * PI * t
      return [x + 0.043 * cos(a), 0.346 - 0.155 * t + 0.038 * sin(a), 0.34 + 0.29 * t + 0.02 * sin(a)]
    })
    b.tube(coil, 0.008, flame, false, 80)
    const axle = [0, 0, PI / 2]
    for (const z of [axleZ - span, 0.19, 0.46, 0.73, axleZ]) {
      const big = z === axleZ || z < 0
      const r = big ? 0.144 : 0.077
      const y = r + 0.067
      b.cyl(x, y, z, r, 0.052, rubber, r, axle, 20)
      b.cyl(k * 0.198, y, z, r * 0.79, 0.012, gunmetal, r * 0.79, axle, 20)
      b.cyl(k * 0.206, y, z, r * 0.61, 0.012, charcoal, r * 0.61, axle, 20)
      b.cyl(k * 0.216, y, z, 0.029, 0.026, alloy, 0.029, axle, 8)
      if (big) b.ring(k * 0.207, y, z, 0.106, 0.007, enamel, [0, PI / 2, 0], 24)
    }
  }
}

function spokes(b) {
  for (const k of [-1, 1]) {
    const x = k * 0.211
    for (let i = 0; i < 6; i++) {
      const a = (PI * i) / 3
      b.rod([x, 0, 0], [x, 0.094 * sin(a), 0.094 * cos(a)], 0.011, gunmetal, 0.008, 5)
    }
  }
}

// Staggered split paddles with raised edges and worn, icy leading faces.
function paddle(b, odd) {
  const wear = [0.245, 0.31, 0.39, 8]
  for (const k of [-1, 1]) {
    const offset = odd ? 0.02 : -0.02
    const yaw = k * (odd ? 0.22 : -0.22)
    b.box(k * 0.069, -0.018, offset * 0.4, 0.12, 0.043, 0.025, graphite, 0, [0, yaw, 0])
    b.box(k * 0.174, -0.017, -offset * 0.38, 0.076, 0.04, 0.032, charcoal, 0, [0, -yaw, 0])
    b.box(k * 0.07, -0.04, offset * 0.4, 0.097, 0.004, 0.016, odd ? gunmetal : wear, 0, [0, yaw, 0])
    b.box(k * 0.169, -0.038, -offset * 0.38, 0.058, 0.004, 0.021, wear)
    b.box(k * 0.139, -0.009, 0.034, 0.022, 0.019, 0.023, gunmetal)
    b.cyl(k * (odd ? 0.028 : 0.096), -0.043, offset * (odd ? 0.85 : 0.1), 0.008, 0.009, alloy, 0.007, null, 6)
  }
}

// A stamped panel in the vehicle's rear elevation, with a small rolled edge.
function panel(b, outline, z, depth, bevel, mat) {
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)))
  const mesh = new ExtrudeGeometry(shape, { depth, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel })
  b.emit(mesh.translate(0, 0, z), mat)
}

function brakeLight(b) {
  for (const k of [-1, 1]) {
    panel(
      b,
      [
        [0.02, 0.483],
        [0.164, 0.509],
        [0.154, 0.486],
        [0.033, 0.465],
      ].map(([x, y]) => [k * x, y]),
      1.305,
      0.004,
      0.002,
      [9, 0.14, 0.024, 29],
    )
  }
}

function snowFlap(b) {
  const outline = [
    [0.223, 0],
    [0.211, -0.093],
    [0.185, -0.148],
    [0.12, -0.164],
    [0.062, -0.178],
  ]
  panel(b, [...outline, ...outline.map(([x, y]) => [-x, y]).reverse()], 0, 0.015, 0.006, graphite)
  for (const k of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = k * (0.112 + 0.035 * i)
      b.rod([x, -0.032, 0.02], [x - k * 0.021, -0.141 + i * 0.011, 0.02], 0.008, charcoal)
    }
    for (const x of [0.07, 0.18]) b.cyl(k * x, -0.018, 0.023, 0.01, 0.009, alloy, 0.01, [PI / 2, 0, 0], 6)
  }
  // Twin summit badge, matching the rider's pack and the start screen.
  const badge = [
    [0, 23],
    [14, 2],
    [20, 11],
    [27, 0],
    [40, 23],
    [33, 23],
    [27, 11],
    [20, 23],
    [14, 13],
    [7, 23],
  ]
  panel(
    b,
    badge.map(([x, y]) => [(x - 20) * 0.004, -0.045 - y * 0.004]),
    0.021,
    0.003,
    0.001,
    ivory,
  )
}

function tail(b) {
  // Tapered alloy tunnel, heat exchanger rails and contrasting side plates.
  const edge = [
    [0.263, -0.25],
    [0.263, 0.6],
    [0.243, 1.16],
    [0.168, 1.285],
  ]
  b.prism([...edge, ...edge.map(([x, z]) => [-x, z]).reverse()], 0.428, 0.06, gunmetal)
  b.round(0, 0.493, 0.596, 0.468, 0.066, 1.212, 0.028, charcoal)
  b.round(0, 0.634, 0.19, 0.326, 0.232, 0.81, 0.08, rubber, [-0.075, 0, 0])
  b.round(0, 0.704, 0.204, 0.328, 0.116, 0.702, 0.055, graphite)
  // Low nylon tunnel bag with a zip seam and two webbing tie-downs.
  b.round(0, 0.574, 0.836, 0.41, 0.162, 0.452, 0.053, [0.063, 0.088, 0.111, 26])
  b.round(0, 0.61, 0.836, 0.418, 0.017, 0.454, 0.008, rubber, null, 1)
  b.round(0, 0.645, 0.836, 0.399, 0.076, 0.435, 0.037, [0.124, 0.172, 0.191, 26])
  for (const k of [-1, 1]) {
    b.tube(
      [
        [k * 0.266, 0.437, 0.36],
        [k * 0.269, 0.438, 0.78],
        [k * 0.258, 0.433, 1.155],
        [k * 0.222, 0.441, 1.302],
        [k * 0.153, 0.446, 1.348],
        [0, 0.446, 1.348],
      ],
      0.02,
      alloy,
    )
    b.rod([k * 0.267, 0.48, 0.28], [k * 0.25, 0.48, 1.156], 0.023, enamel)
    b.rod([k * 0.226, 0.512, 0.602], [k * 0.226, 0.512, 1.097], 0.012, alloy)
    const x = k * 0.118
    b.tube(
      [
        [x, 0.51, 0.597],
        [x, 0.662, 0.631],
        [x, 0.68, 0.703],
        [x, 0.68, 0.975],
        [x, 0.647, 1.046],
        [x, 0.514, 1.089],
      ],
      0.019,
      rubber,
    )
    b.round(x, 0.687, 0.836, 0.041, 0.012, 0.313, 0.005, charcoal, null, 1)
    b.round(x, 0.692, 0.942, 0.06, 0.024, 0.081, 0.009, gunmetal, null, 1)
    b.box(x, 0.705, 0.94, 0.041, 0.007, 0.048, flame)
    // Swept housings and segmented LED running lights.
    const wing = (outline, z, d, r, m) =>
      panel(
        b,
        outline.map(([x, y]) => [k * x, y]),
        z,
        d,
        r,
        m,
      )
    wing(
      [
        [0, 0.455],
        [0.159, 0.455],
        [0.236, 0.507],
        [0.208, 0.564],
        [0, 0.534],
      ],
      1.165,
      0.119,
      0.009,
      charcoal,
    )
    wing(
      [
        [0.016, 0.461],
        [0.153, 0.48],
        [0.215, 0.522],
        [0.203, 0.548],
        [0.016, 0.513],
      ],
      1.29,
      0.01,
      0.004,
      lens,
    )
    for (let i = 0; i < 3; i++) {
      const x = 0.024 + 0.059 * i
      const y = 0.487 + i * 0.011
      wing(
        [
          [x, y],
          [x + 0.049, y + 0.009],
          [x + 0.061, y + 0.029],
          [x + 0.012, y + 0.021],
        ],
        1.305,
        0.004,
        0.002,
        reflector,
      )
    }
    for (let j = 0; j < 3; j++) {
      const z = 1.19 + 0.033 * j
      b.rod([k * 0.223, 0.492, z], [k * 0.235, 0.53, z + 0.018], 0.008, j === 2 ? flame : enamel, 0.008, 6)
    }
    b.rod([k * 0.09, 0.438, 1.347], [k * 0.18, 0.438, 1.347], 0.025, gunmetal)
  }
  b.rod([-0.093, 0.446, 1.348], [0.093, 0.446, 1.348], 0.024, rubber)
}

export function snowmobile(b) {
  undercarriage(b)
  tail(b)
  for (const k of [-1, 1]) {
    b.round(k * 0.3, 0.314, 0.087, 0.195, 0.054, 0.896, 0.022, charcoal)
    for (let i = 0; i < 9; i++) b.box(k * 0.3, 0.346, i * 0.081 - 0.28, 0.194, 0.014, 0.026, alloy)
    b.group(k * 0.284, 0.32, 0.035, 0, () => boot(b))
    // Wishbones and sprung damper on each steerable spindle.
    for (const z of [-0.41, -0.98]) b.rod([k * 0.218, 0.35, z], [k * 0.475, 0.15, -0.82], 0.022, alloy)
    b.rod([k * 0.24, 0.65, -0.79], [k * 0.475, 0.15, -0.82], 0.042, rubber)
    b.rod([k * 0.24, 0.65, -0.79], [k * 0.414, 0.28, -0.812], 0.058, flame)
  }
  // Layered fairing, windshield, running lights and hand guards.
  b.round(0, 0.384, -0.666, 0.74, 0.404, 1.18, 0.138, charcoal)
  b.round(0, 0.61, -0.645, 0.78, 0.374, 1.04, 0.138, enamel, [-0.22, 0, 0])
  b.round(0, 0.76, -0.631, 0.44, 0.302, 0.913, 0.117, charcoal, [-0.29, 0, 0])
  b.round(0, 0.991, -0.546, 0.52, 0.314, 0.071, 0.032, [0.067, 0.142, 0.222, 9], [0.51, 0, 0])
  // The nose faces the chase camera when coasting backwards. Keep the
  // headlights clear of the cowl, with the intake set behind the skid hoop.
  for (let j = 0; j < 5; j++) {
    const w = 0.13 + 0.022 * j
    b.rod([-w, 0.293 + j * 0.036, -1.262], [w, 0.293 + j * 0.036, -1.262], 0.009, gunmetal)
  }
  for (const k of [-1, 1]) {
    b.tube(
      [
        [k * 0.344, 0.394, -0.98],
        [k * 0.338, 0.406, -1.19],
        [k * 0.279, 0.365, -1.272],
        [k * 0.177, 0.262, -1.297],
        [0, 0.234, -1.32],
      ],
      0.021,
      alloy,
    )
    const lamp = (points, z, mat) =>
      panel(
        b,
        points.map(([x, y]) => [k * x, y]),
        z,
        0.029,
        0.008,
        mat,
      )
    lamp(
      [
        [0.016, 0.563],
        [0.214, 0.536],
        [0.337, 0.592],
        [0.284, 0.658],
        [0.093, 0.637],
      ],
      -1.231,
      charcoal,
    )
    lamp(
      [
        [0.062, 0.588],
        [0.202, 0.563],
        [0.302, 0.602],
        [0.274, 0.622],
        [0.103, 0.604],
      ],
      -1.245,
      [1.55, 2.1, 2.6, 29],
    )
    b.rod([k * 0.116, 0.666, -1.067], [k * 0.157, 0.805, -0.77], 0.018, enamel)
    b.rod([k * 0.212, 0.897, -0.65], [k * 0.174, 1.123, -0.518], 0.014, gunmetal)
    b.rod([k * 0.383, 0.224, -0.86], [k * 0.291, 0.469, -0.832], 0.029, flame)
    for (let i = 0; i < 5; i++)
      b.box(k * 0.391, 0.605 + i * 0.013, -0.67 + i * 0.066, 0.017, 0.155, 0.03, charcoal, 0, [0.49, 0, 0])
    b.rod([0, 0.828, -0.37], [k * 0.272, 1.032, -0.31], 0.021, alloy)
    b.rod([k * 0.24, 1.032, -0.31], [k * 0.421, 1.032, -0.31], 0.021, rubber)
    b.round(k * 0.347, 1.032, -0.405, 0.235, 0.106, 0.056, 0.025, enamel)
  }
}

// Mount each piece in chassis space so spins and flips carry the entire drive.
export function sledDrive(part) {
  const wheels = [part(spokes), part(spokes)]
  const track = Array.from({ length: 42 }, (_, i) => part((b) => paddle(b, i % 2)))
  const stop = part(brakeLight)
  const flap = part(snowFlap, [[62, 0.01, (rand) => [(rand() - 0.5) * 0.332, -0.164 + rand() * 0.017, 0.02]]])
  const hidden = new Matrix4().makeTranslation(0, -400, 0)
  const local = new Matrix4()
  return (put, base, r, t) => {
    const mount = (piece, y, z, pitch) =>
      put(piece, local.makeRotationX(pitch).setPosition(0, y, z).premultiply(base))
    for (let i = 0; i < wheels.length; i++) {
      mount(wheels[i], axleY, axleZ - i * span, -r.trackTravel / radius)
    }
    for (let i = 0; i < track.length; i++) {
      const { y, z, pitch } = beltPose(r.trackTravel + (i * beltLength) / track.length)
      mount(track[i], y, z, pitch)
    }
    const flex = 0.12 + 0.008 * r.speed + 0.28 * r.impact + 0.031 * sin(t * 37)
    mount(flap, 0.425, 1.32, -flex)
    put(stop, r.braking > 0.12 ? base : hidden)
  }
}
