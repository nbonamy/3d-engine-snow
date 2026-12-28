import test from 'node:test'
import assert from 'node:assert/strict'
import { rideControls } from '@nbonamy/3d-engine-snow/controls.js'
import { canTrick, createRun, dt } from '@nbonamy/3d-engine-snow/run.js'
import { advance, course, mountain, practice } from './fixtures.js'

function player(r) {
  let active = true
  const controls = rideControls({ rider: () => r, active: () => active })
  function tick() {
    const input = controls.read()
    advance(r, input)
    controls.afterTick()
    return input
  }
  function until(done) {
    for (let i = 0; i < 6 / dt && !done(); i++) tick()
    assert.ok(done(), 'rider did not reach expected state')
  }
  return { ...controls, tick, until, setActive(value) { active = value } }
}

function descent(mode, slope, ride) {
  const r = createRun(mode, slope(), ride)
  r.air = dt
  r.vy += 10
  const frames = []
  while (r.air && r.time < 2) {
    frames.push({ ...r })
    advance(r, {})
  }
  assert.equal(r.air, 0)
  assert.ok(frames.some(canTrick))
  return frames.slice(-Math.floor(0.32 / dt))
}

for (const [mode, slope] of [['freestyle', course], ['explore', mountain]]) {
  for (const key of ['ArrowUp', 'KeyW', 'Space']) {
    test(mode + ' accepts ' + key + ' on every tick in the landing window without a second press', () => {
      for (const ride of ['skis', 'board']) {
        for (const r of descent(mode, slope, ride)) {
          const c = player(r)
          c.keyDown(key)
          assert.ok(c.tick().tuck)
          assert.ok(r.tuck > 0 && !r.flipInput)
          c.until(() => !r.air)
          assert.ok(r.impact < 1 && !r.stumble)
          assert.ok(c.status().tucking && c.tick().tuck)
          assert.ok(r.glide > 0)
          c.keyUp(key)
          assert.equal(c.tick().jump, false)
          assert.equal(r.air, 0)
          assert.equal(c.status().tucking, false)
        }
      }
    })
  }
}

for (const key of ['ShiftLeft', 'ShiftRight']) {
  test(key + ' held before takeoff engages one grab at clearance, with no switch on release', () => {
    const r = practice('freestyle')
    const c = player(r)
    c.keyDown(key)
    c.until(() => r.s >= 38)
    c.keyDown('Space')
    c.until(() => r.s >= 53)
    c.keyUp('Space')
    assert.ok(c.tick().jump)
    assert.ok(r.air && !r.grabbing)
    c.until(() => canTrick(r))
    assert.ok(!r.grabbing)
    assert.ok(c.tick().grab && r.grabbing)
    c.until(() => r.grabTime > 0.15)
    c.keyUp(key)
    assert.equal(c.tick().grab, false)
    c.until(() => !r.air)
    assert.equal(r.move, 'Grab')
    assert.ok(!r.stumble && !r.backwards)
  })
}

test('a forward hold can still start a flip and must be released to finish it', () => {
  const r = practice('freestyle')
  const c = player(r)
  c.until(() => r.s >= 38)
  c.keyDown('Space')
  c.until(() => r.s >= 53)
  c.keyUp('Space')
  c.tick()
  c.keyDown('KeyW')
  assert.ok(!c.tick().tuck && !r.flipInput)
  c.until(() => r.flipInput === 1)
  c.until(() => !canTrick(r))
  assert.ok(!c.tick().tuck && r.flipInput === 1 && r.flip > 0)
  c.until(() => !r.air)
  assert.ok(r.stumble > 0)
  assert.equal(c.tick().tuck, true)
})

test('releasing a late tuck just after contact never springs off a second lip', () => {
  const r = createRun('freeride', course({ canPop: () => true }))
  const c = player(r)
  c.keyDown('Space')
  c.keyUp('Space')
  assert.ok(c.tick().jump && !c.tick().jump)
  c.until(() => r.air > 0.5)
  c.keyDown('KeyW')
  c.until(() => !r.air)
  const contact = r.time
  c.until(() => r.time > contact + 0.2)
  assert.deepEqual(c.status(), { tucking: true, ready: false, grabHeld: false, spinHeld: false })
  c.keyUp('KeyW')
  assert.ok(!c.tick().jump && !r.air)
  c.keyDown('KeyW')
  assert.equal(c.status().ready, true)
  c.keyUp('KeyW')
  assert.ok(c.tick().jump && r.air)
})

test('a short hop does not consume Shift as a stance switch or award an ineligible grab', () => {
  const r = createRun('freestyle', course())
  const c = player(r)
  c.keyDown('ShiftLeft')
  // An unprompted hop cancels the otherwise solo Shift tap.
  r.air = dt
  r.vy += 4
  c.tick()
  c.until(() => !r.air)
  c.keyUp('ShiftLeft')
  assert.ok(!c.tick().switchStance && !r.backwards && !r.points && !r.stumble)
})

test('Shift transfers from a rail to snow and either held Shift keeps steering in a drift', () => {
  const r = createRun('freestyle', course())
  const c = player(r)
  c.keyDown('ShiftLeft')
  assert.equal(c.read().grab, false)
  r.rail = 1
  c.afterTick()
  assert.equal(c.read().grab, true)
  r.rail = 0
  c.afterTick()
  assert.equal(c.read().grab, false)
  c.keyDown('ShiftRight')
  c.keyUp('ShiftLeft')
  c.keyDown('KeyA')
  assert.ok(c.tick().drift && r.drift > 0)
  c.keyUp('KeyA')
  c.keyUp('ShiftRight')
  assert.ok(!c.tick().switchStance && !r.backwards)
})

