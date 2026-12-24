import { createRun, move, dodge, dt } from '@nbonamy/3d-engine-snow/run.js'

// Small analytic slopes in metres. Only the open one has negative forward travel.
export function course(options = {}) {
  return {
    height: (x, s) => -0.25 * s,
    centre: () => 0,
    width: () => 30,
    depth: () => 0.08,
    icy: () => false,
    launch: 16,
    limit: 36,
    drag: 0.00335,
    finish: 600,
    hazards: [],
    jumps: [],
    ...options,
  }
}

export function mountain(options = {}) {
  const ground = (e, n) => 1600 + 0.25 * n
  return course({
    network: {
      locate: (e, n) => Math.abs(e) < 20 && { edge: { width: 12 }, distance: Math.abs(e), offset: e },
    },
    place(r) {
      Object.assign(r, { x: 2, s: 100, y: ground(2, 100), vy: -0.25 * r.speed, heading: Math.PI, board: Math.PI })
    },
    world: (e, n) => ({ e, n, bearing: 0, axis: 0 }),
    yaw: () => 0,
    ground,
    height: ground,
    depth: (e, n) => Math.abs(e) < 6 ? 0.08 : 1,
    width: () => Infinity,
    finish: Infinity,
    terrain: { sample: (e, n, mask) => mask ? 0 : ground(e, n), treeline: 1800, map: [0, 0, 48000] },
    ...options,
  })
}

// One marked lip on a uniform grade is enough for the animation and flight tests.
export function start(mode, ride) {
  return createRun(mode, course({ jumps: [{ s: 55, x: 0, radius: 5 }] }), ride)
}

// Short, straight test slopes. A pair of rounded ramps lets the same rider
// land a trick, carry a combo or switch stance and approach another lip.
export function practiceSlope(launch, lips, rise, length) {
  return course({
    launch,
    finish: 800,
    width: () => 16,
    depth: () => 0,
    icy: (x, s) => s >= 590 && s < 620,
    jumps: lips.map(s => ({ s, x: 0, radius: 8 })),
    height(x, s) {
      let y = -0.3 * s
      for (const lip of lips) {
        const t = s - lip
        y += rise * Math.max(0, 1 - Math.abs(t) / (t < 0 ? length : 5)) ** 2
      }
      return y
    },
  })
}

const practiceSlopes = {
  freestyle: { ...practiceSlope(19, [55, 140], 3.2, 15), limit: 26 },
  freeride: practiceSlope(18, [108], 1.6, 11),
  race: practiceSlope(11, [108], 1.6, 11),
}
practiceSlopes.race.hazards = [{ x: 0, s: 33, type: 'rock', radius: 1.5, top: 1 }]

export function practice(mode = 'race', ride) {
  return createRun(mode, practiceSlopes[mode], ride)
}

export function advance(r, input) {
  move(r, input)
  r.time += dt
  dodge(r)
}

// A surveyed piste runs at a fixed compass bearing, away from the world origin.
export function survey() {
  const bearing = 0.6
  const dx = Math.sin(bearing)
  const dn = Math.cos(bearing)
  const ground = (e, n) => 1400 - 0.3 * (e * dx + n * dn)
  const world = (x, s) => ({
    e: 20 + x * dn + s * dx,
    n: -40 - x * dx + s * dn,
    bearing,
    axis: bearing,
  })
  return course({
    finish: 80,
    world,
    ground,
    yaw: () => bearing,
    width: () => 10,
    height(x, s) {
      const { e, n } = world(x, s)
      return ground(e, n)
    },
    settings: { unmarked: [31, 39] },
    terrain: {
      sample: (e, n, mask) => mask ? -0.5 : ground(e, n),
      treeline: 1800,
      map: [20, -40, 48000],
      stations: [0, 20, 40, 60, 80],
    },
  })
}
