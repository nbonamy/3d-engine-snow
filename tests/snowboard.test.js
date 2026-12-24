import test from 'node:test'
import assert from 'node:assert/strict'
import { Line3, Vector3 } from 'three'
import { start, advance } from './fixtures.js'
import { canPop } from '@nbonamy/3d-engine-snow/run.js'
import { snowboarder } from '@nbonamy/3d-engine-snow/snowboard.js'

const point = (matrix, x = 0, y = 0, z = 0) => new Vector3(x, y, z).applyMatrix4(matrix)
const up = (matrix) => new Vector3(0, 1, 0).transformDirection(matrix)
function flat(backwards = false) {
  const r = start('freeride', 'board')
  r.backwards = backwards
  r.speed = 22
  r.vy = r.y = 0
  r.course = {
    ...r.course,
    centre: () => 0,
    width: () => 300,
    height: () => 0,
    jumps: [],
    hazards: [],
    depth: () => 0.1,
  }
  return r
}
function hold(draw, r, duration, turn, options = {}) {
  let body
  for (let i = 0; i < Math.round(60 * duration); i++) {
    r.time += 1 / 60
    Object.assign(r, { turn, lean: turn, pressure: Math.abs(turn), ...options })
    body = draw(r, r.time)
  }
  return body
}

test('heel turns sit back, toe turns drive both shins forward, with the head looking down the run in switch', () => {
  for (const backwards of [false, true]) {
    const facing = backwards ? -1 : 1,
      r = flat(backwards),
      draw = snowboarder()
    const glide = hold(draw, r, 0.5, 0)
    const heel = hold(draw, r, 0.55, -facing)
    const toe = hold(draw, r, 0.65, facing)
    const lateral = (body) => facing * point(body.pelvis).x
    assert.ok(lateral(heel) < lateral(glide) - 0.24)
    assert.ok(lateral(toe) > lateral(glide) + 0.26)
    for (const b of [toe, heel]) {
      assert.ok(point(glide.pelvis).y - point(b.pelvis).y > 0.17)
      const gaze = new Vector3(0, 0, -1).transformDirection(b.head)
      assert.ok(gaze.z < -0.78)
      assert.ok(up(b.base).x * (b === toe ? facing : -facing) > 0.46)
      for (const limb of b.limbs) assert.ok(limb.hip.distanceTo(limb.ankle) < 0.72)
    }
    for (let i = 0; i < 2; i++) {
      const lateralShin = (pose) => facing * (pose.limbs[i].knee.x - pose.limbs[i].ankle.x)
      assert.ok(lateralShin(toe) > lateralShin(heel) + 0.12)
    }
  }
})

test('changing edges lifts both knees out of compression before the next carve, even on a direct reversal', () => {
  for (const backwards of [false, true]) {
    const draw = snowboarder(),
      r = flat(backwards),
      frames = []
    for (let i = 0; i < 246; i++) {
      advance(r, { turn: i < 82 ? 1 : i < 164 ? -1 : 1 })
      const b = draw(r, r.time)
      const lengths = b.limbs.map((l) => l.hip.distanceTo(l.ankle))
      frames.push({ i, y: point(b.pelvis).y - r.y, long: Math.max(...lengths), short: Math.min(...lengths) })
    }
    for (const i of [82, 164]) {
      const high = frames.slice(i, i + 49).sort((a, b) => b.y - a.y)[0]
      assert.ok(high.i - i >= 12 && high.i - i < 38)
      assert.ok(high.short > 0.71 && high.long < 0.814)
      for (const low of [frames[i - 1], frames[i + 75]]) {
        assert.ok(high.y > low.y + 0.19)
        assert.ok(high.short > low.long + 0.055)
      }
    }
  }
})

test('tucks stay compact, knees catch landings, and a quiet board has no scripted bounce', () => {
  const move = snowboarder(),
    r = flat()
  const neutral = hold(move, r, 0.5, 0)
  assert.deepEqual(hold(move, r, 0.66, 0), neutral)
  const tuck = hold(move, r, 0.6, 0, { tuck: 1 })
  assert.ok(point(tuck.head).y < point(neutral.head).y - 0.3)
  const hit = hold(move, r, 0.14, 0, { impact: 1, tuck: 0 })
  assert.ok(point(hit.pelvis).y < point(neutral.pelvis).y - 0.1)
  const carve = hold(move, r, 0.65, 1, { impact: 0 })
  assert.deepEqual(move(r, r.time), carve)
  const restart = flat()
  assert.deepEqual(move(restart, 0), neutral)
})

test('a full tuck lowers the hips in either stance and leaves room to absorb touchdown', () => {
  for (const backwards of [false, true]) {
    const r = flat(backwards)
    const move = snowboarder()
    const glide = hold(move, r, 0.5, 0)
    const tucked = hold(move, r, 0.5, 0, { tuck: 1 })
    const drop = point(glide.pelvis).y - point(tucked.pelvis).y
    assert.ok(drop > 0.29 && drop < 0.32, 'hip drop ' + drop)
    for (const { hip, ankle } of tucked.limbs) {
      assert.ok(hip.distanceTo(ankle) < 0.49, 'knees bent over the bindings')
    }
    const landing = hold(move, r, 0.12, 0, { impact: 1 })
    assert.ok(point(tucked.pelvis).y - point(landing.pelvis).y > 0.085)
    assert.ok(point(landing.pelvis).y > 0.5)
  }
})