test('solo Shift taps survive between frames while chords and pointer presses cancel a tap', () => {
  const r = practice()
  const c = player(r)
  const tap = () => {
    c.keyDown('ShiftLeft')
    c.keyUp('ShiftLeft')
  }
  tap()
  assert.ok(c.tick().switchStance && r.backwards)
  assert.ok(!c.tick().switchStance && r.backwards)
  tap()
  tap()
  assert.equal(c.tick().switchStance, false)
  c.keyDown('ShiftLeft')
  c.keyDown('ArrowLeft')
  c.keyUp('ArrowLeft')
  c.keyUp('ShiftLeft')
  assert.equal(c.tick().switchStance, false)
  c.keyDown('ShiftRight')
  c.cancelSwitch()
  c.keyUp('ShiftRight')
  assert.equal(c.tick().switchStance, false)
})

test('automatic mountain takeoffs preserve the ground controls until a new direction is held', () => {
  const r = createRun('explore', mountain())
  const c = player(r)
  c.keyDown('ArrowLeft')
  c.keyDown('KeyW')
  const approach = c.read()
  assert.ok(approach.turn < 0 && approach.tuck)
  r.air = dt
  r.y += 5
  c.afterTick()
  const flight = c.read()
  assert.deepEqual([flight.turn, flight.tuck, flight.spin, flight.flip], [-1, true, 0, 0])
  c.keyUp('ArrowLeft')
  c.keyUp('KeyW')
  c.keyDown('ArrowRight')
  c.keyDown('KeyS')
  const trick = c.read()
  assert.deepEqual([trick.spin, trick.flip, trick.brake, c.braking()], [1, -1, false, true])
})

test('touch and keyboard holds stay independent and a lost capture cannot jump', () => {
  const r = practice('freestyle')
  const c = player(r)
  const button = () => ({ setPointerCapture() {} })
  const canvas = { ...button(), ownerDocument: { defaultView: { innerWidth: 1000 } } }
  const jump = button(), grab = button(), spin = button()
  c.bindTouch({ canvas, jump, grab, spin, start: () => c.setActive(true) })
  c.setActive(false)
  const finger = { pointerId: 1, clientX: 100, clientY: 100 }
  const other = { pointerId: 2 }
  canvas.onpointerdown(finger)
  canvas.onpointermove({ ...finger, clientX: 52, clientY: 160 })
  const drag = c.read()
  assert.deepEqual([drag.turn, drag.brake, drag.spin, drag.flip], [-0.5, true, -1, -1])
  canvas.onlostpointercapture(finger)
  assert.equal(c.braking(), false)
  jump.onpointerdown(finger)
  jump.onpointerup(other)
  assert.equal(c.read().tuck, true)
  c.keyDown('Space')
  jump.onlostpointercapture(finger)
  assert.ok(c.tick().tuck && !r.air)
  c.keyUp('Space')
  assert.ok(!c.tick().tuck && !r.air)
  jump.onpointerdown(finger)
  jump.onpointerup(finger)
  jump.onlostpointercapture(finger)
  assert.equal(c.tick().jump, true)
  jump.onpointerdown(finger)
  spin.onpointerdown(other)
  grab.onpointerdown({ pointerId: 3 })
  assert.ok(c.status().spinHeld && c.status().grabHeld)
  const air = c.tick()
  assert.ok(air.spin && air.grab && air.tuck)
  c.until(() => !r.air)
  jump.onpointerup(finger)
  spin.onlostpointercapture(other)
  grab.onlostpointercapture({ pointerId: 3 })
  assert.ok(!c.tick().jump && !r.air && !c.status().grabHeld && !c.status().spinHeld)
})

test('clearing for pause or a new rider drops all holds and queued one-shot actions', () => {
  const r = practice()
  const c = player(r)
  const empty = c.read()
  c.keyDown('ShiftLeft')
  c.keyUp('ShiftLeft')
  c.keyDown('Space')
  c.keyUp('Space')
  c.keyDown('KeyG')
  c.keyDown('KeyS')
  c.keyDown('KeyD')
  c.setActive(false)
  c.clear()
  c.keyDown('Space')
  c.keyUp('Space')
  c.setActive(true)
  assert.deepEqual(c.read(), empty)
  c.keyDown('Space', { resume: true })
  c.keyUp('Space')
  assert.deepEqual(c.tick(), empty)
})

test('replacing the canvas drops a lost drag but keeps keyboard, buttons and jump preload', () => {
  const c = player(practice('freestyle'))
  const button = () => ({ setPointerCapture() {} })
  const pad = () => ({ ...button(), ownerDocument: { defaultView: { innerWidth: 1000 } } })
  const buttons = { jump: button(), grab: button(), spin: button() }
  const old = pad(), next = pad()
  const onCanvasChange = c.bindTouch({ canvas: old, ...buttons })
  const touch = { pointerId: 1, clientX: 100, clientY: 100 }
  c.keyDown('KeyD')
  buttons.jump.onpointerdown({ pointerId: 2 })
  buttons.grab.onpointerdown({ pointerId: 3 })
  buttons.spin.onpointerdown({ pointerId: 4 })
  old.onpointerdown(touch)
  old.onpointermove({ ...touch, clientX: 4, clientY: 180 })
  assert.equal(c.read().turn, -1)
  assert.ok(c.braking())
  onCanvasChange(next, old)
  assert.equal(c.read().turn, 1)
  assert.ok(!c.braking() && c.status().tucking && c.status().grabHeld && c.status().spinHeld)
  next.onpointerdown(touch)
  next.onpointermove({ ...touch, clientX: 52 })
  old.onlostpointercapture?.(touch)
  assert.equal(c.read().turn, -0.5)
  buttons.jump.onpointerup({ pointerId: 2 })
  assert.ok(c.tick().jump)
  assert.ok(!c.tick().jump)
})
