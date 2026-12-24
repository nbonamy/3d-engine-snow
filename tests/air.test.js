import test from 'node:test'
import assert from 'node:assert/strict'
import { course, start, advance } from './fixtures.js'
import {
  createRun,
  dt,
  canTrick,
  airLabel,
  ridingYaw,
  trickScore,
  releasePose,
  landingPoints,
} from '@nbonamy/3d-engine-snow/run.js'

function takeoff(ride = 'board') {
  const r = start('freestyle', ride)
  while (r.s < 53) advance(r, { tuck: r.s > 38 })
  advance(r, { jump: true })
  while (r.air && !canTrick(r)) advance(r, {})
  assert.ok(canTrick(r))
  return r
}

function run(r, seconds, input) {
  for (let i = 0; i < Math.round(seconds / dt); i++) advance(r, input)
}
function land(r, input = {}) {
  while (r.air) advance(r, input)
}

function bigAir(moves, ride = 'board') {
  // Begin at the lip with enough vertical speed for a 3.1 s flight.
  const r = createRun('freestyle', course({ launch: 31, height: (x, s) => -0.35 * s }), ride)
  r.air = dt
  r.vy = 13.5
  while (r.air && !canTrick(r)) advance(r, {})
  for (const [seconds, input] of moves) run(r, seconds, input)
  assert.ok(r.air)
  return r
}

test('opposite flips earn both moves, one airtime award and one landing', () => {
  for (const ride of ['board', 'skis']) {
    const r = bigAir(
      [
        [1.04, { flip: -1 }],
        [0.1, {}],
        [1.04, { flip: 1 }],
      ],
      ride,
    )
    assert.match(airLabel(r), /^Backflip \+ Frontflip 35\d°$/)
    const preview = trickScore(r, releasePose(r))
    assert.equal(preview.name, 'Backflip + Frontflip')
    assert.equal(preview.base, 1200 + 10 * Math.round(r.air * 10))
    land(r)
    assert.equal(r.move, preview.name)
    assert.equal(r.award.base, 1510)
    assert.equal(r.points, 2265)
    assert.equal(r.chain, 1)
    assert.equal(r.landings, 1)
    assert.equal(r.backwards, false)
    assert.equal(trickScore(r), null)
  }
})

test('a change of spin direction preserves the first rotation alongside a grab or flip', () => {
  const outbound = [
    [0.9, { spin: 1 }],
    [0.1, {}],
  ]
  const grab = bigAir([...outbound, [0.9, { spin: -1 }], [0.33, { grab: true }]])
  assert.match(airLabel(grab), /^360 \+ 360° \+ Grab$/)
  land(grab)
  assert.equal(grab.move, '360 + 360 + Grab')
  assert.equal(grab.award.base, 450 + 450 + 320 + 310)
  assert.equal(grab.points, 2295)
  assert.equal(grab.backwards, false)
  const mixed = bigAir([...outbound, [0.46, { spin: -1 }], [1.04, { flip: 1 }]])
  land(mixed)
  assert.equal(mixed.move, '360 + 180 + Frontflip')
  assert.equal(mixed.award.base, 450 + 113 + 600 + 300 + 310)
  assert.equal(mixed.backwards, true)
})

test('a correction adds no trick and continuing a spin still makes a 720', () => {
  for (const [out, pause, back, expected] of [
    [[0.46, { flip: -1 }], 0.12, [0.46, { flip: 1 }], undefined],
    [[1.01, { spin: 1 }], 0.08, [0.13, { spin: -1 }], '360'],
    [[0.9, { spin: 1 }], 0.1, [0.9, { spin: 1 }], '720'],
  ]) {
    const r = bigAir([out, [pause, {}], back])
    land(r)
    assert.equal(r.award?.name, expected)
    assert.equal(r.stumble, 0)
  }
})

test('three direction changes keep each half-turn, including when returning to zero', () => {
  const moves = [1, -1, 1, -1].flatMap((spin) => [
    [0.46, { spin }],
    [0.09, {}],
  ])
  const r = bigAir(moves)
  assert.equal(trickScore(r).name, '180 + 180 + 180 + 180')
  assert.ok(Math.abs(r.spin) < 0.01)
  const missed = { ...r }
  land(missed, { grab: true })
  assert.equal(missed.points, 0)
  assert.ok(missed.loss.points > 4 * 113)
  land(r)
  assert.equal(r.award.base, 4 * 113 + 310)
  assert.equal(r.backwards, false)
  assert.equal(r.landings, 1)
})

