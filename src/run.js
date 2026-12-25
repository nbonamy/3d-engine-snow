import { dt, clamp, mix, approach, zone } from './math.js'
import { snowSurface } from './powder.js'
import { railAt, railTop, railContact, railName, railPoints, slideYaw, grind } from './rails.js'
export { dt, clamp, mix, approach, zone } from './math.js'

const { sin, cos, abs } = Math

export function createRun(mode, course, ride = 'board') {
  const { launch, height } = course
  const rider = {
    x: 0,
    s: 0,
    y: height(0, 0),
    mode,
    ride,
    course,
    points: 0,
    award: null,
    atRisk: 0,
    loss: null,
    lastTrick: '',
    bestTrick: null,
    landings: 0,
    spin: 0,
    flip: 0,
    spinStops: [],
    flipStops: [],
    spinRate: 0,
    flipRate: 0,
    spinInput: 0,
    flipInput: 0,
    settle: 0,
    settlePitch: 0,
    grab: 0,
    grabbing: false,
    grabHold: 0,
    grabCount: 0,
    grabTime: 0,
    rail: 0,
    railMeters: 0,
    slide: 0,
    slideMeters: 0,
    peak: 0,
    speed: launch,
    trackTravel: 0,
    edge: 0,
    edgeTime: -10,
    boost: 0,
    pendingBoost: 0,
    chain: 0,
    bestChain: 0,
    move: '',
    eventTime: -10,
    hazard: 0,
    backwards: false,
    pivot: 0,
    stumble: 0,
    collisions: 0,
    blocked: 0,
    braking: 0,
    drift: 0,
    heading: 0, // velocity direction
    board: 0,
    yawRate: 0,
    slip: 0,
    pressure: 0,
    snow: 0,
    tuck: 0,
    glide: 0,
    lean: 0,
    turn: 0,
    vy: (height(0, dt * launch) - height(0, 0)) / dt,
    air: 0,
    impact: 0,
    time: 0,
    next: 0,
    hits: 0,
    pendingGates: 0,
    splitPenalty: 0,
    passed: false,
    split: -1,
    finished: false,
    ice: false,
  }
  if (course.network) {
    Object.assign(rider, { leg: 0, travelled: 0 })
    course.place(rider)
  }
  return rider
}

export function reward(r, name, gain) {
  if (r.mode === 'freestyle' && name === 'Carve') return
  if (r.finished || r.stumble > 0.2) return
  r.chain++
  r.bestChain = Math.max(r.chain, r.bestChain)
  r.pendingBoost += gain + 0.22 * Math.min(6, r.chain - 1)
  r.loss = null
  r.move = name
  r.eventTime = r.time
}

export function breakChain(r, name, landing = false) {
  r.loss =
    r.mode === 'freestyle' && (r.chain || landing)
      ? { name, points: landing ? r.atRisk : 0, multiplier: multiplier(r) }
      : null
  r.atRisk = 0
  r.award = null
  r.lastTrick = ''
  r.chain = 0
  r.move = name
  r.eventTime = r.time
}

export function stumble(r, pose) {
  if (pose) {
    breakChain(r, landingError(pose) >= 75 ? 'Awful landing' : 'Rough landing', true)
  } else breakChain(r, 'Clipped')
  const retention = pose ? 0.86 : r.mode === 'freeride' ? 0.75 : 0.64
  r.speed = Math.max(4, r.speed * retention)
  r.stumble = 1
  r.impact = 1
  r.boost = r.pendingBoost = 0
}

export function dodge(r) {
  const h = r.course.hazards[r.hazard]
  if (!h || r.s < h.s - (h.type === 'tree' ? 2 : 1)) return
  const dx = r.x - h.x
  const clearance = abs(dx) - h.radius - (r.ride === 'sled' ? 0.4 : 0)
  const over = r.y - r.course.height(r.x, r.s) > h.top - 0.15
  if (clearance < 0 && !over) {
    stumble(r)
    r.collisions++
  } else if (r.s < h.s) return
  else if (clearance < 0) reward(r, 'Cleared', 3)
  else if (clearance < 1.6) reward(r, 'Close call', 2.4)
  r.hazard++
}

