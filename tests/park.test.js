import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, course } from './fixtures.js'
import { createRun, ridingYaw, canPop, canTrick, dt } from '@nbonamy/3d-engine-snow/run.js'
import { railX, railTop } from '@nbonamy/3d-engine-snow/rails.js'
import { skier } from '@nbonamy/3d-engine-snow/skier.js'
import { snowboarder } from '@nbonamy/3d-engine-snow/snowboard.js'
import { Vector3 } from 'three'

// One short run-on at a time. Vary shape, grade and transverse slope independently.
function feature(ride, kind = 'box', slope = 0) {
  const grade = 0.18
  const length = kind === 'box' ? 20 : 28
  const rail = { s: 14, end: 14 + length, x: 0, slope, width: kind === 'box' ? 3.2 : 0.32, length, kind, grade }
  return createRun('freestyle', course({
    launch: 18,
    rails: [rail],
    height: (x, s) => -grade * s + (s <= rail.s ? 0.61 : 0),
  }), ride)
}

function bigAir(ride) {
  const lip = { x: 0, s: 75, radius: 8, big: true }
  return createRun('freestyle', course({
    launch: 24,
    finish: 210,
    stadium: lip,
    jumps: [lip],
    height: (x, s) => -0.34 * s + 6 * Math.max(0, 1 - Math.abs(s - lip.s) / (s < lip.s ? 22 : 8)) ** 2,
  }), ride)
}

function until(r, done, input = {}) {
  for (let i = 0; i < 18000; i++) {
    if (done(r)) return
    if (r.finished) break
    advance(r, typeof input === 'function' ? input(r) : input)
  }
  assert.fail('Missed target at ' + r.s + ' m')
}