test('separate grabs show their count and add hold time without farming the entry bonus', () => {
  const r = bigAir([
    [0.3, { grab: true }],
    [1.04, { flip: 1 }],
    [0.3, { grab: true }],
  ])
  assert.match(airLabel(r), /2× Grab$/)
  land(r)
  assert.equal(r.move, 'Frontflip + 2× Grab')
  assert.equal(r.award.base, 600 + 250 + 120 + 310)
  const taps = bigAir([
    [0.1, { grab: true }],
    [0.2, {}],
    [0.1, { grab: true }],
  ])
  land(taps)
  assert.equal(taps.points, 0)
})

function beforeContact(r, input = {}) {
  let last
  while (r.air) {
    last = { ...r }
    advance(r, input)
  }
  return last
}

for (const ride of ['board', 'skis', 'sled']) {
  test(ride + ' a tap only nudges the pose, with no free spin, flip or credit', () => {
    for (const input of [{ spin: 1 }, { flip: -1 }, { jump: true }]) {
      const r = takeoff(ride)
      run(r, 0.05, input)
      run(r, 0.26, {})
      assert.ok(Math.abs(r.spin) < 0.07 && Math.abs(r.flip) < 0.07)
      assert.equal(trickScore(r), null)
      land(r)
      assert.equal(r.stumble, 0)
      assert.equal(r.backwards, false)
      assert.equal(r.points, 0)
    }
  })

  test(ride + ' holds turn continuously, release brakes it and opposite input unwinds it', () => {
    const r = takeoff(ride)
    run(r, 0.28, { spin: 1 })
    const part = r.spin
    assert.ok(part > 0.13 && part < 0.35)
    run(r, 0.24, {})
    assert.ok(Math.abs(part - r.spin) < 0.045)
    const released = ridingYaw(r)
    run(r, 0.2, {})
    assert.ok(Math.abs(released - ridingYaw(r)) < 0.002)
    assert.equal(trickScore(r), null)
    run(r, 0.28, { spin: -1 })
    land(r)
    assert.equal(r.stumble, 0)
    assert.equal(r.points, 0)
    assert.equal(r.backwards, false)
  })

  test(ride + ' can trim a flip independently of a spin', () => {
    const r = takeoff(ride)
    while (r.air && r.spin < 0.42) advance(r, { spin: 1, flip: -1 })
    const half = r.spin
    while (r.air && r.flip > -0.94) advance(r, { flip: -1 })
    assert.ok(Math.abs(r.spin - half) < 0.045 && r.flip < -0.9)
    land(r)
    assert.equal(r.move, '180 + Backflip')
    assert.ok(r.points > 750)
    assert.equal(r.backwards, true)
  })
}

test('holding through touchdown still rotates past a full turn and loses the trick', () => {
  const r = takeoff()
  run(r, 1.3, { spin: 1 })
  assert.ok(r.spin > 1.18)
  const angle = r.spin
  land(r, { spin: 1 })
  assert.ok(angle > 1 && r.stumble > 0)
  assert.equal(r.move, 'Rough landing')
  assert.equal(r.points, 0)
})

test('a missed grab shows the multiplied trick value without taking back banked points', () => {
  const r = takeoff()
  Object.assign(r, { chain: 2, points: 1350, lastTrick: '360' })
  const last = beforeContact(r, { grab: true })
  assert.equal(last.loss, null)
  advance(last, {})
  assert.equal(last.award.multiplier, 1.5)
  assert.ok(!last.award.perfect)
  assert.equal(last.loss, null)
  assert.equal(r.loss.multiplier, 1.5)
  assert.equal(r.loss.points, last.award.points)
  assert.equal(r.chain, 0)
  assert.equal(r.points, 1350)
  assert.equal(r.award, null)
  advance(r, { jump: true })
  assert.equal(r.loss, null)
  land(r)
  assert.equal(r.move, '')
  assert.equal(r.points, 1350)
})

test('perfect landings need a spin or flip within ten degrees on both axes', () => {
  for (const ride of ['board', 'skis', 'sled']) {
    const approach = beforeContact(takeoff(ride))
    for (const [spin, flip, perfect] of [
      [170, 0, true],
      [-190, 0, true],
      [169, 0, false],
      [360, -11, false],
      [0, -350, true],
      [10, 370, true],
      [11, 360, false],
      [-540, -349, false],
      [360, 405, false],
    ]) {
      const r = { ...approach, spin: spin / 360, flip: flip / 360 }
      const pending = trickScore(r)
      assert.equal(pending.points, pending.base)
      assert.equal(r.points, 0)
      advance(r, {})
      assert.equal(!!r.award.perfect, perfect, [ride, spin, flip].join(' '))
      assert.equal(r.points, Math.round(r.award.base * (perfect ? 1.5 : 1)))
      assert.equal(r.bestTrick.points, r.points)
      assert.equal(r.chain, 1)
      assert.equal(r.landings, 1)
      const banked = r.points
      advance(r, {})
      assert.equal(r.points, banked)
    }
  }
})