const gravity = 15.8

// At takeoff the horizontal position already includes the current
// step, but the vertical position is still on the previous patch of snow.
function clearanceAhead(r, seconds, step = 0) {
  const t = seconds + step
  const y = r.y + t * (r.vy - 0.5 * gravity * (t + dt))
  return y - groundAhead(r, r.speed * seconds)
}

function groundAhead(r, distance) {
  if (r.course.world) {
    const { e, n, bearing } = r.course.world(r.x, r.s)
    const angle = bearing + r.heading
    return r.course.ground(e + distance * sin(angle), n + distance * cos(angle))
  }
  const x = r.x + distance * sin(r.heading)
  const s = r.s + distance * cos(r.heading)
  // A small hop over a deck is still small even if the snow is far below.
  const rail = r.course.rails?.length && railAt(r.course, x, s)
  return rail ? railTop(r.course.rails[rail - 1], s) : r.course.height(x, s)
}

// The same approach window closes new tricks and lets a held forward key
// cushion the landing. Project onto the current line, including rail tops.
export const landingSoon = (r) => r.air > 0 && clearanceAhead(r, 0.32) <= 0

export const canTrick = (r) =>
  r.air > 0 &&
  r.y - (r.course.rails?.length ? groundAhead(r, 0) : r.course.height(r.x, r.s)) >= 1.75 &&
  !landingSoon(r)

// Project the current line onto the lip. Use time to the crest so that
// a faster run-in gives the player the same opportunity to extend.
function lipTiming(r, kickerOnly = false) {
  const speed = r.speed * cos(r.heading)
  if (speed <= 0) return 0
  // Project along the chosen line. A nearer roller or a jump on a
  // different line must not mask a park takeoff.
  const frame = r.course.world?.(r.x, r.s)
  let timing = 0
  for (const j of r.course.jumps) {
    if (j.s < r.s || (kickerOnly && j.roller)) continue
    if (j.s - r.s > r.speed * 0.8) break
    let time = (j.s - r.s) / speed
    let offset = r.x + time * r.speed * sin(r.heading) - j.x
    if (frame && !j.roller) {
      const along = (j.e - frame.e) * j.sin + (j.n - frame.n) * j.cos
      const angle = frame.bearing + r.heading - r.course.yaw(j.s)
      if (cos(angle) <= 0) continue
      time = along / (r.speed * cos(angle))
      offset = (frame.e - j.e) * j.cos - (frame.n - j.n) * j.sin + time * r.speed * sin(angle)
    }
    timing = Math.max(timing, zone(time, -1, 0.38, 0.24) * clamp(j.radius - abs(offset)))
  }
  return timing
}

// Long holds can be released to stand up. Keep ollies available when
// the rider is lined up to clear a rock, log or block of ice.
export function canPop(r) {
  if (r.air || r.speed <= 0) return false
  if (r.rail || r.course.canPop?.(r)) return true
  if (lipTiming(r) > 0) return true
  const h = r.course.hazards[r.hazard]
  if (!h || h.top >= 5) return false
  const time = (h.s - r.s) / (r.speed * cos(r.heading))
  return time > 0 && time < 0.65 && abs(r.x + time * r.speed * sin(r.heading) - h.x) < h.radius + 0.5
}

// Signed turns about the two axes. Both a forward and a switch landing
// are valid, but the rider has to finish a somersault upright.
const tau = 2 * Math.PI
const landingMargin = 45 / 360
export const perfectBonus = 1.5
// Grade the worse axis against the nearest valid stance in whole degrees, as shown on the HUD.
const landingError = (pose) => Math.round((Math.max(abs(pose.yaw), abs(pose.pitch)) * 360) / tau)
const rotationBrake = 42

// Keep the signed end angle of each completed run in one direction.
// Continuing a 360 makes a 720. Reversing it makes two distinct 360s.
// Replace the list on change so a multiplayer checkpoint stays independent.
function extend(stops = [], angle) {
  const last = stops.at(-1) ?? 0
  if (angle === last) return stops
  const previous = stops.at(-2) ?? 0
  if ((angle - last) * (last - previous) > 0) return [...stops.slice(0, -1), angle]
  return [...stops, angle]
}