for (const ride of ['board', 'skis']) {
  test(ride + ' rides the opening box, banks only on snow and earns more for a slide', () => {
    function rideBox(grab) {
      const r = feature(ride)
      until(r, (r) => r.rail)
      const rail = r.course.rails[r.rail - 1]
      assert.equal(rail.kind, 'box')
      assert.equal(canPop(r), true)
      while (r.rail) {
        assert.equal(r.air, 0)
        assert.ok(Math.abs(r.y - railTop(rail, r.s)) < 0.001)
        assert.equal(r.points, 0)
        advance(r, { grab })
      }
      assert.ok(r.air > 0)
      assert.equal(r.points, 0)
      if (grab) assert.ok(Math.abs(ridingYaw(r)) > 1)
      until(r, (r) => !r.air)
      assert.equal(r.points, r.award.points)
      assert.equal(r.landings, 1)
      assert.equal(r.chain, 1)
      assert.ok(r.points >= 200)
      advance(r, {})
      assert.equal(r.points, r.award.points)
      return r.points
    }
    assert.ok(rideBox(true) > rideBox(false))
  })
  test(ride + ' can bypass, pop early and choose an exit direction without snapping back', () => {
    const miss = feature(ride)
    miss.x = 4
    until(miss, (r) => r.s >= r.course.rails[0].end + 8)
    assert.equal(miss.points, 0)
    assert.equal(miss.rail, 0)
    assert.equal(miss.x, 4)
    const r = feature(ride)
    until(r, (r) => r.rail && r.railMeters > 7)
    advance(r, { jump: true, turn: -1 })
    assert.equal(r.rail, 0)
    assert.ok(r.air > 0 && r.heading < 0)
    until(r, (r) => !r.air)
    assert.ok(r.x < -1)
    assert.ok(r.points > 0)
  })
  test(ride + ' can hop back onto the box without counting the gap or cashing in twice', () => {
    const r = feature(ride)
    until(r, (r) => r.railMeters > 2, { grab: true })
    const box = r.course.rails[0]
    advance(r, { jump: true })
    const distance = r.railMeters
    assert.ok(r.air)
    until(
      r,
      (r) => !r.air,
      (r) => {
        assert.equal(canTrick(r), false, 'a one-metre hop over a deck is too low for aerial tricks')
        return { grab: true }
      },
    )
    assert.ok(r.s < box.end)
    assert.equal(r.rail, 1)
    assert.equal(r.railMeters, distance)
    assert.equal(r.points, 0)
    assert.equal(r.stumble, 0)
    assert.equal(r.y, railTop(box, r.s))
    until(r, (r) => r.s >= box.end)
    assert.ok(r.railMeters < 9 && r.railMeters > 5)
    until(r, (r) => !r.air)
    assert.equal(r.landings, 1)
    assert.ok(r.points > 0 && r.points < 300)
  })
  test(ride + ' can pop off the end, rotate and land a boardslide or ski slide into switch', () => {
    const r = feature(ride)
    until(r, (r) => r.railMeters > 17, { grab: true })
    advance(r, { jump: true })
    until(
      r,
      (r) => !r.air,
      (r) => ({ spin: r.spin < 0.48 ? 1 : 0 }),
    )
    assert.equal(r.backwards, true)
    assert.equal(r.award?.name, (ride === 'board' ? 'Boardslide' : 'Ski slide') + ' + 180')
    assert.equal(r.landings, 1)
  })
  test(ride + ' glances off a box approached from the side below the deck', () => {
    const r = feature(ride)
    const box = r.course.rails[0]
    const x = 3.5,
      s = box.s + 5
    Object.assign(r, { x, s, y: r.course.height(x, s), heading: -0.5, board: -0.5 })
    until(
      r,
      (r) => r.s > box.end,
      (r) => {
        assert.equal(r.rail, 0)
        assert.ok(r.x >= box.width / 2)
        return {}
      },
    )
    assert.equal(r.collisions, 1)
    assert.equal(r.points, 0)
    assert.ok(r.speed > 5)
  })
  test(ride + ' can lean off a deck or risk the slide points on a spin out', () => {
    const lean = feature(ride)
    until(lean, (r) => r.rail)
    until(lean, (r) => r.air, { turn: 1 })
    assert.ok(lean.s < lean.course.rails[0].end)
    until(lean, (r) => !r.air)
    assert.ok(lean.x > 2 && lean.points > 0)
    assert.equal(lean.collisions, 0)

    const spin = feature(ride)
    until(spin, (r) => r.railMeters > 17, { grab: true })
    advance(spin, { jump: true })
    until(spin, (r) => !r.air, { spin: 1 })
    assert.equal(spin.points, 0)
    assert.ok(spin.loss.points > 500)
    assert.equal(spin.railMeters, 0)
  })
  test(ride + ' can absorb Big Air or time a tuck release for extra air', () => {
    function duration(tuck, release) {
      const r = bigAir(ride)
      const lip = r.course.stadium.s
      let air = 0
      while (r.s < r.course.finish) {
        const jump = release && tuck && r.s >= lip - 5
        if (jump) {
          assert.ok(canPop(r))
          tuck = false
        }
        advance(r, { tuck, jump })
        air = Math.max(air, r.air)
      }
      return air
    }
    const natural = duration(false, false)
    assert.ok(duration(true, false) < natural - 0.3)
    assert.ok(duration(true, true) > natural + 0.25)
  })
  test(ride + ' gets one long Big Air trick window, lands and rolls to the line', () => {
    const r = bigAir(ride)
    let apex = 0,
      air = 0,
      launches = 0
    assert.equal(r.course.jumps.length, 1)
    until(
      r,
      (r) => r.s === r.course.finish,
      (r) => {
        if (r.air === dt) launches++
        apex = Math.max(apex, r.y - r.course.height(r.x, r.s))
        air = Math.max(air, r.air)
        return { spin: canTrick(r) && r.spin < 1.98 ? 1 : 0 }
      },
    )
    assert.equal(launches, 1)
    assert.ok(apex > 10 && air > 2.45, 'apex ' + apex + ', air ' + air)
    assert.equal(r.air, 0)
    assert.equal(r.landings, 1)
    assert.match(r.award.name, /720/)
    assert.equal(r.award.perfect, true)
  })

  test(ride + ' can enter and ride every rail shape, including transfers, from the snow', () => {
    for (const kind of ['box', 'rail', 'rainbow', 'kink']) {
      const r = feature(ride, kind, kind === 'rail' ? -0.16 : 0)
      const { course } = r
      const [rail] = course.rails
      const s = rail.s - 12
      const x = railX(rail, s)
      const yaw = Math.atan(rail.slope)
      Object.assign(r, { x, s, y: course.height(x, s), heading: yaw, board: yaw, speed: 20 })
      until(r, (r) => r.s >= rail.s)
      assert.equal(r.rail, 1, 'missed ' + rail.kind + ' at ' + rail.s)
      while (r.rail) {
        assert.ok(r.y >= course.height(r.x, r.s), rail.s + ' buried at ' + r.s)
        advance(r, { grab: true })
      }
      assert.equal(r.s, rail.end)
      until(r, (r) => !r.air)
      assert.ok(r.points > 500, 'slide at ' + rail.s)
    }
  })
}

test('both rigs balance above a curved rail with the feet on its tangent and eyes on the exit', () => {
  for (const ride of ['skis', 'board']) {
    const r = feature(ride, 'rainbow')
    const draw = ride === 'skis' ? skier() : snowboarder()
    until(r, (r) => r.rail && r.course.rails[r.rail - 1].kind === 'rainbow')
    while (r.rail) {
      advance(r, { grab: true })
      const body = draw(r, r.time)
      if (!r.rail || r.slide < 1) continue
      const runner = ride === 'skis' ? body.limbs.map((l) => l.ski) : [body.base]
      for (const matrix of runner) {
        const foot = new Vector3().setFromMatrixPosition(matrix)
        const above = foot.y - railTop(r.course.rails[r.rail - 1], -foot.z)
        assert.ok(above > -0.02 && above < 0.06, ride + ' clearance ' + above)
      }
      const gaze = new Vector3(0, 0, -1).transformDirection(body.head)
      assert.ok(gaze.z < -0.85, ride + ' looking down the line')
      const hands = body.limbs.map((l) => l.hand)
      assert.ok(hands[1].distanceTo(hands[0]) > 1, ride + ' with arms spread')
    }
  }
})
