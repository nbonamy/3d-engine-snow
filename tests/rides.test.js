import test from 'node:test'
import assert from 'node:assert/strict'
import { practice as start, advance } from './fixtures.js'
import { canPop } from '@nbonamy/3d-engine-snow/run.js'

function sample(ride, input, steps) {
  const r = start('freeride', ride)
  for (let i = 0; i < steps; i++) advance(r, input)
  return r
}

test('skis carve slightly wider than the board and the powered sled takes the widest arc', () => {
  const [skis, board, sled] = ['skis', 'board', 'sled'].map((ride) => sample(ride, { turn: 1 }, 56))
  assert.ok(skis.heading < board.heading && skis.heading > board.heading * 0.9)
  assert.ok(sled.heading < board.heading * 0.85)
  assert.ok(sample('sled', { tuck: true }, 125).speed > sample('sled', {}, 125).speed + 3)
  assert.ok(sample('sled', { tuck: true, brake: true }, 125).speed < sled.speed)
  assert.deepEqual(board, sample(undefined, { turn: 1 }, 56))
})

test('ordinary ski turns stay gentler than the board from a tap to a sustained turn', () => {
  function turnBy(ride, speed, turn, tuck) {
    const r = start('freestyle', ride)
    Object.assign(r, { speed: speed / 3.6, tuck: Number(tuck), glide: Number(tuck) })
    const angles = []
    for (let tick = 1; tick <= 72; tick++) {
      advance(r, { turn, tuck })
      if (tick === 12 || tick === 36 || tick === 72) angles.push(Math.abs(r.heading))
    }
    return angles
  }
  for (const speed of [30, 50, 70, 90]) {
    for (const turn of [-1, 0.45, 1]) {
      const board = turnBy('board', speed, turn, false)
      const skis = turnBy('skis', speed, turn, false)
      const tucked = turnBy('skis', speed, turn, true)
      const boardTucked = turnBy('board', speed, turn, true)
      for (const [i, angle] of skis.entries()) {
        assert.ok(angle > board[i] * 0.9 && angle < board[i] * 0.98, speed + ' km/h, input ' + turn)
        assert.ok(tucked[i] < angle * 0.8)
        assert.ok(Math.abs(tucked[i] - boardTucked[i]) < 0.02 * boardTucked[i])
      }
    }
  }
})

for (const ride of ['skis', 'sled']) {
  test(ride + ' can land a spin with a signature trick', () => {
    const r = start('freestyle', ride)
    while (r.time < 8 && !r.landings) {
      const pop = r.s >= 51 && r.s < 55 && canPop(r)
      advance(r, {
        jump: pop,
        tuck: r.s > 38 && r.s < 51,
        spin: r.air && r.spin < 0.96 ? 1 : 0,
        grab: r.air > 0.2 && r.air < 0.65,
      })
    }
    assert.ok(r.points > 700)
    assert.equal(r.bestTrick.name, ride === 'skis' ? '360 + Mute grab' : '360 + No-hander')
  })
}

for (const ride of ['board', 'skis', 'sled']) {
  test(ride + ' drifts tighter in both directions, trading speed for a sliding tail', () => {
    for (const turn of [-1, 1]) {
      const normal = sample(ride, { turn }, 60)
      const skid = sample(ride, { turn, drift: true }, 60)
      assert.ok(turn * skid.heading > turn * normal.heading * 1.3)
      assert.ok(turn * skid.x > turn * normal.x * 1.25)
      assert.ok(turn * skid.slip > turn * normal.slip * 1.25)
      assert.ok(skid.speed < normal.speed - 0.8 && skid.speed > normal.speed * 0.8)
      const exit = skid.heading
      advance(skid, { turn })
      assert.ok(Math.abs(skid.heading - exit) < 0.03)
      for (let i = 0; i < 75; i++) advance(skid, {})
      assert.ok(skid.drift < 0.02)
    }
  })
}

test('drift needs steering on snow and cannot act as a grab across takeoff', () => {
  assert.deepEqual(sample('board', { drift: true }, 75), sample('board', {}, 75))
  const r = start('freestyle')
  while (r.s < 52) advance(r, { tuck: true })
  advance(r, { jump: true, turn: 1, drift: true })
  const free = { ...r }
  while (r.air) {
    advance(r, { turn: 1, drift: true })
    advance(free, { turn: 1 })
    assert.equal(r.heading, free.heading)
    assert.equal(r.speed, free.speed)
    assert.equal(r.grab, 0)
  }
  assert.equal(r.points, 0)
})

test('drifting from side to side does not earn clean carve boosts', () => {
  const r = sample('board', { turn: 1, drift: true }, 55)
  for (let i = 0; i < 66; i++) advance(r, { turn: -1, drift: true })
  assert.equal(r.boost, 0)
  assert.ok(r.board < -0.8)
})