function completed(stops, angle, step) {
  const target = Math.round(angle / step) * step
  return abs(target - angle) <= landingMargin ? extend(stops, target) : stops
}

function turns(stops, angle) {
  return extend(stops, angle).map((end, i, path) => end - (path[i - 1] ?? 0))
}

export const hasRotation = (r) =>
  r.spinStops.length > 0 || r.flipStops.length > 0 || abs(r.spin) + abs(r.flip) > 0.01

const distance = (total, turn) => total + abs(turn)
export function alignment(r, rotation = r.spin, tilt = r.flip) {
  const spin = Math.round(rotation * 2) / 2
  const flip = Math.round(tilt)
  const yaw = spin - rotation
  const pitch = flip - tilt
  const spinTurns = turns(r.spinStops, spin)
  const flipTurns = turns(r.flipStops, flip)
  return {
    spinTurns,
    flipTurns,
    spins: spinTurns.reduce(distance, 0),
    flips: flipTurns.reduce(distance, 0),
    switchStance: !!(spin % 1),
    yaw: yaw * tau,
    pitch: pitch * tau,
    aligned: abs(yaw) <= landingMargin && abs(pitch) <= landingMargin,
  }
}

// Sum the remaining rotation as the angular rates decay after key-up.
// The cue anticipates that travel, but touchdown still judges the actual pose.
const coastTime = dt / Math.expm1(rotationBrake * dt)
export function releasePose(r) {
  const pose = alignment(r, r.spin + r.spinRate * coastTime, r.flip + r.flipRate * coastTime)
  // Right above the snow the rider may touch down before finishing the coast.
  if (pose.aligned && !alignment(r).aligned && clearanceAhead(r, 0.12) <= 0) pose.aligned = false
  return pose
}

function changeStance(r) {
  r.backwards = !r.backwards
  if (r.ride === 'sled') r.tuck = 0
}

export const coasting = (r) => r.ride === 'sled' && (r.backwards || r.pivot > 0)

// The pivot turns the equipment under the rider, independently of the
// direction of travel and the spin that will be judged at touchdown.
function stanceYaw(r) {
  const t = r.pivot ?? 0
  const remaining = t * t * (3 - 2 * t)
  return Math.PI * (r.backwards ? 1 - remaining : remaining)
}

export function ridingYaw(r) {
  return stanceYaw(r) + r.settle - tau * r.spin + slideYaw(r)
}

export function ridingPitch(r) {
  return r.settlePitch - tau * r.flip
}

const counted = (name, count) => (count > 1 ? count + '× ' + name : name)
const minimumGrab = 0.12
// A tap on flat snow can last nearly 0.8 s without unlocking tricks.
const emptyJumpGrace = 1
function grabName(r) {
  const name = r.ride === 'sled' ? 'No-hander' : r.ride === 'skis' ? 'Mute grab' : 'Grab'
  return counted(name, r.grabCount)
}
const flipName = (turn) => (turn < 0 ? 'Backflip' : 'Frontflip')
const rotationName = (turn, flip) => (flip ? counted(flipName(turn), abs(turn)) : String(360 * abs(turn)))
function flightMoves(stops, angle, flip) {
  // Show the live degrees of the current move. A trim within the
  // landing window still belongs to the move being lined up.
  if (stops.length && abs(angle - stops.at(-1)) <= landingMargin) stops = stops.slice(0, -1)
  const path = turns(stops, angle)
  const current = path.pop() ?? 0
  const moves = path.map((turn) => rotationName(turn, flip))
  const degrees = Math.round(abs(current) * 360)
  if (degrees) moves.push((flip ? flipName(current) + ' ' : '') + degrees + '°')
  return moves
}

export function airLabel(r) {
  const moves = [...flightMoves(r.spinStops, r.spin, false), ...flightMoves(r.flipStops, r.flip, true)]
  if (r.grabTime > minimumGrab) moves.push(grabName(r))
  return moves.join(' + ') || 'Air'
}

