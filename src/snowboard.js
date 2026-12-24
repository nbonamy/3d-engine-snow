import { clamp } from './run.js'
import { edgeMotion, fitLegs, pose, v, rigidJoints } from './rig.js'

const { abs, sin, max } = Math

// The bindings stay fixed on one deck. Positive local X is the toe edge,
// even after a switch landing changes which shoulder leads.
export function snowboarder(joints = rigidJoints) {
  const motion = edgeMotion()
  let clasp = 0
  return (r, t) => {
    const { x, y, s, drift, braking } = r
    const {
      reset,
      delta,
      edge,
      shift,
      chest,
      turn,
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
      counter,
    } = motion(r, t)
    const forward = 1 - 2 * switchSide
    const slide = r.slide || 0
    const grab = r.grab * flight
    const lean = shift * (1 - flight)
    const heel = max(-lean, 0)
    const toe = max(lean, 0)
    const roll = -edge * (0.44 + 0.26 * load) * (1 - 0.32 * drift) * (1 - flight) + 0.52 * grab
    const base = pose(v(x, y + 0.012 + abs(sin(roll)) * 0.13, -s), pitch, yaw, cross + roll)
    // Let the knees fold deeper on the run-in. A loaded edge or landing
    // already compresses the legs, and grabs keep their own reach.
    const tuckDepth = 0.219 + 0.085 * (1 - flight) * (1 - 0.75 * shock) * (1 - 0.7 * load)
    // Let the legs develop pressure through the turn. On the heel edge
    // sit behind the heels. On toes drive the shins through the boots.
    const flex =
      0.84 * compression +
      0.047 * heel +
      0.04 * drift +
      0.063 * braking +
      tuckDepth * tuckIn +
      0.154 * shock +
      0.154 * airPull +
      0.195 * grab +
      0.063 * r.stumble
    const hipHeight = 0.907 - flex
    const bias = lean * (0.335 + 0.054 * load) * (1 - 0.42 * tuckIn)
    const center = stance(
      -0.096 + bias - 0.053 * tuckIn - 0.07 * heel - 0.073 * braking,
      hipHeight,
      forward * (0.029 - 0.095 * load + 0.054 * drift + 0.11 * grab),
    )
    // As the nose drops, carry the hips downhill with it. Otherwise
    // the front leg locks straight while the rear stays folded.
    const above = v(0, hipHeight, 0).applyMatrix4(surface)
    const offset = above.sub(center).dot(back)
    center.addScaledVector(back, offset * 0.76 * (1 - flight))
    const hips = pose(
      v(),
      -0.16 - 0.15 * heel - 0.14 * tuckIn,
      yaw - Math.PI / 2 + forward * (0.23 + 0.085 * load) + counter * 0.22,
      -pitch * 1.12 * (1 - flight) + forward * (0.024 - 0.09 * load) - 0.24 * grab,
    )
    const limbs = [-1, 1].map((side) => ({
      side,
      hip: v(side * 0.101, 0, 0).applyMatrix4(hips),
      ankle: v(-0.042, 0.177, side * 0.286).applyMatrix4(base),
    }))
    fitLegs(center, limbs, lean)
    const pelvis = hips.setPosition(center)

    // Keep looking through the turn while the legs and board sweep past.
    const torso = pose(
      center,
      -0.289 - 0.42 * compression - 0.154 * heel + 0.076 * toe - 0.52 * tuckIn - 0.19 * shock - 0.38 * grab,
      yaw -
        Math.PI / 2 +
        forward * (0.824 - 0.16 * heel + 0.087 * toe - 0.17 * flight - 0.73 * slide) +
        counter * 0.52,
      -forward * (0.111 + chest * 0.4 + 0.071 * drift) - 0.72 * grab - 0.6 * pitch * tuckIn * (1 - flight),
    )
    const head = pose(
      v(0, 0.601, -0.055).applyMatrix4(torso),
      -0.074 - 0.13 * tuckIn - 0.19 * grab + 0.24 * pitch * forward,
      yaw - Math.PI / 2 + forward * (1.412 - 0.16 * turn - 1.41 * slide) + counter * 0.79,
      -forward * chest * 0.146 - 0.29 * grab,
    )

    joints.place?.(pelvis, torso, head)
    const rotating = clamp(abs(r.spinRate) + abs(r.flipRate))
    const reach = 0.17 + 0.19 * load + 0.26 * flight - 0.246 * rotating
    const target = clamp(1.2 * tuckIn) * (1 - flight)
    const sweep = 3.2 * delta
    clasp = reset ? target : clamp(target, clasp - sweep, clasp + sweep)
    for (const limb of limbs) {
      const k = limb.side
      const leading = -k * forward
      limb.hip.add(center)
      const kneeAxis = v(
        1,
        0,
        k * (0.4 + 0.11 * heel) - forward * (0.22 * load + 0.135 * drift),
      ).transformDirection(surface)
      limb.knee = joints.leg(limb, kneeAxis)
      const shoulder = v(k * 0.203, 0.387, 0).applyMatrix4(torso)
      // Let the lead hand reach towards the exit, with the back arm
      // balancing the carve. Bring both arms in as a spin accelerates.
      const hand = shoulder
        .clone()
        .addScaledVector(right, 0.06 - leading * reach + 0.059 * turn)
        .addScaledVector(back, k * (0.16 + 0.1 * load + 0.155 * flight) - forward * 0.111)
      hand.y += -0.48 + 0.12 * load + leading * chest * 0.18 + 0.275 * flight
      if (balance)
        hand.lerp(
          v(k * 0.736, 0.32 + k * (0.12 * shift + 0.067 * sin(t * 5)), -0.12).applyMatrix4(torso),
          balance,
        )
      const bend = back
        .clone()
        .multiplyScalar(k * 0.82 + forward * 0.42)
        .addScaledVector(right, -0.53 - leading * 0.29)
        .setY(-0.81)
      // On a hard heel edge the back knee rises under the trailing arm.
      if (leading < 0 && heel) bend.lerp(v(k, 0, 1).transformDirection(torso), -leading * heel * 0.63)
      if (clasp) {
        // Sweep out around the jacket before the gloves meet at the small
        // of the back. Both hands follow the chest as the shoulders turn.
        const arc = v(
          k * (0.62 + 0.2 * load + 0.28 * abs(pitch)),
          -0.1 + 0.085 * load + 0.15 * toe * abs(pitch),
          0.37,
        ).applyMatrix4(torso)
        const grip = v(k * 0.055, 0.06 + 0.01 * k, 0.344).applyMatrix4(torso)
        hand.lerp(arc, clasp).lerp(arc.lerp(grip, clasp), clasp)
        bend.lerp(
          v(0, 0.28, 1.2)
            .lerp(v(k, -0.18, 0.4), clasp ** 2)
            .transformDirection(torso),
          1 - (1 - clasp) ** 3,
        )
      }
      if (k === 1) hand.lerp(v(0.13, 0.04, 0.16).applyMatrix4(base), grab)
      const elbow = joints.arm(k, shoulder, hand, bend)
      Object.assign(limb, { shoulder, elbow, hand })
    }
    return { pelvis, torso, head, limbs, ground, base }
  }
}