test('the first score includes Perfect and the final one applies the combo before rounding', () => {
  const example = { base: 640, perfect: true, multiplier: 1.25 }
  assert.equal(landingPoints(example, 1), 960)
  assert.equal(landingPoints(example), 1200)
  const approach = beforeContact(takeoff())
  for (const spin of [0.5, 0.56]) {
    const solo = { ...approach, spin }
    advance(solo, {})
    for (const chain of [1, 2, 3, 4, 8]) {
      const combo = { ...approach, spin, chain }
      advance(combo, {})
      assert.equal(landingPoints(combo.award, 1), solo.points)
      assert.equal(landingPoints(combo.award), combo.points)
      assert.ok(combo.points > solo.points)
    }
  }
})

test('a perfect switch landing stacks with the combo or repeat factor and rounds once', () => {
  const approach = beforeContact(takeoff())
  for (const repeat of [false, true]) {
    const r = { ...approach, spin: 0.5, flip: 1, grabTime: 0.4, backwards: true, chain: 3, points: 400 }
    if (repeat) r.lastTrick = 'Switch 180 + Frontflip + Grab'
    advance(r, {})
    assert.equal(r.award.name, 'Switch 180 + Frontflip + Grab')
    assert.equal(r.award.perfect, true)
    const factor = repeat ? 0.5 : 1.75
    assert.equal(r.award.multiplier, factor)
    assert.equal(r.points, 400 + Math.round(r.award.base * factor * 1.5))
    assert.equal(r.chain, repeat ? 1 : 4)
  }
})

test('a lined-up spin with the grab still held loses only the normal pending points', () => {
  const r = beforeContact(takeoff(), { grab: true })
  r.spin = 1
  const clean = { ...r }
  advance(clean, {})
  advance(r, { grab: true })
  assert.equal(clean.award.perfect, true)
  assert.equal(r.award, null)
  assert.equal(r.points, 0)
  assert.equal(r.loss.points, clean.award.base)
})

test('over-rotating loses only the last scorable trick, even when landing sideways', () => {
  const r = takeoff()
  let possible
  while (r.air && r.spin < 0.72) {
    advance(r, { spin: 1 })
    possible = trickScore(r) || possible
  }
  assert.equal(possible.name, '180')
  assert.equal(trickScore(r), null)
  land(r)
  assert.equal(r.move, 'Awful landing')
  assert.equal(r.loss.points, possible.points)
  assert.equal(r.points, 0)
})

test('the worse axis grades a miss relative to forward or switch without changing the penalty', () => {
  const approach = beforeContact(takeoff())
  for (const sign of [-1, 1]) {
    for (const [spin, flip, label] of [
      [46, 0, 'Rough landing'],
      [180 + 74, 360, 'Rough landing'],
      [360 - 75, 0, 'Awful landing'],
      [180, 360 - 74, 'Rough landing'],
      [180, 360 + 75, 'Awful landing'],
      [360 + 46, 180, 'Awful landing'],
    ]) {
      const r = { ...approach, spin: (sign * spin) / 360, flip: (sign * flip) / 360, atRisk: 750 }
      advance(r, {})
      assert.equal(r.move, label)
      assert.equal(r.loss.name, label)
      assert.equal(r.loss.points, 750)
      assert.equal(r.points, 0)
      assert.equal(r.speed, approach.speed * 0.86)
    }
  }
})

test('only clean empty landings get a one-second combo grace period', () => {
  const approach = beforeContact(takeoff())
  for (const airtime of [0.25, 1, 1 + dt]) {
    const r = { ...approach, air: airtime - dt, chain: 2, lastTrick: 'Grab', points: 1350 }
    const missed = { ...r, spin: 0.25 }
    advance(r, {})
    assert.equal(r.air, 0)
    assert.equal(r.chain, airtime > 1 ? 0 : 2)
    assert.equal(r.loss?.name, airtime > 1 ? 'No trick' : undefined)
    assert.equal(r.points, 1350)

    advance(missed, {})
    assert.equal(missed.chain, 0)
    assert.equal(missed.loss.name, 'Awful landing')
    assert.equal(missed.loss.multiplier, 1.5)
    assert.equal(missed.points, 1350)
  }
})

