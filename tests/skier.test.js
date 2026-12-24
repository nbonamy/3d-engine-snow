import test from 'node:test'
import assert from 'node:assert/strict'
import { Line3, Ray, Vector3 } from 'three'
import { start, advance } from './fixtures.js'
import { canPop } from '@nbonamy/3d-engine-snow/run.js'
import { skier } from '@nbonamy/3d-engine-snow/skier.js'

const point = (matrix, x = 0, y = 0, z = 0) => new Vector3(x, y, z).applyMatrix4(matrix)
const up = (matrix) => new Vector3(0, 1, 0).transformDirection(matrix)
const tip = (limb) => point(limb.pole, 0, -1.124)
const origin = (slope = 0) => {
  const r = start('freeride', 'skis')
  r.course = { ...r.course, height: (x, s) => -s * slope }
  // Keep the original clearance fixture's start height above its replacement plane.
  r.y = 0.08
  r.speed = 23
  return r
}
function hold(draw, r, duration, turn, options = {}) {
  let body
  for (let i = 0; i < Math.round(60 * duration); i++) {
    r.time += 1 / 60
    Object.assign(r, { turn, lean: turn, pressure: Math.abs(turn), board: 0.31 * turn, ...options })
    body = draw(r, r.time)
  }
  return body
}

test('skis change edges underneath a quieter chest and load the outside leg', () => {
  for (const turn of [-1, 1]) {
    const draw = skier(),
      r = origin()
    const neutral = hold(draw, r, 0.5, 0)
    const carve = hold(draw, r, 0.6, turn)
    const inside = carve.limbs.find((l) => l.side === turn)
    const outside = carve.limbs.find((l) => l.side !== turn)
    const hips = point(carve.pelvis)
    assert.ok(turn * hips.x > 0.39, 'sit inside the turn')
    assert.ok(hips.y < point(neutral.pelvis).y - 0.13)
    assert.ok(outside.hip.distanceTo(outside.ankle) > inside.hip.distanceTo(inside.ankle) + 0.12)
    assert.ok(inside.knee.y > outside.knee.y + 0.07)
    assert.ok(inside.ankle.z < outside.ankle.z - 0.05)
    assert.ok(turn * up(outside.ski).x > 0.48)
    assert.ok(Math.abs(up(carve.torso).x) < 0.27)
    assert.ok(Math.abs(up(carve.head).x) < 0.18)
    const release = hold(draw, r, 0.28, 0)
    assert.ok(point(release.pelvis).y > hips.y + 0.11)
    assert.ok(Math.abs(point(release.pelvis).x) < 0.1)
  }
})

test('the wrist flicks on the new inside edge, touches the snow, then lets the pole trail', () => {
  const draw = skier(),
    r = origin(0.23)
  hold(draw, r, 0.4, 0)
  for (const turn of [1, -1, 1]) {
    const stage = []
    for (let i = 0; i < 44; i++) {
      const pose = hold(draw, r, 1 / 60, turn)
      const active = pose.limbs.find((l) => l.side === turn)
      const passive = pose.limbs.find((l) => l.side !== turn)
      const p = tip(active),
        q = tip(passive)
      stage.push({ height: p.y - r.course.height(p.x, -p.z), swing: p.z - q.z })
    }
    const contact = stage.slice(0, 20).find((f) => f.height < 0.06 && f.swing < -0.42)
    assert.ok(contact, 'no pole touch on ' + turn)
    assert.ok(stage.at(-1).height > 0.06)
    assert.ok(stage.at(-1).swing > -0.25)
  }
})

test('hands come in and poles sweep back in a tuck, knees absorb a landing', () => {
  const draw = skier(),
    r = origin()
  const neutral = hold(draw, r, 0.5, 0)
  const tuck = hold(draw, r, 0.5, 0, { tuck: 1 })
  const reach = (pose) => pose.limbs[0].hand.distanceTo(pose.limbs[1].hand)
  assert.ok(reach(tuck) < 0.6 * reach(neutral))
  assert.ok(point(tuck.head).y < point(neutral.head).y - 0.29)
  for (const limb of tuck.limbs) assert.ok(tip(limb).z > limb.hand.z + 0.88)
  hold(draw, r, 0.5, 0, { tuck: 0 })
  const impact = hold(draw, r, 0.1, 0, { impact: 1 })
  assert.ok(point(impact.pelvis).y < point(neutral.pelvis).y - 0.1)
})

test('a tucked skier stays over the boots with poles trailing nearly parallel to the piste', () => {
  for (const grade of [0, 0.28, 0.48, 0.7]) {
    const body = hold(skier(), origin(grade), 0.5, 0, { tuck: 1 })
    const local = body.ground.clone().invert()
    const hips = point(body.pelvis).applyMatrix4(local)
    const head = point(body.head).applyMatrix4(local)
    assert.ok(hips.z > 0.12 && hips.z < 0.28)
    assert.ok(head.y - hips.y > 0.27 && head.y - hips.y < 0.4)
    for (const limb of body.limbs) {
      const direction = tip(limb).sub(limb.hand).transformDirection(local)
      assert.ok(direction.z > 0.96 && Math.abs(direction.y) < 0.14, 'pole pitch at grade ' + grade)
      const hand = limb.hand.clone().applyMatrix4(local)
      const elbow = limb.elbow.clone().applyMatrix4(local)
      assert.ok(hand.y < head.y - 0.12 && hand.y > elbow.y + 0.06)
      assert.ok(Math.abs(elbow.x) < 0.3 && elbow.y < hips.y + 0.05, 'elbow low and by the ribs')
      assert.ok(Math.abs(hand.x) < 0.1, 'grips close together')
      assert.ok(hand.z < head.z - 0.1)
    }
  }
})

