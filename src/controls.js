import { clamp } from './math.js'
import { canPop, landingSoon } from './run.js'

// One input state per local player. The game owns menus and the current rider.
export function rideControls({ rider, active }) {
  const keys = new Set()
  let steeringCanvas
  let preload, pointer, spinFinger, jumpFinger, grabFinger, soloShift
  let groundSpin = 0, groundFlip = 0
  let jump = false, switchStance = false

  function clear() {
    keys.clear()
    groundSpin = groundFlip = 0
    pointer = null
    preload = null
    spinFinger = jumpFinger = grabFinger = null
    soloShift = null
    switchStance = false
    jump = false
  }

  // Only the original key or finger can trigger a jump on release.
  function pressJump(id) {
    if (!active() || preload != null) return
    const r = rider()
    preload = { id, startedAt: r.time, readyAt: r.time + (r.air ? 0.25 : 0), grounded: !r.air }
  }
  function releaseJump(id) {
    if (preload?.id !== id) return
    const r = rider()
    const tap = r.time - preload.startedAt <= 0.22
    if (active() && !r.air && r.time >= preload.readyAt && (tap || canPop(r))) jump = true
    preload = null
  }

  const held = (...codes) => codes.some((c) => keys.has(c))

  // Read continuous actions at the current simulation tick. Forward can
  // prepare a landing once new flips close, but never stops an ongoing flip.
  function tucking(r) {
    if (keys.has('Space') || jumpFinger != null) return true
    if (!held('ArrowUp', 'KeyW')) return false
    return !r.air || preload?.grounded || (!r.flipInput && landingSoon(r))
  }

  // Decide on release so pressing Shift before a direction still starts a drift.
  function cancelSwitch() {
    soloShift = null
  }

  function keyDown(c, { resume = false } = {}) {
    if (!active() || keys.has(c)) return
    const r = rider()
    cancelSwitch()
    if ((c === 'ShiftLeft' || c === 'ShiftRight') && !r.air && !r.rail && !keys.size && !pointer && !preload)
      soloShift = c
    keys.add(c)
    const forward = c === 'KeyW' || c === 'ArrowUp'
    if (!resume && (c === 'Space' || forward)) pressJump(c)
  }

  function keyUp(code) {
    const r = rider()
    if (code === soloShift) {
      // Two taps between frames cancel each other.
      if (active() && !r.air && !r.rail) switchStance = !switchStance
      soloShift = null
    }
    keys.delete(code)
    releaseJump(code)
  }

  function bindTouch({ canvas, jump: jumpButton, grab: grabButton, spin: spinButton, start }) {
    spinButton.onpointerdown = (e) => {
      if (!active() || spinFinger != null) return
      spinButton.setPointerCapture(e.pointerId)
      spinFinger = e.pointerId
    }
    spinButton.onlostpointercapture = (e) => {
      if (spinFinger === e.pointerId) spinFinger = null
    }
    jumpButton.onpointerdown = (e) => {
      if (!active() || jumpFinger != null) return
      jumpButton.setPointerCapture(e.pointerId)
      jumpFinger = e.pointerId
      pressJump(e.pointerId)
    }
    jumpButton.onpointerup = (e) => {
      if (jumpFinger !== e.pointerId) return
      jumpFinger = null
      releaseJump(e.pointerId)
    }
    jumpButton.onlostpointercapture = (e) => {
      if (jumpFinger === e.pointerId) jumpFinger = null
      if (preload?.id === e.pointerId) preload = null
    }
    grabButton.onpointerdown = (e) => {
      if (!active() || grabFinger != null) return
      grabButton.setPointerCapture(e.pointerId)
      grabFinger = e.pointerId
    }
    grabButton.onlostpointercapture = (e) => {
      if (grabFinger === e.pointerId) grabFinger = null
    }

    bindCanvas(canvas, start)
    return (next) => bindCanvas(next, start)
  }

  // A removed canvas can miss lostpointercapture during a renderer change.
  // The keyboard, button captures and jump preload belong to the same ride.
  function bindCanvas(canvas, start) {
    if (steeringCanvas && steeringCanvas !== canvas) {
      steeringCanvas.onpointerdown = steeringCanvas.onpointermove = steeringCanvas.onlostpointercapture = null
      pointer = null
    }
    steeringCanvas = canvas
    canvas.onpointerdown = (e) => {
      if (pointer) return
      if (!active()) start()
      if (!active()) return
      canvas.setPointerCapture(e.pointerId)
      pointer = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        spin: 0,
        flip: 0,
        turn: 0,
        brake: false,
      }
    }
    canvas.onpointermove = (e) => {
      if (pointer?.id !== e.pointerId) return
      const dx = e.clientX - pointer.x
      const dy = e.clientY - pointer.y
      pointer.turn = clamp(dx / Math.min(96, canvas.ownerDocument.defaultView.innerWidth * 0.19), -1, 1)
      pointer.brake = dy > 55
      // Return to the touch origin or lift the finger to stop rotating.
      pointer.spin = Math.abs(dx) >= 28 ? Math.sign(dx) : 0
      pointer.flip = Math.abs(dy) >= 32 ? -Math.sign(dy) : 0
    }
    canvas.onlostpointercapture = (e) => {
      if (pointer?.id === e.pointerId) pointer = null
    }
  }

  function braking() {
    return held('ArrowDown', 'KeyS') || !!pointer?.brake
  }

  function status() {
    const r = rider()
    return {
      tucking: tucking(r),
      ready: !!preload && r.time >= preload.readyAt && canPop(r),
      spinHeld: spinFinger != null,
      grabHeld: grabFinger != null,
    }
  }

  function read() {
    const r = rider()
    const back = held('ArrowDown', 'KeyS')
    const shift = held('ShiftLeft', 'ShiftRight')
    const heldSpin = Number(held('ArrowRight', 'KeyD')) - Number(held('ArrowLeft', 'KeyA'))
    const heldFlip = Number(held('ArrowUp', 'KeyW')) - Number(back)
    const spin = heldSpin || pointer?.spin || 0
    const flip = heldFlip || pointer?.flip || 0
    // Carry a carve, brake or tuck through an automatic takeoff. Only a
    // fresh direction in the air should turn it into a spin or a flip.
    if (!r.air) {
      groundSpin = r.course.network && !jump ? spin : 0
      groundFlip = r.course.network && !jump ? flip : 0
    } else {
      if (spin !== groundSpin) groundSpin = 0
      if (flip !== groundFlip) groundFlip = 0
    }
    return {
      turn: pointer?.turn ?? heldSpin,
      spin: (r.air && groundSpin ? 0 : spin) || Number(held('KeyX') || spinFinger != null),
      flip: r.air && groundFlip ? 0 : flip,
      brake: (back || !!pointer?.brake) && !r.air,
      jump,
      switchStance,
      tuck: tucking(r),
      drift: shift,
      grab: grabFinger != null || keys.has('KeyG') || (shift && !!(r.air || r.rail)),
    }
  }

  function afterTick() {
    const r = rider()
    // Keep the hold through natural air. Give the rider a moment to
    // stand up on landing without springing straight back off the snow.
    if (preload) {
      if (r.air) preload.readyAt = r.time + 0.25
      else preload.grounded = true
    }
    if (r.air || r.rail) soloShift = null
    switchStance = false
    jump = false
  }

  return { keyDown, keyUp, cancelSwitch, clear, read, afterTick, braking, status, bindTouch }
}