export function trickName(r, { spinTurns, flipTurns } = alignment(r)) {
  const moves = []
  if (r.railMeters >= 2) moves.push(railName(r))
  for (const turn of spinTurns) moves.push(rotationName(turn, false))
  for (const turn of flipTurns) moves.push(rotationName(turn, true))
  if (r.grabTime > minimumGrab) moves.push(grabName(r))
  return (r.backwards && moves.length ? 'Switch ' : '') + moves.join(' + ')
}

export const multiplier = (r) => 1 + Math.min(4, r.chain) * 0.25
// Compute both stages from the base. The rounded first score never feeds the final one.
export function landingPoints(award, factor = award.multiplier) {
  return Math.round(award.base * (award.perfect ? perfectBonus : 1) * factor)
}

export function trickScore(r, pose = alignment(r)) {
  if (!pose.aligned) return null
  const name = trickName(r, pose)
  if (!name) return null
  let rotation = 200 * pose.spins * pose.flips
  for (const turn of pose.spinTurns) rotation += Math.round(450 * turn ** 2)
  for (const turn of pose.flipTurns) rotation += 600 * turn ** 2
  const grab = r.grabTime > minimumGrab ? 250 + 10 * Math.round(r.grabTime * 20) : 0
  const base = rotation + grab + 10 * Math.round(r.air * 10) + (r.railMeters >= 2 ? railPoints(r) : 0)
  const factor = name === r.lastTrick ? 0.5 : multiplier(r)
  return { name, base, multiplier: factor, points: Math.round(base * factor) }
}

// A hold can cross both takeoff and the minimum height. As the snow
// approaches, keep turning only on an axis the player is still holding.
// Release arrests the rotation within a few degrees without aiming it.
function rotate(r, clear, spin, flip) {
  const inertia = r.ride === 'sled' ? 1.24 : 1
  const park = r.mode === 'freestyle'
  r.spinInput = clear || spin * r.spinInput > 0 ? clamp(spin, -1, 1) : 0
  r.flipInput = clear || flip * r.flipInput > 0 ? clamp(flip, -1, 1) : 0
  const yaw = r.spinInput / ((park ? 0.87 : 0.83) * inertia)
  const pitch = r.flipInput / ((park ? 1 : 0.93) * inertia)
  r.spinRate = approach(r.spinRate, yaw, yaw ? 19 : rotationBrake, dt)
  r.flipRate = approach(r.flipRate, pitch, pitch ? 17 : rotationBrake, dt)
  r.spin += dt * r.spinRate
  r.flip += dt * r.flipRate
  r.spinStops = completed(r.spinStops, r.spin, 0.5)
  r.flipStops = completed(r.flipStops, r.flip, 1)
}

function landed(r, brake, bank) {
  const pose = alignment(r)
  r.settle += pose.yaw
  r.settlePitch += pose.pitch
  if (!r.finished) {
    if (!pose.aligned || r.spinInput || r.flipInput || r.grabbing) {
      stumble(r, pose)
    } else if (r.mode === 'freestyle') {
      // Flight cues take priority until touchdown, even if a tower broke the chain midair.
      if (r.loss) r.eventTime = r.time
      const award = trickScore(r, pose)
      if (award) {
        // Precision is earned on contact. Leave the in-flight and missed values at the normal rate.
        if ((pose.spins || pose.flips) && landingError(pose) <= 10) {
          award.perfect = true
          award.points = landingPoints(award)
        }
        if (award.multiplier < 1) r.chain = 0
        reward(r, award.name, 1)
        r.lastTrick = award.name
        r.award = award
        r.points += award.points
        r.landings++
        if (!r.bestTrick || award.points > r.bestTrick.points) r.bestTrick = award
      } else if (r.air > emptyJumpGrace) {
        if (r.chain) breakChain(r, 'No trick')
        else r.lastTrick = ''
      }
    } else if (pose.spins || pose.flips) reward(r, trickName(r, pose), 4.2)
    else if (!brake && r.air > 0.63 && abs(r.turn) < 0.47 && !bank) reward(r, 'Smooth landing', 1.4)
  }
  if (pose.switchStance) changeStance(r)
  r.atRisk = 0
  r.spinStops = []
  r.flipStops = []
  r.spin = r.flip = r.spinRate = r.flipRate = 0
  r.spinInput = r.flipInput = r.grabTime = r.grabHold = r.grabCount = 0
  r.railMeters = r.slideMeters = 0
  r.grabbing = false
}

