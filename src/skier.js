import { clamp, mix, zone } from './run.js'
import { edgeMotion, fitLegs, forearm, pose, rigidJoints, segment, upperArm, v } from './rig.js'

const { abs, sin, cos, sqrt } = Math
const poleLength = 1.124
const swingTime = 0.46

// A wrist flick swings the basket across the slope. Project the pole onto
// the local snow plane so it can touch down without shortening the shaft.
function poleSwing(normal, back, out, plant, tuck, fly, clearance) {
  const swing = 0.32 + 1.86 * plant + 0.25 * fly
  const trail = back.multiplyScalar(cos(swing)).addScaledVector(out, sin(swing))
  trail.projectOnPlane(normal).normalize()
  const above = 0.135 * (1 - plant) + tuck * 0.31 + fly * 0.52
  const drop = clamp(clearance * normal.y - above, 0.14, poleLength)
  return trail.multiplyScalar(sqrt(poleLength ** 2 - drop ** 2)).addScaledVector(normal, -drop)
}

export function skier(joints = rigidJoints) {
  const motion = edgeMotion()
  let lead = 0,
    plantAt = -10
  return (r, t) => {
    const {
      y,
      heading,
      braking,
      tuck,
      drift,
      course: { height },
    } = r
    const {
      reset,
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
      stance,
      ground,
      surface,
      normal,
      counter,
    } = motion(r, t)
    if (reset) {
      lead = 0
      plantAt = -10
    }
    // Plant on a committed edge. Never cut the other pole's swing
    // short when the skier makes several corrections in quick succession.
    if (!r.air && t - plantAt >= swingTime && shift * turn > 0.26 && Math.sign(turn) !== lead) {
      lead = Math.sign(turn)
      plantAt = t
    }
    if (abs(turn) < 0.09 && t - plantAt > 0.57) lead = 0

    const grab = r.grab * flight
    // Keep the tuck in the skis' frame so steeper runs don't put the rider
    // in the back seat or raise both hands above the chin.
    const crouch = tuckIn * (1 - flight)
    // The knees have less room to rise and stagger beneath tucked elbows.
    const travel = 1 - 0.7 * crouch
    // Sweep the baskets back before drawing the elbows down and in.
    const fold = 1 - (1 - tuckIn) ** 2
    const sweep = 4 * tuckIn * (1 - tuckIn)
    const slide = r.slide || 0
    const hipsYaw = yaw + counter * 0.32 - 0.28 * switchSide - slide * 0.2
    const angulation = shift * (0.39 + 0.195 * load) * (1 - 0.31 * tuckIn)
    const spread = 0.17 + 0.105 * load * abs(shift) * travel + 0.04 * braking + 0.052 * flight - 0.04 * tuckIn
    const flex =
      (compression + 0.155 * shock) * travel +
      0.05 * drift +
      0.204 * tuckIn +
      0.12 * airPull +
      0.225 * grab +
      0.075 * r.stumble
    const center = stance(
      angulation * (1 - grab) - clamp(cross, -0.5, 0.5) * 0.16,
      0.94 - flex + 0.2 * Math.min(abs(cross), 0.32) * crouch,
      0.097 + flex * 0.29 + 0.04 * braking + 0.046 * crouch,
      crouch,
    )
    const hips = pose(
      v(),
      -0.21 - 0.28 * tuckIn + 0.55 * pitch * crouch,
      hipsYaw,
      -0.22 * shift - 0.31 * grab,
    )
    const limbs = [-1, 1].map((side) => {
      // Stagger the skis and draw the inside boot up under the hip.
      const offset = side * spread
      const lead = side * (shift * 0.148 * travel * (1 - grab) + grab * 0.112)
      const foot = v(offset, 0, -lead).applyMatrix4(surface)
      // For a mute grab the left ski comes up as the right shoulder
      // reaches across the body. Clear the snow before crossing the tips.
      foot.y += (0.06 - side * 0.115) * grab
      const sidecut = -edge * (0.5 + 0.32 * load) * (1 - 0.33 * drift) * (1 - side * edge * 0.22)
      const roll = cross + sidecut - 0.56 * grab + 0.06 * side * flight
      foot.y =
        mix(height(foot.x, -foot.z), foot.y, r.rail || r.railMeters ? 1 : flight) +
        0.014 +
        0.06 * abs(sin(roll - cross))
      const ski = pose(foot, pitch + side * (0.064 * flight + 0.21 * grab), yaw - side * grab * 0.24, roll)
      const ankle = v(0, 0.202, 0.015).applyMatrix4(ski)
      const hip = v(side * 0.098, 0, 0).applyMatrix4(hips)
      return { side, hip, ankle, ski }
    })
    fitLegs(center, limbs, shift)
    const pelvis = hips.setPosition(center)
    const torso = pose(
      center,
      -0.29 -
        (0.46 * compression + 0.18 * shock) * travel -
        0.065 * speed -
        0.57 * tuckIn -
        0.69 * grab +
        0.91 * pitch * crouch,
      yaw +
        (counter + shift * 0.16) * (1 - grab) -
        0.74 * switchSide * (1 - fold) * (1 - slide) +
        1.08 * grab -
        slide * 0.94,
      -0.14 * chest - 0.52 * grab - 0.07 * drift * shift,
    )
    const head = pose(
      v(0, 0.601, -0.055).applyMatrix4(torso),
      -0.077 - 0.135 * tuckIn + 0.32 * pitch,
      yaw + counter - 0.24 * edge - 1.95 * switchSide * (1 - slide) - slide * 1.49,
      -0.085 * chest - 0.3 * grab,
    )
    joints.place?.(pelvis, torso, head)
    for (const l of limbs) {
      const k = l.side
      l.hip.add(center)
      l.knee = joints.leg(l, v(k * 0.09 + edge * 0.15, 0, -1).transformDirection(surface))
      const inside = k * shift
      const plant = k === lead ? zone(t - plantAt, 0, swingTime, 0.2) * (1 - tuck) * (1 - flight) * speed : 0
      const out = right.clone().multiplyScalar(k)
      const shoulder = v(k * 0.203, 0.387, 0).applyMatrix4(torso)
      const hand = shoulder
        .clone()
        .addScaledVector(out, 0.117 + 0.125 * load + 0.135 * plant + 0.156 * flight)
        .addScaledVector(back, -0.221 + 0.12 * inside - 0.142 * plant + 0.09 * flight)
      hand.y += -0.408 - 0.088 * inside + 0.034 * plant + 0.266 * flight
      // The open grip clears the knee, then arcs under the chin.
      const mid = center.dot(out)
      const knee = l.knee.dot(out) - mid
      const open = Math.max(0.29, knee + 0.15)
      hand.addScaledVector(out, Math.max(0, mid + open - hand.dot(out)))
      const tucked = v(k * 0.092, 0.655, -0.396).applyMatrix4(torso)
      hand.lerp(tucked, tuckIn).addScaledVector(out, 0.125 * sweep)
      if (balance) hand.lerp(v(k * 0.717, 0.31 + k * 0.18 * shift, -0.13).applyMatrix4(torso), balance)
      // Leave some reach in reserve so the trailing elbow never locks in switch.
      if (switchSide)
        hand
          .sub(shoulder)
          .clampLength(0, upperArm + forearm - 0.05 * switchSide)
          .add(shoulder)
      if (k === 1) hand.lerp(v(0.02, 0.11, -0.19).applyMatrix4(limbs[0].ski), grab)
      // Bring the shoulder around first when riding switch. The elbow
      // then folds outside the pole and settles low beside the ribs.
      const bend = v(k * (0.52 + 0.1 * load + 1.55 * sweep), -0.1 - switchSide * (1 - tuckIn), -1)
      const elbow = joints.arm(
        k,
        shoulder,
        hand,
        back
          .clone()
          .multiplyScalar(0.78 + 0.85 * switchSide)
          .addScaledVector(out, 0.38 + 0.48 * load)
          .setY(-1)
          .normalize()
          .lerp(bend.transformDirection(torso), fold),
      )
      const tail = r.air ? back.clone() : v(-sin(heading), 0, cos(heading))
      const clearance = hand.y - mix(height(hand.x, -hand.z), y, Math.max(flight, balance))
      const shaft = poleSwing(normal, tail, out, plant, tuckIn, Math.max(flight, balance), clearance)
      shaft.addScaledVector(out, (1 - plant) * Math.max(0, 0.21 - shaft.dot(out)))
      // Both straight shafts pass under the arms, just wide enough at
      // the baskets to clear the hips when the inside knee comes up.
      const angle = 0.65 + 0.013 * load
      const trail = v(k * 0.18, -cos(angle), sin(angle)).transformDirection(torso)
      shaft.lerp(trail.multiplyScalar(poleLength), fold).addScaledVector(out, -0.21 * sweep)
      Object.assign(l, { shoulder, elbow, hand, pole: segment(hand, shaft.add(hand), -1) })
    }
    return { pelvis, torso, head, limbs, ground, spread }
  }
}
