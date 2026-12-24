import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { clamp, approach, mix, ridingYaw } from './run.js'
import { slideYaw } from './rails.js'

const { abs, cos, sin, atan, min, max, sqrt } = Math

export const upperArm = 0.333,
  forearm = 0.307,
  legSegment = 0.407

export const v = (...p) => new Vector3(...p)
export function pose(p, pitch = 0, yaw = 0, roll = 0) {
  return new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw, roll, 'YXZ')).setPosition(p)
}

export function segment(a, b, axis = 1) {
  const q = new Quaternion().setFromUnitVectors(v(0, axis, 0), b.clone().sub(a).normalize())
  return new Matrix4().makeRotationFromQuaternion(q).setPosition(a)
}

// Intersect the two joint spheres and pick the point in the bend direction.
// Move an out-of-reach target back to the end of the chain.
export function hinge(a, b, bend, near, far) {
  const axis = b.clone().sub(a)
  const d = Math.min(near + far, Math.max(Math.abs(near - far) + 0.001, axis.length()))
  axis.normalize()
  b.copy(a).addScaledVector(axis, d)
  const along = (d * d + near * near - far * far) / (2 * d)
  bend.projectOnPlane(axis).normalize()
  return a
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, near * near - along * along)))
}

// Rigid equipment and engines without skinning use the same reach targets.
export const rigidJoints = {
  leg: ({ hip, ankle }, bend) => hinge(hip, ankle, bend, legSegment, legSegment),
  arm: (side, shoulder, hand, bend) => hinge(shoulder, hand, bend, upperArm, forearm),
}

// Independent of physics. The feet roll first, the hips move across the
// equipment and the chest follows more slowly. Keep vertical momentum
// through the edge change with a critically damped spring.
export function edgeMotion() {
  let compression = 0,
    velocity = 0
  let last = -1,
    edge = 0,
    shift = 0,
    load = 0,
    chest = 0,
    shock = 0,
    lastRun = 0
  return (r, t) => {
    const {
      x,
      y,
      s,
      heading,
      braking,
      impact,
      tuck,
      course: { height },
    } = r
    const reset = last < 0 || t < last || r.time < lastRun || !r.time
    const delta = reset ? 0 : clamp(t - last, 0, 0.1)
    last = t
    lastRun = r.time
    if (reset) {
      compression = velocity = 0
      edge = shift = load = chest = shock = 0
    }
    const speed = clamp(r.speed / 19)
    const rotation = ridingYaw(r)
    const facing = cos(rotation - slideYaw(r))
    const snow = height(x, s)
    const flight = clamp(r.air * 4.5) * clamp((y - snow) / max(0.72, -r.vy * 0.14))
    const switchSide = (1 - facing) * 0.5 * (1 - flight)
    const pivot = r.pivot ? sin(Math.PI * r.pivot) : 0
    const turn = r.turn * facing
    const pressure = max(r.pressure, 0.72 * pivot) * (0.48 + 0.52 * speed)
    const lean = r.lean * facing
    const intensity = (0.44 + 0.56 * speed) * (1 - 0.69 * flight)
    const intent = clamp(0.65 * lean + 0.35 * turn, -1, 1) * intensity
    edge = approach(edge, intent, 27, delta)
    // Let quick ski corrections happen under the body. Move the hips
    // across only as lateral force builds, independently of the key press.
    shift =
      r.ride === 'skis'
        ? approach(shift, lean * (0.36 + 0.64 * abs(lean)) * intensity, 10, delta)
        : approach(shift, intent, 13, delta)
    load = approach(load, pressure, pressure > load ? 10 : 7, delta)
    chest = approach(chest, shift, 7, delta)
    shock = approach(shock, impact, impact > shock ? 34 : 9, delta)
    const yaw = rotation - r.board + braking * 0.67
    const right = v(cos(yaw), 0, -sin(yaw)),
      back = v(sin(yaw), 0, cos(yaw))
    const local = (u, h, d) =>
      v(x, y + h, -s)
        .addScaledVector(right, u)
        .addScaledVector(back, d)
    // On a rail even the uphill ski must follow the slope of the tube,
    // independently of the shape of the snow a couple of metres below.
    const groundAt = r.rail
      ? (u, d) => y + ((u * sin(yaw + heading) - d * cos(yaw + heading)) * r.vy) / max(1, r.speed)
      : (u, d) => height(x + u * right.x + d * back.x, s - u * right.z - d * back.z)
    const slope = atan(groundAt(0, -0.5) - groundAt(0, 0.5))
    const bank = atan((groundAt(0.5, 0) - groundAt(-0.5, 0)) * cos(slope))
    const ground = pose(v(x, snow, -s), slope, yaw)
    const pitch = mix(slope, facing * clamp(r.vy * 0.031, -0.38, 0.29), flight)
    const cross = bank * (1 - flight)
    const surface = pose(v(x, y, -s), pitch, yaw, cross)
    const normal = v(0, 1, 0).transformDirection(surface)
    // On steeper traverses stand farther out from the bank, keeping the
    // folded leg clear while the torso stays upright under gravity.
    const incline = clamp((0.94 - normal.y) * 2.8) * (1 - flight)
    const stance = (u, h, d, follow = 0) =>
      local(u, h, d).lerp(v(u, h, d).applyMatrix4(surface), mix(incline, 1, follow))
    const airPull = flight * clamp((y - snow) / 2.4)
    const balance = r.rail ? 1 : r.slide || 0
    const tuckIn = tuck * (1 - 0.5 * flight) * (1 - balance * 0.7)
    // Lead a flat switch with the shoulders and soften the knees as the
    // equipment slides sideways. Let the spring absorb the edge catch.
    const windup = 0.48 * facing * pivot
    const counter = (r.board - heading) * (0.8 - 0.55 * flight) - braking * 0.62 + windup
    // A loaded edge compresses the legs. Let them push up as steering
    // releases, before the hips cross over to the opposite side.
    const release = clamp(2.4 * shift * (shift - turn))
    const bite = clamp(0.17 * abs(shift) + shift * turn)
    const target =
      ((0.3 * bite - 0.14 * release) * load + 0.125 * pivot + 0.15 * balance) *
      (1 - 0.64 * tuckIn) *
      (1 - flight)
    if (delta > 0) {
      const rate = 25,
        decay = Math.exp(-rate * delta)
      const offset = compression - target
      const response = velocity + rate * offset
      compression = target + (offset + response * delta) * decay
      velocity = (velocity - rate * response * delta) * decay
    }
    return {
      reset,
      delta,
      speed,
      turn,
      edge,
      shift,
      chest,
      shock,
      load,
      compression,
      flight,
      balance,
      switchSide,
      airPull,
      tuckIn,
      yaw,
      pitch,
      cross,
      right,
      back,
      local,
      stance,
      ground,
      surface,
      normal,
      counter,
    }
  }
}

export function fitLegs(center, limbs, shift) {
  // The longer outside leg limits how far the hips can rise. Keep a
  // little flex in that knee, even on a sidehill or during a skid.
  for (const { hip, ankle } of limbs) {
    const offset = center.clone().add(hip).sub(ankle)
    offset.y = 0
    const reach = 2 * legSegment - 0.005 - 0.033 * shift ** 2
    const lateral = offset.length()
    if (lateral > reach - 0.025) center.addScaledVector(offset, (reach - 0.025) / lateral - 1)
    center.y = min(center.y, ankle.y - hip.y + sqrt(max(0, reach ** 2 - min(lateral, reach - 0.025) ** 2)))
  }
}