test('straight poles stay tucked under the arms with the baskets beside the hips on either edge', () => {
  for (const turn of [0, -1, 1]) {
    const r = origin()
    r.course.height = (x, s) => 0.13 * x - 0.38 * s
    const { torso, limbs } = hold(skier(), r, 0.8, turn, {
      tuck: 1,
      lean: 0.68 * turn,
      board: 0.14 * turn,
    })
    const local = torso.clone().invert()
    for (const l of limbs) {
      const underarm = point(l.pole, 0, -0.37).applyMatrix4(local)
      const elbow = l.elbow.clone().applyMatrix4(local)
      assert.ok(l.side * (elbow.x - underarm.x) > 0.09, 'shaft outside the elbow')
      assert.ok(underarm.z < -0.1, 'shaft above the armpit')
      const basket = point(l.pole, 0, -1).applyMatrix4(local)
      assert.ok(l.side * basket.x > 0.21 && l.side * basket.x < 0.28, 'basket alongside the hip')
    }
  }
})

test('switch turns keep a bend in both elbows as the grips come together', () => {
  for (const turn of [-1, 1]) {
    const r = origin(0.24)
    r.backwards = true
    const draw = skier()
    hold(draw, r, 0.5, turn)
    for (let frame = 0; frame <= 60; frame++) {
      const { limbs } = hold(draw, r, 1 / 60, turn, { tuck: frame / 60 })
      for (const { shoulder, hand } of limbs) assert.ok(shoulder.distanceTo(hand) < 0.6)
    }
  }
})

test('poles clear sleeves, trousers and boots through a tuck and both edge changes', () => {
  for (const [grade, bank] of [
    [0, 0],
    [0.28, 0.12],
    [0.48, -0.18],
    [0.75, 0.28],
    [0.15, -0.31],
  ]) {
    const draw = skier()
    const r = origin()
    r.course.height = (x, s) => bank * x - grade * s
    for (const [turn, target] of [
      [0, 1],
      [-1, 1],
      [1, 1],
      [0, 0],
    ]) {
      for (let frame = 0; frame < 42; frame++) {
        const { limbs } = hold(draw, r, 1 / 60, turn, {
          tuck: r.tuck + (target - r.tuck) * 0.18,
          board: 0.14 * turn,
          lean: 0.68 * turn,
          impact: frame < 6 ? 0.45 : 0,
        })
        for (const l of limbs) {
          const shaft = new Ray(l.hand, tip(l).sub(l.hand).normalize())
          const basket = point(l.pole, 0, -1)
          assert.ok(shaft.distanceSqToSegment(l.elbow, l.shoulder) > 0.097 ** 2, 'pole through sleeve')
          for (const [a, b] of [
            [l.hip, l.knee],
            [l.knee, l.ankle],
          ]) {
            const gap = Math.sqrt(shaft.distanceSqToSegment(a, b))
            assert.ok(gap > 0.14, 'shaft clearance ' + gap + ' on turn ' + turn)
            const nearest = new Line3(a, b).closestPointToPoint(basket, true, new Vector3())
            assert.ok(nearest.distanceTo(basket) > 0.18, 'basket too close to the leg')
          }
        }
      }
    }
  }
})

test('boots and poles stay attached at full reach through real turns, grabs, landings and switch', () => {
  const draw = skier()
  for (const backwards of [false, true]) {
    const r = start('freestyle', 'skis')
    r.backwards = backwards
    let air = false,
      grab = false
    while (r.time < 7) {
      advance(r, {
        turn: r.s > 100 ? Math.sin(r.time * 5) : 0,
        jump: r.s >= 52 && r.s < 55 && canPop(r),
        tuck: r.s > 40 && r.s < 52,
        spin: r.air && r.spin < 0.47 ? 1 : 0,
        grab: r.air > 0.25 && r.air < 0.89,
      })
      const pose = draw(r, r.time)
      air ||= !!r.air
      grab ||= r.grab > 0.94
      for (const limb of pose.limbs) {
        const { hip, knee, ankle, shoulder, elbow, hand } = limb
        const check = (length, expected) =>
          assert.ok(Math.abs(length - expected) < 0.0001, 'length ' + length + ' at ' + r.time)
        check(hip.distanceTo(knee), 0.407)
        check(knee.distanceTo(ankle), 0.407)
        check(shoulder.distanceTo(elbow), 0.333)
        check(elbow.distanceTo(hand), 0.307)
        check(hand.distanceTo(tip(limb)), 1.124)
        check(point(limb.ski, 0, 0.202, 0.015).distanceTo(ankle), 0)
        if (!r.air) {
          const foot = point(limb.ski)
          const gap = foot.y - r.course.height(foot.x, -foot.z)
          assert.ok(gap >= 0 && gap < 0.095, 'floating ski ' + gap)
        }
      }
    }
    assert.ok(air && grab)
  }
})