// The rider can stand up and start turning before the extra speed wears off.
const tuckFactor = (glide) => 1 + 0.15 * glide * glide * (3 - 2 * glide)

// Board yaw and travel direction are independent. Pressure bends the
// trajectory, bounded by the lateral force the edge can support.
function carve(r, surface, brake, frame, tucking) {
  const { height, ground } = r.course
  const dx = frame
    ? ground(frame.e + 0.5 * cos(frame.bearing), frame.n - 0.5 * sin(frame.bearing)) -
      ground(frame.e - 0.5 * cos(frame.bearing), frame.n + 0.5 * sin(frame.bearing))
    : height(r.x + 0.5, r.s) - height(r.x - 0.5, r.s)
  const ds = frame
    ? ground(frame.e + 0.5 * sin(frame.bearing), frame.n + 0.5 * cos(frame.bearing)) -
      ground(frame.e - 0.5 * sin(frame.bearing), frame.n - 0.5 * cos(frame.bearing))
    : height(r.x, r.s + 0.5) - height(r.x, r.s - 0.5)
  const g = 9.81 / (1 + dx * dx + ds * ds)
  const along = -g * (ds * cos(r.heading) + dx * sin(r.heading))
  // The piste is a moving coordinate frame, never a steering target.
  // Twist the equipment relative to the rider's velocity. Unweighting
  // releases the twist without erasing the turn we've already made.
  const powder = r.ice ? 0 : clamp(r.speed / 19)
  const skis = r.ride === 'skis',
    sled = r.ride === 'sled'
  const steer = r.turn * (1 - (sled ? 0.31 : 0.56) * r.tuck) * surface.steering
  const pivot = (sled ? 0.32 : 0.37) - 0.058 * powder + r.drift * (sled ? 0.48 : 0.6)
  const stiffness = (sled ? 13 : 17) - 3 * powder + (skis ? 9 : 8) * r.drift
  const angle = approach(r.board - r.heading, pivot * steer, stiffness, dt)
  r.slip = r.speed * sin(angle)
  const grip = (r.ice ? 0.4 : 1) * (1 - 0.9 * r.stumble)
  // Softer upright corrections on skis, with full grip for a deliberate skid.
  const bite = skis ? mix(0.94 + 0.06 * r.tuck, 1.22, r.drift) : 1
  const limit =
    (sled ? 0.78 : bite) * (14 + Math.min(20, r.speed * 0.72)) * grip * (1 - 0.19 * powder + 0.32 * r.drift)
  const side =
    limit * Math.tanh((r.slip * (sled ? 0.88 : bite) * (6.8 - 1.65 * powder) * grip) / Math.max(0.5, limit))
  // At walking speed the rider can step the tail around, including
  // when stopped against a bank. Limit input, never a change of map bearing.
  const pivotRate = (sled ? 1.9 : 2.2) * r.turn
  const rate = mix(pivotRate, side / Math.max(4, r.speed), clamp((r.speed - 4) / 5))
  r.heading += r.course.network
    ? rate * dt
    : clamp(rate * dt, Math.min(0, -1.38 - r.heading), Math.max(0, 1.38 - r.heading))
  r.yawRate = (r.heading + angle - r.board) / dt
  r.board = r.heading + angle
  const load = clamp(abs(side) / 22 + 0.34 * abs(steer) + 0.48 * r.braking)
  r.pressure = approach(r.pressure, load, load > r.pressure ? 16 : 6, dt)
  // Thrown snow builds up on the rider. Hard landings shake some loose.
  const spray = r.ice ? 0 : r.speed * (0.0007 + 0.005 * r.pressure + 0.00038 * abs(r.slip))
  r.snow = clamp(r.snow + dt * (spray * (1 - r.snow) - r.snow * (0.014 + r.impact * 0.79)))
  r.lean = approach(r.lean, clamp(0.69 * steer + (0.42 * side) / 22, -1, 1), 10, dt)

  // A loaded edge can be pumped into the next turn. Skidding, deep
  // banks, drag and a transverse braking slide all dissipate energy.
  if (
    !brake &&
    r.stumble < 0.1 &&
    surface.bank < 0.18 &&
    abs(steer) > 0.66 &&
    abs(r.lean) > 0.49 &&
    Math.sign(steer) !== r.edge
  ) {
    if (r.drift < 0.08 && r.edge && r.time - r.edgeTime < 1.8 && r.time - r.edgeTime > 0.32)
      reward(r, 'Carve', 3.65)
    r.edgeTime = r.time
    r.edge = Math.sign(steer)
  }
  const skid = r.drift * abs(r.slip) * (r.ice ? 0.13 : 0.38)
  const plough = skid + surface.plough + (0.128 * abs(side * r.slip)) / Math.max(r.speed, 1) + 0.39 * abs(steer)
  // Integrate the underlying pace once, so repeated tucks can't stack.
  // Build over four seconds on snow and shed the advantage in one.
  const pace = r.speed / tuckFactor(r.glide)
  const gain = !sled && tucking && !brake && !r.finished && !r.blocked
  r.glide = clamp(r.glide + dt * (gain ? 0.25 : -1))
  const factor = tuckFactor(r.glide)
  const drag = (sled ? 1 - 0.15 * r.tuck : 1) * surface.drag * pace ** 2
  const stop = r.finished ? 17 : brake ? 11 : 0
  // Track thrust falls as the engine reaches top speed. Brake cuts
  // drive immediately, even before the rider lifts off the throttle.
  const ceiling = r.course.limit + (sled ? 4 : 0)
  const motor =
    sled && !coasting(r) && !brake && !r.finished
      ? r.tuck * 8.4 * clamp((ceiling - r.speed) / 12) * (r.ice ? 0.62 : 1) * (1 - r.stumble)
      : 0
  // Ease into the push and taper off over the last 1.45 m/s. Overlapping
  // rewards share the same acceleration limit, even on a gate mid-carve.
  if (brake || r.finished || r.blocked) r.pendingBoost = 0
  r.pendingBoost = Math.min(r.pendingBoost, Math.max(0, r.course.limit - pace) * factor)
  r.boost = approach(r.boost, clamp(r.pendingBoost / 1.45), 15, dt)
  const push = Math.min(r.pendingBoost, 10 * r.boost * dt)
  r.pendingBoost -= push
  const next = pace + dt * (along + motor - drag - plough - stop)
  r.speed = clamp(next * factor + push, r.finished || (r.course.network && brake) ? 0 : 4, ceiling * factor)
  // The unweighted tail still throws snow as it swings across the fall line.
  if (r.pivot) r.slip += (r.backwards ? -1 : 1) * r.speed * 0.4 * sin(stanceYaw(r))
}