test('the board follows the commanded spin angle, and the back hand reaches the edge in a grab', () => {
  const draw = snowboarder(),
    r = flat()
  const straight = hold(draw, r, 0.38, 0, { y: 3, air: 0.5 })
  const nose = (b) => new Vector3(0, 0, -1).transformDirection(b.base)
  assert.ok(nose(straight).z < -0.999)
  const spin = hold(draw, r, 0.48, 0, { spin: 0.25, grab: 1 })
  assert.ok(nose(spin).x > 0.999)
  assert.ok(spin.limbs[1].hand.distanceTo(point(spin.base, 0.13, 0.04, 0.16)) < 0.035)
})

test('a tucked snowboarder brings both gloves together behind the pack in either stance', () => {
  for (const backwards of [false, true]) {
    const r = flat(backwards)
    const draw = snowboarder()
    for (const turn of [0, -0.8, 0.8]) {
      const { torso, limbs } = hold(draw, r, 0.55, turn, { tuck: 1 })
      const local = torso.clone().invert()
      assert.ok(limbs[0].hand.distanceTo(limbs[1].hand) < 0.135)
      for (const limb of limbs) {
        const hand = limb.hand.clone().applyMatrix4(local)
        const elbow = limb.elbow.clone().applyMatrix4(local)
        assert.ok(hand.z > 0.3 && hand.y < 0.14 && hand.y > 0)
        assert.ok(limb.side * elbow.x > 0.26 && elbow.z > 0.16)
        assert.ok(limb.knee.distanceTo(limb.elbow) > 0.19)
      }
    }
    const grab = hold(draw, r, 0.3, 0, { y: 3, air: 0.5, grab: 1 })
    assert.ok(grab.limbs[1].hand.distanceTo(point(grab.base, 0.13, 0.04, 0.16)) < 0.035)
  }
})

test('the sleeves sweep clear of the thighs entering and releasing a tuck on a steep carve', () => {
  for (const backwards of [false, true]) {
    for (const turn of [-1, 1]) {
      const r = flat(backwards)
      const draw = snowboarder()
      r.course.height = (x, s) => -0.48 * s
      r.board = 0.3 * turn
      hold(draw, r, 0.6, turn)
      for (let frame = 0; frame <= 100; frame++) {
        const tuck = 1 - Math.abs(50 - frame) / 50
        const { limbs } = hold(draw, r, 1 / 60, turn, { tuck })
        for (const { hip, knee, elbow, hand } of limbs) {
          const thigh = new Line3(hip, knee)
          for (const p of [elbow, elbow.clone().lerp(hand, 0.5), hand]) {
            const gap = thigh.closestPointToPoint(p, true, new Vector3()).distanceTo(p)
            assert.ok(gap > 0.16, 'arm through thigh at tuck ' + tuck)
          }
        }
      }
    }
  }
})

test('boots stay on both bindings through jumps, landings, slides and backwards carves', () => {
  const draw = snowboarder()
  for (const backwards of [false, true]) {
    const r = start('freestyle', 'board')
    r.backwards = backwards
    let air = false,
      grab = false
    while (r.time < 8) {
      advance(r, {
        turn: r.s > 100 ? Math.sin(r.time * 5) : 0,
        jump: r.s >= 52 && r.s < 55 && canPop(r),
        tuck: r.s > 40 && r.s < 52,
        spin: r.air && r.spin < 0.47 ? 1 : 0,
        grab: r.air > 0.25 && r.air < 0.89,
        drift: r.s > 115,
      })
      const pose = draw(r, r.time)
      air ||= !!r.air
      grab ||= r.grab > 0.94
      for (const { side, hip, knee, ankle, shoulder, elbow, hand } of pose.limbs) {
        const check = (length, expected) =>
          assert.ok(Math.abs(length - expected) < 0.0001, 'length ' + length + ' at ' + r.time)
        check(hip.distanceTo(knee), 0.407)
        check(knee.distanceTo(ankle), 0.407)
        check(shoulder.distanceTo(elbow), 0.333)
        check(elbow.distanceTo(hand), 0.307)
        check(point(pose.base, -0.042, 0.177, side * 0.286).distanceTo(ankle), 0)
      }
    }
    assert.ok(air && grab)
  }
})

test('both legs can extend together on a pitched run in either direction', () => {
  for (const backwards of [false, true]) {
    const move = snowboarder(),
      r = flat(backwards)
    r.course.height = (x, s) => -0.32 * s
    const glide = hold(move, r, 0.5, 0)
    const length = glide.limbs.map((l) => l.hip.distanceTo(l.ankle))
    assert.ok(Math.min(...length) > 0.69, 'back leg stays extended on a slope')
    assert.ok(Math.abs(length[0] - length[1]) < 0.075)
  }
})

test('the spring follows edge pressure and keeps its timing across display frame rates', () => {
  function arc(step) {
    const r = flat(),
      draw = snowboarder()
    const heights = []
    for (let i = 1; i <= 180; i++) {
      advance(r, { turn: i <= 84 ? 1 : -1 })
      if (i % step === 0) heights.push(point(draw(r, r.time).pelvis).y - r.y)
    }
    const lowest = Math.min(...heights.slice(0, 84 / step))
    const crossover = heights.slice(84 / step)
    const peak = Math.max(...crossover)
    return { travel: peak - lowest, at: (crossover.indexOf(peak) + 1) * step }
  }
  const fast = arc(1)
  for (const step of [2, 4, 6]) {
    const slower = arc(step)
    assert.ok(Math.abs(fast.at - slower.at) <= 6)
    assert.ok(Math.abs(fast.travel - slower.travel) < 0.04)
  }
  const r = flat(),
    draw = snowboarder()
  const light = hold(draw, r, 0.65, 1, { pressure: 0.15 })
  const loaded = hold(draw, r, 0.65, 1)
  assert.ok(point(light.pelvis).y > point(loaded.pelvis).y + 0.15)
})
