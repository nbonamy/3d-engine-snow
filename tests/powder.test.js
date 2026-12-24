import assert from 'node:assert/strict'
import test from 'node:test'
import { move, dt, createRun as start } from '@nbonamy/3d-engine-snow/run.js'

// Hold the grade and heading constant for three seconds. Open courses
// have no centreline, so only the snow sample describes the surface.
function glide(depth, { ride = 'skis', entry = 70, grade = 0.25, side = 1, room = Infinity, beyond = 0 } = {}) {
  const course = {
    launch: entry / 3.6,
    drag: 0.00335,
    limit: 36,
    finish: Infinity,
    height: (x, s) => -grade * s,
    centre: () => 5,
    width: (s, sign) => (room === Infinity || sign === side ? 20 + room : 20),
    depth: () => depth,
    icy: () => false,
    hazards: [],
    jumps: [],
    gates: [],
  }
  const r = start('freeride', course, ride)
  r.x = room === Infinity ? 2300 * side : course.centre(0) + side * (20 * depth + beyond)
  for (let i = 0; i < 3 / dt; i++) move(r, {})
  assert.equal(r.heading, 0)
  assert.equal(r.blocked, 0)
  return r.speed * 3.6
}

test('open powder keeps momentum without outrunning the piste', () => {
  for (const ride of ['skis', 'board', 'sled']) {
    const piste = glide(0.08, { ride })
    const shoulder = glide(0.91, { ride })
    const deep = glide(1, { ride })
    assert.ok(Math.abs(piste - 78.75) < 0.05, String(piste))
    assert.ok(shoulder > deep && shoulder < piste, String(shoulder))
    assert.ok(deep > 65 && deep < 70, String(deep))
    assert.ok(glide(1, { ride, grade: 0.08, entry: 30 }) > 30)
  }
})

test('opening up a shortcut leaves the approach on the marked piste unchanged', () => {
  for (const depth of [0.08, 0.7, 0.91, 1]) {
    assert.equal(glide(depth, { room: 20 }), glide(depth, { room: 0 }))
  }
})

test('a tight shoulder progressively slows the rider on the correct side', () => {
  for (const side of [-1, 1]) {
    const speeds = [10, 11, 12, 13, 14].map((room) => glide(1, { side, room, beyond: 7 }))
    assert.ok(Math.abs(speeds[0] - 44.49) < 0.05, String(speeds))
    assert.equal(speeds[0], glide(1, { side, room: 7, beyond: 7 }))
    assert.equal(speeds[0], glide(1, { side, room: 14, beyond: 3 }))
    assert.ok(speeds.slice(1).every((speed, i) => speed > speeds[i]), String(speeds))
    assert.equal(speeds.at(-1), glide(1, { side }))
  }
})