export function move(r, input) {
  const { turn = 0, tuck, jump, spin = 0, flip = 0, brake, grab = false } = input
  const { height, width, centre, finish, icy } = r.course
  const park = r.mode === 'freestyle'
  const clear = canTrick(r)
  if (input.switchStance && !r.air && !r.rail && !r.finished && !jump) {
    changeStance(r)
    r.pivot = 1 - r.pivot
  }
  r.pivot = Math.max(0, r.pivot - dt / (r.ride === 'sled' ? 0.65 : 0.45))
  // Crossing back below the threshold doesn't release an existing grab.
  r.grabbing = park && grab && (clear || r.grabbing)
  r.grab = approach(r.grab, r.grabbing ? 1 : 0, 15, dt)
  // Count each deliberate grab once, sharing the entry bonus for the whole jump.
  if (!r.grabbing) r.grabHold = 0
  else {
    const previous = r.grabHold
    r.grabHold += dt
    if (previous > minimumGrab) r.grabTime += dt
    else if (r.grabHold > minimumGrab) {
      r.grabTime += r.grabHold
      r.grabCount++
    }
  }
  if (r.air) r.boost *= Math.exp(-5 * dt)
  r.stumble *= Math.exp(-4.2 * dt)
  r.braking = approach(r.braking, brake ? 1 : 0, 9, dt)
  r.ice = icy(r.x, r.s) && !r.air
  const surface = snowSurface(r)
  // Let the sidecut run out under its own momentum. A deliberate edge
  // change still loads the opposite edge as quickly as the initial turn.
  r.turn = approach(r.turn, clamp(turn, -1, 1), 12, dt)
  const sliding = input.drift && turn && !brake && !r.air && !r.rail && !jump
  r.drift = approach(r.drift, sliding ? 1 : 0, sliding ? 15 : 9, dt)
  const preload = r.tuck
  const load = tuck && !coasting(r)
  // Pull the knees up quickly for landing. Keep the slower buildup on snow.
  const tuckRate = r.air && r.ride !== 'sled' ? 11 : 5
  r.tuck = approach(r.tuck, load && !brake ? 1 : 0, load ? tuckRate : 12, dt)
  r.settle = approach(r.settle, 0, 15, dt)
  r.settlePitch = approach(r.settlePitch, 0, 18, dt)
  if (r.rail) return grind(r, input, dt)
  if (r.slide) r.slide = Math.max(0, r.slide - 6 * dt)
  if (r.air) rotate(r, clear, spin, flip)
  const frame = r.course.world?.(r.x, r.s)
  const scale = frame?.scale ?? 1
  const before = r.speed
  const onSnow = !r.air
  if (onSnow) {
    carve(r, surface, brake, frame, load)
    r.course.approachStation?.(r, input)
    if (jump && before > 0) {
      // Already on a rising face, the legs add to the ramp impulse.
      // Limit the combined launch speed to keep the landing in reach.
      const hop = r.vy + (r.ride === 'sled' ? 3.35 : 4.93) + 1.65 * preload
      const big = r.course.stadium
      const stadium = big && abs(r.s - big.s) < 18 && abs(r.x - big.x) < big.radius
      const launch = stadium
        ? clamp(hop, r.speed * 0.33 + preload * 4.8, 13.5)
        : clamp(hop, r.speed * 0.21 + preload * 4.1, 9.6)
      r.vy = mix(Math.min(6.4, hop), launch, park ? lipTiming(r, true) : 0)
      r.air = dt
    }
  }
  const prev = r.s,
    prevX = r.x
  // Cross a survey bend along the compass heading the player chose.
  const direction = r.heading + (frame?.axis == null ? 0 : frame.bearing - frame.axis)
  const forward = r.speed * dt * (r.course.network ? cos(direction) : Math.max(0, cos(direction)))
  const side = r.speed * dt * sin(direction)
  const next = r.course.project?.(
    frame.e + forward * sin(frame.axis) + side * cos(frame.axis),
    frame.n + forward * cos(frame.axis) - side * sin(frame.axis),
    prev,
    prevX,
  )
  const ds = next ? Math.max(0, next.s - prev) : forward / scale
  // Only the fraction of this step before the line contributes to
  // displacement. Dividing the clipped drop by a full tick would produce
  // a false takeoff on the first frame of the braking run.
  const crossing = !r.finished && prev + ds >= finish
  const step = crossing && finish > prev ? (dt * (finish - prev)) / ds : dt
  r.s = crossing ? finish : prev + ds
  const mid = centre(r.s)
  const bend = frame ? r.course.yaw(r.s) - frame.bearing : 0
  const travel = next ? mix(r.x, next.x, step / dt) : r.x + r.speed * sin(r.heading - 0.5 * bend) * step
  const bound = width(r.s, Math.sign(travel - mid))
  r.x = clamp(travel, mid - bound, mid + bound)
  const contact = r.x !== travel
  if (contact && !r.air && !r.finished) {
    // Deep snow stops a rider pushing out of bounds. Never reflect the
    // board or rotate it onto the tangent. Let the player turn out.
    const side = Math.sign(travel - mid)
    const hit = clamp(abs(travel - r.x) / (r.speed * dt || 1))
    r.speed = Math.max(0, Math.min(before, r.speed) - dt * (13 + r.speed * (1.7 + 7 * hit)))
    if (before) r.impact = Math.max(r.impact, 0.55 * hit)
    r.blocked = side
    if (!before) {
      r.x = prevX
      r.s = prev
    }
  } else r.blocked = 0
  if (frame && r.s !== prev) {
    r.heading -= bend
    r.board -= bend
  }
  if (r.ride === 'sled') r.trackTravel += cos(stanceYaw(r)) * r.speed * step
  r.impact *= Math.exp(-7 * dt)
  if (r.course.rails?.length && !r.finished) {
    const hit = railContact(r, prev, r.y + (r.vy - gravity * step) * step)
    if (hit?.index) {
      // Hopping back onto the same deck resumes the original slide.
      // Only count distance in contact, and settle an aerial trick once.
      if (r.air && (!r.railMeters || hasRotation(r) || r.grabTime)) landed(r, brake, surface.bank)
      r.rail = hit.index
      r.y = hit.top
      r.air = r.slip = r.pressure = r.yawRate = 0
      r.lean *= 0.32
      r.impact = 0.32
      r.award = r.loss = null
      r.move = ''
      return
    }
    if (hit) {
      r.x = hit.edge
      if (r.stumble < 0.1) {
        stumble(r)
        r.collisions++
      }
      // The collision takes out the velocity normal to the rail.
      r.board += hit.yaw - r.heading
      r.heading = hit.yaw
    }
  }
  const ground = height(r.x, r.s),
    down = (ground - r.y) / step
  // Carry the velocity of the takeoff face over crests. Ignore tiny chatter.
  // Cap the launch velocity on steep banks. Following the surface
  // up a cliff can raise the board much faster than the rider travels.
  const rise = Math.min(r.vy, r.speed * 0.42, 9.6)
  const moving = !r.air && !contact && before > 0
  let takeoff = moving && rise - down > 1.65
  if (moving && r.course.crossesLip?.(r, prevX, prev)) {
    // At speed a marked crest carries the skier's momentum even in a tuck.
    r.vy = rise
    takeoff = true
  } else if (takeoff) {
    r.vy = rise
    const lip =
      park && r.course.jumps.find((j) => !j.roller && abs(r.s - j.s) < 0.4 && abs(r.x - j.x) < j.radius)
    if (lip)
      r.vy = lip.big
        ? clamp(r.vy, Math.min(9.8, r.speed * 0.41), 10.4)
        : clamp(r.vy, Math.min(4.35, r.speed * 0.218), 5.2)
    // Let the legs fold over the lip. Measure lift relative to the runout
    // so a downhill crest can be absorbed even when vy is already negative.
    if (r.tuck > 0) {
      const ahead = groundAhead(r, 8)
      const lift = r.vy - ((ahead - ground) / 8) * r.speed
      r.vy -= r.tuck * clamp(0.62 * lift, 0, 7)
      takeoff = r.vy - down > 1.65
    }
    // Keep an edge through bumps the legs can absorb. Check the snow
    // immediately ahead too, so a drop beyond a ramp can't launch us early.
    if (takeoff) takeoff = clearanceAhead(r, 0.2, step) > 0.45 && clearanceAhead(r, 0.05, step) > 0.1
  }
  if (r.air || takeoff) {
    r.air += step
    if (park && !r.finished) {
      if (onSnow) {
        if (r.move === r.award?.name || r.move === r.loss?.name) r.move = ''
        r.award = r.loss = null
      }
      // Keep the last scorable pose even if the rider rotates past the landing window.
      if (hasRotation(r) || r.grabTime) {
        const attempt = trickScore(r)
        if (attempt) r.atRisk = attempt.points
      }
    }
    r.board = approach(r.board, r.heading, 8, dt)
    r.yawRate = r.pressure = r.slip = 0
    r.lean = approach(r.lean, r.turn * 0.5, 6, dt)
    r.vy -= gravity * step
    r.y += r.vy * step
    if (r.y <= ground) {
      r.impact = clamp(r.air * 1.1) * (1 - 0.55 * r.tuck)
      landed(r, brake, surface.bank)
      r.air = 0
      r.vy = (ground - height(prevX, prev)) / step
    }
  } else r.vy = down
  if (!r.air) r.y = ground
}

// Keep moving after the line without advancing the race clock.
export function coast(r) {
  if (r.finished && (r.speed || r.air)) move(r, { brake: true })
}