test('an empty jump calls out a broken multiplier only when there was a chain', () => {
  const r = takeoff()
  const fresh = { ...r }
  Object.assign(r, { chain: 3, points: 2100, lastTrick: 'Grab' })
  land(r)
  land(fresh)
  assert.equal(fresh.loss, null)
  assert.equal(r.move, 'No trick')
  assert.equal(r.loss.multiplier, 1.75)
  assert.equal(r.loss.points, 0)
  assert.equal(r.chain, 0)
  assert.equal(r.points, 2100)
  assert.equal(r.speed, fresh.speed)
  assert.equal(r.stumble, 0)
})

test('a midair collision carries the lost multiplier through to touchdown', () => {
  const r = takeoff()
  r.chain = 2
  r.course = { ...r.course, hazards: [{ s: r.s + 0.5, x: r.x, type: 'tower', radius: 2, top: 15 }] }
  land(r)
  assert.equal(r.collisions, 1)
  assert.equal(r.move, 'Clipped')
  assert.equal(r.chain, 0)
  assert.equal(r.loss.multiplier, 1.5)
  assert.equal(r.loss.points, 0)
  assert.ok(r.time - r.eventTime < 2 * dt)
})

test('a released spin can land up to 45 degrees off in either direction without awarding an extra half turn', () => {
  for (const spin of [-1, 0, 0.5, 1.5]) {
    for (const [error, ok] of [
      [-45, true],
      [45, true],
      [-46, false],
      [46, false],
      [-90, false],
    ]) {
      const r = takeoff()
      r.spin = spin + error / 360
      assert.equal(!!trickScore(r), ok && spin !== 0)
      land(r)
      assert.equal(!r.stumble, ok)
      assert.equal(r.points > 0, ok && spin !== 0)
      if (ok && spin) {
        assert.equal(r.move, String(360 * Math.abs(spin)))
        assert.equal(r.backwards, !Number.isInteger(spin))
      }
    }
  }
})

test('frontflips and backflips share the 45 degree margin, including in combination with a spin', () => {
  for (const sign of [-1, 1]) {
    for (const error of [-180, -46, -45, 45, 46]) {
      const r = takeoff()
      r.spin = (sign * (180 - 42)) / 360
      r.flip = (sign * (360 + error)) / 360
      const ok = Math.abs(error) <= 45
      const pending = trickScore(r)
      assert.equal(!!pending, ok)
      land(r)
      assert.equal(!r.stumble, ok)
      assert.equal(r.points > 0, ok)
      if (ok) assert.equal(r.move, sign > 0 ? '180 + Frontflip' : '180 + Backflip')
      else assert.equal(r.move, error === -180 ? 'Awful landing' : 'Rough landing')
    }
  }
})

test('letting go of a grab on the last tick counts even as the arm swings back', () => {
  for (const ride of ['board', 'skis', 'sled']) {
    const r = takeoff(ride)
    const last = beforeContact(r, { grab: true })
    assert.equal(r.move, 'Rough landing')
    assert.equal(r.points, 0)
    advance(last, { grab: false })
    assert.equal(last.air, 0)
    assert.ok(last.grab > 0.8)
    assert.ok(last.points > 0)
    assert.equal(last.stumble, 0)
  }
})

test('releasing on cue lands spins and flips throughout a window of at least 200 ms', () => {
  for (const ride of ['board', 'skis', 'sled']) {
    for (const input of [{ spin: 1 }, { flip: -1 }]) {
      const r = takeoff(ride)
      let ticks = 0
      while (r.air) {
        advance(r, input)
        if (!r.air) break
        const preview = releasePose(r)
        if (!preview.aligned || !(input.spin ? preview.spins === 0.5 : preview.flips === 1)) continue
        ticks++
        const released = { ...r }
        land(released)
        assert.equal(released.move, input.spin ? '180' : 'Backflip', ride + ' at ' + (r.spin || r.flip) * 360)
      }
      assert.ok(ticks * dt >= 0.2, ride + ' release window ' + ticks * dt)
    }
  }
})

test('the release cue cannot rely on coasting through the snow', () => {
  const r = takeoff()
  const last = beforeContact({ ...r })
  const rotation = { spin: 130 / 360, spinRate: 1 / 0.87 }
  assert.ok(releasePose({ ...r, ...rotation }).aligned)
  Object.assign(last, rotation)
  assert.equal(releasePose(last).aligned, false)
  advance(last, {})
  assert.equal(last.air, 0)
  assert.equal(last.move, 'Rough landing')
})
