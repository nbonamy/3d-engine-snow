import test from 'node:test'
import assert from 'node:assert/strict'
import { createRun, move, coast, canPop, reward, dodge, dt } from '@nbonamy/3d-engine-snow/run.js'
import { course, mountain } from './fixtures.js'

test('one tick clips to the course finish and leaves time, gates and race state to the game', () => {
  const r = createRun('race', course({ finish: 0.075 }))
  move(r, {})
  assert.equal(dt, 1 / 120)
  assert.equal(r.s, r.course.finish)
  assert.equal(r.time, 0)
  assert.equal(r.finished, false)
  assert.equal(r.next, 0)
  assert.equal(r.air, 0)
  assert.ok(Math.abs(r.vy + 0.25 * r.speed) < 1e-8)
  r.finished = true
  for (let i = 0; i < 300; i++) coast(r)
  assert.equal(r.speed, 0)
  assert.ok(r.s > r.course.finish)
  assert.equal(r.time, 0)
})

test('the game can apply a gate boost then resolve a hazard after motion', () => {
  const r = createRun('race', course({ hazards: [{ x: 0, s: 0.3, type: 'tree', radius: 2, top: 5 }] }))
  reward(r, 'Gate', 2)
  assert.equal(r.chain, 1)
  assert.equal(r.pendingBoost, 2)
  move(r, {})
  assert.equal(r.collisions, 0)
  assert.ok(r.boost > 0)
  dodge(r)
  assert.equal(r.collisions, 1)
  assert.equal(r.stumble, 1)
  assert.equal(r.chain, 0)
  assert.equal(r.pendingBoost, 0)
})

test('full-circle steering, southbound movement and stopping are specific to open terrain', () => {
  for (const ride of ['skis', 'board', 'sled']) {
    const open = createRun('explore', mountain(), ride)
    const race = createRun('race', course(), ride)
    assert.deepEqual([open.leg, open.travelled], [0, 0])
    assert.equal('dining' in open, false)
    assert.equal(open.s, 100)
    move(open, {})
    assert.ok(open.s < 100)
    assert.equal(open.travelled, 0)
    for (let i = 0; i < 4 / dt; i++) {
      move(open, { brake: true, turn: 1 })
      move(race, { brake: true, turn: 1 })
    }
    assert.ok(open.heading > 2 * Math.PI)
    assert.equal(open.speed, 0)
    assert.ok(race.heading <= 1.38)
    assert.ok(race.speed >= 4)
    assert.equal(open.blocked, 0)
  }
})

test('a station can ease the speed before displacement and a marked crest carries a tucked rider', () => {
  const r = createRun('explore', mountain({
    canPop: () => true,
    approachStation(r, input) {
      assert.equal(input.tuck, true)
      r.speed = 6
    },
    crossesLip(r, x, s) {
      return x === 2 && s === 100 && r.s < s
    },
  }), 'skis')
  assert.equal(canPop(r), true)
  // The rider reaches the marked crest with level skis before the drop.
  r.vy = 0
  r.tuck = 1
  move(r, { tuck: true })
  assert.equal(r.s, 100 - 6 * dt)
  assert.equal(r.air, dt)
})

// Input recorded in ticks, independent of render rate.
function controls(i) {
  return {
    turn: i < 96 ? 0.9 : i < 223 ? -0.84 : 0.38,
    drift: i >= 150 && i < 195,
    tuck: i < 125 || i >= 385,
    jump: i === 224,
    brake: i >= 401 && i < 460,
  }
}

// Four seconds on the same fixtures in Alpenglow 11dfa79 and Serre Che e55e729.
// Pin airborne ticks, landing runout, speed and heading through both edge changes.
for (const [mode, ride, airborne, expected] of [
  ['race', 'board', 73, [-7.5001514, 56.8020814, 11.5237047, 0.1846332]],
  ['explore', 'board', 73, [10.1736937, 43.7075885, 10.9673623, 3.2320742]],
  ['race', 'skis', 73, [-11.9333783, 54.0768639, 11.2171715, 0.0125043]],
  ['explore', 'skis', 73, [14.6437939, 46.7337036, 10.5766378, 3.0501339]],
  ['race', 'sled', 49, [-0.6421705, 79.2135789, 17.4406716, 0.271857]],
  ['explore', 'sled', 49, [2.6421705, 20.7864211, 17.4406716, 3.4134496]],
]) {
  test(mode + ' on ' + ride + ' preserves the original carve, ice, drift, jump and braking response', () => {
    const slope = mode === 'race' ? course : mountain
    const r = createRun(mode, slope({ icy: (x, s) => (s > 9 && s < 17) || (s > 83 && s < 91) }), ride)
    let air = 0
    for (let i = 0; i < 480; i++) {
      move(r, controls(i))
      r.time += dt
      if (r.air) air++
    }
    assert.equal(air, airborne)
    for (const [i, field] of ['x', 's', 'speed', 'heading'].entries()) {
      assert.ok(Math.abs(r[field] - expected[i]) < 1e-6, field + ' was ' + r[field] + ', expected ' + expected[i])
    }
  })
}