test('a paused frame freezes the swing and a restart returns to the neutral stance', () => {
  const r = origin()
  const draw = skier()
  const pose = hold(draw, r, 0.18, 1)
  assert.deepEqual(draw(r, r.time), pose)
  const start = origin()
  assert.deepEqual(draw(start, 0), skier()(start, 0))
})

test('rapid corrections roll the skis under quiet hips without snapping a pole back', () => {
  for (const fps of [30, 60, 120]) {
    const r = origin(0.24)
    r.vy = -0.24 * r.speed
    r.course = { ...r.course, centre: () => 0, width: () => 300, jumps: [], hazards: [], depth: () => 0 }
    const draw = skier()
    const local = (p) => p.sub(new Vector3(r.x, r.y, -r.s)).applyAxisAngle(new Vector3(0, 1, 0), r.heading)
    let previous,
      swing = 0,
      edge = 0
    const hips = []
    for (let i = 0; i < 360; i++) {
      advance(r, { turn: Math.floor(i / 24) % 2 ? 1 : -1 })
      if ((i + 1) % (120 / fps)) continue
      const { pelvis, limbs } = draw(r, r.time)
      const poles = limbs.map((limb) => local(tip(limb)))
      if (previous) poles.forEach((p, k) => (swing = Math.max(swing, p.distanceTo(previous[k]) * fps)))
      previous = poles
      if (i > 120) {
        hips.push(local(point(pelvis)).x)
        edge = Math.max(edge, Math.abs(up(limbs[0].ski).x))
      }
    }
    assert.ok(swing < 16, 'pole tip jumped at ' + swing + ' m/s')
    assert.ok(Math.max(...hips) - Math.min(...hips) < 0.17, 'stay centred on quick taps')
    assert.ok(edge > 0.15, 'retain edge response')
  }
})

test('a direct edge change springs up through neutral and compresses on the new outside ski', () => {
  const move = skier()
  const r = origin()
  r.vy = 0
  r.course = { ...r.course, centre: () => 0, width: () => 300, jumps: [], hazards: [], depth: () => 0.1 }
  const phases = []
  for (let i = 0; i < 220; i++) {
    advance(r, { turn: i < 80 ? 1 : i < 150 ? -1 : 1 })
    const { pelvis, limbs } = move(r, r.time)
    const length = limbs.map((l) => l.hip.distanceTo(l.ankle))
    phases.push({
      i,
      y: point(pelvis).y - r.y,
      short: Math.min(...length),
      long: Math.max(...length),
      length,
    })
  }
  for (const [at, leg] of [
    [80, 0],
    [150, 1],
  ]) {
    const start = phases[at - 2],
      end = phases[at + 62]
    const apex = phases.slice(at, at + 47).sort((a, b) => b.y - a.y)[0]
    assert.ok(apex.i - at >= 12 && apex.i - at <= 32, 'extension timed to crossing')
    assert.ok(apex.y > Math.max(start.y, end.y) + 0.22, 'clear rise through a quick switch')
    assert.ok(apex.short > 0.73, 'both knees extend together')
    assert.ok(start.short < 0.62 && end.short < 0.62)
    assert.ok(start.long < 0.795 && end.long < 0.795, 'retain flex in the loaded leg')
    assert.ok(start.length[leg] > end.length[leg] + 0.11)
  }
})

test('poles trail the skier in the air and the first frame of another run has no residual spring', () => {
  const move = skier(),
    r = origin()
  hold(move, r, 0.47, -1)
  const flight = hold(move, r, 0.45, 0, { air: 0.52, y: 3.4, vy: 0 })
  for (const limb of flight.limbs) assert.ok(tip(limb).z > limb.hand.z + 0.65)
  const next = origin()
  next.time = 1 / 60
  assert.deepEqual(move(next, 23.1), skier()(next, 23.1))
})

test('a mute grab pulls the opposite ski up to the glove before opening for landing', () => {
  const move = skier(),
    r = origin()
  const b = hold(move, r, 0.5, 0, { air: 0.6, y: 3, vy: 0, grab: 1 })
  const [left, right] = b.limbs
  const toe = point(left.ski, 0.02, 0.11, -0.19)
  assert.ok(right.hand.distanceTo(toe) < 0.04)
  assert.ok(point(left.ski).y > point(right.ski).y + 0.1)
})

test('knees stay clear of a steep bank when braking across it in either stance', () => {
  const move = skier(),
    r = origin()
  for (const backwards of [false, true])
    for (const turn of [-1, 1]) {
      r.course.height = (x, s) => turn * 0.65 * x - 0.9 * s
      r.backwards = backwards
      const { limbs } = hold(move, r, 0.65, turn, { braking: 1 })
      for (const { knee } of limbs) assert.ok(knee.y - r.course.height(knee.x, -knee.z) > 0.1)
    }
})
