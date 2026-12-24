import test from 'node:test'
import assert from 'node:assert/strict'
import { course, start, advance } from './fixtures.js'
import { createRun, dt, canPop } from '@nbonamy/3d-engine-snow/run.js'

// A broad, constant-radius turn with a crossfall. Travel can be observed
// both relative to the piste and in fixed compass bearings.
function bend(ride, sign = 1, speed = 16) {
  const radius = 70 * sign
  const yaw = (s) => s / radius
  const world = (x, s) => ({
    bearing: yaw(s),
    scale: 1 - x / radius,
    e: radius + (x - radius) * Math.cos(yaw(s)),
    n: (radius - x) * Math.sin(yaw(s)),
  })
  const ground = (e, n) => 0.19 * e - 0.23 * n
  const height = (x, s) => {
    const { e, n } = world(x, s)
    return ground(e, n)
  }
  return createRun(
    'freeride',
    {
      ...course(),
      world,
      yaw,
      ground,
      height,
      launch: speed,
      centre: () => 0,
      width: () => 20,
      jumps: [],
      hazards: [],
    },
    ride,
  )
}

const bearing = (r) => r.course.yaw(r.s) + r.heading
function run(r, seconds, input = {}) {
  for (let i = 0; i < seconds / dt; i++) advance(r, input)
}
for (const ride of ['board', 'skis', 'sled']) {
  test(ride + ' holds a compass line through a bend at every speed without input', () => {
    for (const sign of [-1, 1])
      for (const speed of [8, 16, 29]) {
        const r = bend(ride, sign, speed)
        run(r, 1.4)
        assert.ok(Math.abs(bearing(r)) < 1e-8, 'velocity followed the piste')
        assert.ok(Math.abs(r.board + r.course.yaw(r.s)) < 1e-8, 'equipment followed the piste')
        assert.ok(Math.abs(r.course.world(r.x, r.s).e) < 0.1)
        assert.ok(-sign * r.x > 0.75)
      }
  })

  test(ride + ' releases the edge and keeps the chosen traverse until countersteered', () => {
    for (const sign of [-1, 1]) {
      const r = bend(ride, sign)
      run(r, 0.35, { turn: sign })
      const exiting = bearing(r)
      run(r, 0.7)
      const held = bearing(r)
      assert.ok(sign * held > 0.18 && sign * held < 0.62, held)
      assert.ok(sign * (held - exiting) > 0 && Math.abs(held - exiting) < 0.24)
      run(r, 1)
      assert.ok(Math.abs(bearing(r) - held) < 0.002)
      assert.ok(r.pressure < 0.05)
      run(r, 0.35, { turn: -sign })
      assert.ok(sign * (bearing(r) - held) < -0.12)
    }
  })

  test(ride + ' cannot ride the boundary around a turn and can steer back on', () => {
    for (const sign of [-1, 1]) {
      const r = bend(ride, sign)
      run(r, 6, { tuck: true })
      const stopped = r.s
      assert.ok(stopped > 30 && stopped < 70, stopped)
      assert.ok(Math.abs(bearing(r)) < 1e-8)
      run(r, 2, { tuck: true })
      assert.equal(r.s, stopped)
      assert.equal(r.speed, 0)
      run(r, 0.9, { turn: sign })
      run(r, 0.4)
      assert.ok(r.s > stopped && r.speed > 0)
      assert.ok(Math.abs(r.x) < 19.9)
    }
  })
}

test('clipping a hazard costs speed without picking a direction', () => {
  const r = bend('board')
  r.course.hazards = [{ x: 0.2, s: 2, radius: 1, type: 'rock', top: 2 }]
  run(r, 0.2)
  assert.equal(r.collisions, 1)
  assert.ok(r.speed < 14)
  assert.ok(Math.abs(bearing(r)) < 1e-8)
})

test('a roller just ahead of a kicker cannot hide a valid pop window', () => {
  const r = start('freestyle')
  r.course = {
    ...r.course,
    jumps: [
      { s: 3, x: -9, radius: 3, roller: true },
      { s: 6, x: 0, radius: 6 },
    ],
  }
  assert.ok(canPop(r))
})
