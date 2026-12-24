import test from 'node:test'
import assert from 'node:assert/strict'
import { railAt, railContact, railTop, railX } from '@nbonamy/3d-engine-snow/rails.js'
import { canPop, canTrick, createRun, dt, move, ridingYaw } from '@nbonamy/3d-engine-snow/run.js'
import { course } from './fixtures.js'

function box(grade = 0.18) {
  const rail = { s: 10, x: 0, end: 30, length: 20, width: 3, kind: 'box', slope: 0, grade }
  return course({ rails: [rail], height: (x, s) => -grade * s + (s <= rail.s ? 0.61 : 0) })
}

test('rail shapes follow the feature grade and transverse slope supplied by the course', () => {
  const track = box(0.37)
  const [rail] = track.rails
  rail.slope = 0.25
  const s = rail.s + 10
  assert.equal(railX(rail, s), 2.5)
  assert.equal(railAt(track, 2.5, s), 1)
  assert.equal(railAt(track, 0, s), 0)
  assert.equal(railAt(track, 5, rail.end), 0)
  for (const [kind, rise] of [['box', 0.225], ['rail', 0.39], ['rainbow', 2], ['kink', 1.54]]) {
    assert.equal(railTop({ ...rail, kind }, s), -0.37 * s + 0.64 + rise)
  }
})

test('crossing the deck from above lands on it, clipping the side deflects instead', () => {
  const track = box()
  const [rail] = track.rails
  const r = createRun('freestyle', track)
  const top = railTop(rail, 12)
  Object.assign(r, { s: 12, air: 0.55, y: top + 0.1 })
  assert.deepEqual(railContact(r, 11.9, top - 0.1), { index: 1, top })
  r.y = top - 0.3
  assert.deepEqual(railContact(r, 11.9, top - 0.4), { edge: rail.width / 2 + 0.14, yaw: 0 })
  r.x = 2
  assert.equal(railContact(r, 11.9, top - 0.4), undefined)
})

for (const ride of ['board', 'skis']) {
  test(ride + ' slides from a run-on, pops off and banks the rail score once on snow', () => {
    const track = box()
    const [rail] = track.rails
    const r = createRun('freestyle', track, ride)
    r.s = 9.95
    r.y = track.height(r.x, r.s)
    move(r, {})
    assert.equal(r.rail, 1)
    assert.equal(canPop(r), true)
    for (let i = 0; i < 80; i++) {
      move(r, { grab: true })
      assert.equal(r.y, railTop(rail, r.s))
      assert.equal(r.points, 0)
    }
    assert.ok(ridingYaw(r) > 1)
    assert.ok(r.slideMeters > 2)
    move(r, { jump: true, turn: -1 })
    assert.equal(r.rail, 0)
    assert.equal(r.air, dt)
    assert.ok(r.heading < 0)
    assert.equal(canTrick(r), false)
    for (let i = 0; i < 300 && r.air; i++) move(r, {})
    assert.equal(r.air, 0)
    assert.equal(r.landings, 1)
    assert.equal(r.award.name, ride === 'skis' ? 'Ski slide' : 'Boardslide')
    assert.ok(r.points > 0)
    const points = r.points
    move(r, {})
    assert.equal(r.points, points)
  })
}
