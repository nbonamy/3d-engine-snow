import { BufferGeometry, Float32BufferAttribute, Matrix4 } from 'three'
import { ski, pole, snowmobile, sledSki, sledDrive } from './equipment.js'
import { snowboarder } from './snowboard.js'
import { skier } from './skier.js'
import { riderSkeleton, bindSuit, replaySuit } from './skeleton.js'
import { v, pose, hinge, segment, upperArm, forearm, legSegment } from './rig.js'
import { clamp, ridingYaw, ridingPitch } from './run.js'
import { skiBindings } from './cuts.js'
import { black, navy, white, trim, orange, blue, coat, bib, limb, jacketSnow, seatSnow, limbSnow } from './suit.js'
import { helmet } from './helmet.js'
import { boardBoot } from './boots.js'

const { sin, cos, abs } = Math

// Both faces, the thin edge and the graphics follow the same rocker.
// X and Z run from -1 to 1. Layer 0 is the base and 1 is the topsheet.
function deckPoint(x, z, layer) {
  const thickness = 0.011 - 0.005 * z ** 4
  return [
    x * (0.129 + 0.023 * z * z),
    -0.005 + 0.072 * z ** 12 + layer * thickness,
    z * (0.723 + 0.117 * Math.sqrt(1 - x * x)),
  ]
}

function deck(b, { shell, accent }) {
  for (const layer of [0, 1])
    b.patch(10, 36, (u, t) => deckPoint(2 * u - 1, 2 * t - 1, layer), layer ? black : accent)
  for (const side of [-1, 1]) {
    b.patch(36, 1, (u, t) => deckPoint(side, 2 * u - 1, t), trim)
    b.patch(10, 1, (u, t) => deckPoint(2 * u - 1, side, t), trim)
    b.group(0, 0.02, side * 0.286, side * 0.29 - Math.PI / 2, () => boardBoot(b, accent))
  }
  // Contrasting mountain chevrons on the base, visible in flips.
  for (const [z, len, m] of [
    [-0.48, 0.16, black],
    [-0.25, 0.04, white],
    [-0.11, 0.48, navy],
    [0.445, 0.065, shell],
  ]) {
    b.patch(
      8,
      10,
      (u, t) => {
        const x = u * 2 - 1
        const d = z + len * t - 0.11 * (1 - abs(x))
        return deckPoint(x * 0.994, d / 0.84, -0.13)
      },
      m,
    )
  }
  for (const [z, length, m] of [
    [0.635, 0.043, accent],
    [0.713, 0.026, white],
  ])
    b.patch(8, 2, (u, t) => deckPoint((2 * u - 1) * 0.63, z + length * t, 1.12), m)
}

// Pick points on the actual clothing and bindings in their local space.
// Small clusters adhere to that part through every grab, spin and landing.
function frost(b, key, patches) {
  const rand = b.random
  const buried = pose(v(0, -400, 0))
  const layers = Array.from({ length: 7 }, (_, i) => {
    const points = [],
      idx = []
    for (const [count, radius, sample] of patches) {
      for (let j = 0; j < count / 7; j++) {
        const [x, y, z] = sample(rand)
        const r = radius * (0.37 + rand() * 0.83)
        const n = points.length / 3
        points.push(
          x + r,
          y,
          z,
          x - r,
          y,
          z,
          x,
          y + r * 0.73,
          z,
          x,
          y - r * 0.87,
          z,
          x,
          y,
          z + r,
          x,
          y,
          z - r,
        )
        for (let l = 0; l < 4; l++) {
          const a = n + [0, 2, 1, 3][l],
            c = n + [2, 1, 3, 0][l]
          idx.push(a, c, n + 4, c, a, n + 5)
        }
      }
    }
    const layer = {}
    b.movable(layer, () => {
      const mesh = new BufferGeometry()
      mesh.setAttribute('position', new Float32BufferAttribute(points, 3))
      mesh.setIndex(idx)
      b.emit(mesh, [0.64, 0.77, 0.89, 8])
    })
    return { key: layer, threshold: 0.03 + i * 0.11, visible: true }
  })
  return (put, matrix, snow) => {
    if (key) put(key, matrix)
    for (const layer of layers) {
      const visible = snow > layer.threshold
      if (visible || layer.visible) put(layer.key, visible ? matrix : buried)
      layer.visible = visible
    }
  }
}

export function rider(b, ride = 'board', rival = false) {
  const palette = rival ? blue : orange
  const parts = []
  const buried = pose(v(0, -400, 0))
  let hidden = false
  const skis = ride === 'skis',
    sled = ride === 'sled'
  const stance = sled ? null : skis ? skier : snowboarder
  const bindings = skis && skiBindings(b, Number(rival))
  const skinned = stance && !!b.skinned
  const makePose = () => {
    const skeleton = skinned ? riderSkeleton(ride) : undefined
    return { draw: stance?.(skeleton), skeleton }
  }
  const live = makePose()
  let replay
  const skin = live.skeleton && bindSuit(live.skeleton.rig, palette, { bib, coat, helmet, continuousLimb: limb })
  if (skin) b.skinned(skin)
  const part = (fn, patches = [], worn = false) => {
    const key = fn && {}
    if (key) b.movable(key, () => fn(b, palette))
    const move = patches.length ? frost(b, key, patches) : key && ((put, matrix) => put(key, matrix))
    if (move) parts.push(move)
    return { key, move, worn }
  }
  // The skinned suit is one mesh. Its accumulating snow still uses local patches.
  const wear = (fn, patches) => part(skin ? null : fn, patches, true)
  const board = skis
      ? null
      : sled
        ? part(snowmobile, [
            [130, 0.013, (rand) => [(rand() - 0.5) * 0.345, 0.683, 0.686 + rand() * 0.298]],
            [75, 0.012, (rand) => [(rand() - 0.5) * 0.367, 0.526, 1.073 + rand() * 0.087]],
            [68, 0.009, (rand) => [(rand() - 0.5) * 0.332, 0.464, 1.344 + 0.013 * rand()]],
          ])
        : part(deck, [
            [190, 0.013, (rand) => deckPoint((rand() - 0.5) * 1.8, (rand() - 0.5) * 1.6, 1 + 0.32 * rand())],
            [
              140,
              0.014,
              (rand) => [
                (rand() - 0.5) * 0.24,
                0.14 + rand() * 0.02,
                (rand() > 0.5 ? 1 : -1) * 0.29 + rand() * 0.075,
              ],
            ],
          ]),
    jacket = wear(coat, jacketSnow),
    seat = wear(bib, seatSnow),
    head = wear(helmet)
  const drive = sled && sledDrive(part)
  const limbs = [-1, 1].map((side) => ({
    side,
    runner: skis ? part(() => ski(b, side)) : sled ? part(sledSki) : null,
    pole: skis ? part(pole, [], true) : null,
    parts: [0, 1, 2, 3].map((i) =>
      // Keep the snowmobile rider's gloves and forearms on the grips.
      (sled && i === 3 ? part : wear)(
        () => limb(b, i < 2, side, palette, i % 2 === 0),
        limbSnow[i],
      ),
    ),
  }))
  function animate(scene, r, t) {
    if (!r) {
      if (bindings) bindings.time = undefined
      if (!hidden) {
        live.skeleton?.hide()
        for (const move of parts) move(scene.model.updateTransform, buried, 0)
      }
      hidden = true
      return
    }
    hidden = false
    // Keep solving the stance for tracks, the contact shadow and the next
    // chase frame. Hide loose poles and any equipment flipping through the eye.
    const first = !rival && r.firstPerson
    const flipping = first && abs(ridingPitch(r)) > 0.0001
    const body = position(
      r,
      t,
      live,
      ({ move, worn }, matrix) => {
        if (flipping || (first && worn)) move?.(scene.model.updateTransform, buried, 0)
        else move?.(scene.model.updateTransform, matrix, r.snow)
      },
      rival ? null : scene.uniforms.groundTransform.value,
    )
    if (first) live.skeleton?.hide()
    if (bindings) {
      bindings.time = r.time
      bindings.left = body.limbs[0].ski
      bindings.right = body.limbs[1].ski
    }
    return body?.spread
  }
  function ghostParts(r) {
    // Share geometry, never spring state, pole timing or the player's shadow.
    // The snowmobile reuses a single matrix for its individual tread pieces.
    if (!replay) {
      replay = makePose()
      if (skin) replay.mesh = replaySuit(skin, replay.skeleton.rig)
    }
    const copies = replay.mesh ? [{ mesh: replay.mesh }] : []
    position(r, r.time, replay, ({ key }, matrix) => {
      if (key) copies.push({ item: key, matrix: matrix.clone() })
    })
    return copies
  }
  return { animate, ghostParts }

  function position(r, t, { draw, skeleton }, write, shadow) {
    const { height } = r.course
    const { x, s, y, turn, heading, air, impact } = r
    // Rotate the entire articulated pose around the rider's centre
    // of mass about the transverse axis of flight, even during a spin.
    const somersault = ridingPitch(r)
    const flip =
      abs(somersault) > 0.0001 &&
      new Matrix4()
        .makeTranslation(x, y + 0.69, -s)
        .multiply(new Matrix4().makeRotationY(-heading))
        .multiply(new Matrix4().makeRotationX(somersault))
        .multiply(new Matrix4().makeRotationY(heading))
        .multiply(new Matrix4().makeTranslation(-x, -y - 0.69, s))
    const put = (part, matrix) => write(part, flip ? matrix.clone().premultiply(flip) : matrix)
    if (draw) {
      const body = draw(r, t)
      if (board) put(board, body.base)
      shadow?.copy(body.ground)
      put(seat, body.pelvis)
      put(jacket, body.torso)
      put(head, body.head)
      for (const [i, l] of body.limbs.entries()) {
        const { parts, runner, pole } = limbs[i]
        if (skis) {
          put(runner, l.ski)
          put(pole, l.pole)
        }
        if (skeleton) {
          if (skeleton === live.skeleton)
            skeleton.clothing(l.side, (index, matrix) => put(parts[index], matrix))
        } else {
          put(parts[0], segment(l.hip, l.knee))
          put(parts[1], segment(l.knee, l.ankle))
          put(parts[2], segment(l.shoulder, l.elbow))
          put(parts[3], segment(l.elbow, l.hand))
        }
      }
      skeleton?.finish(body, flip, r.grab)
      return body
    }
    const fly = clamp(air * 4) * clamp((y - height(x, s)) * 2)
    const rotation = ridingYaw(r)
    // The snowmobile steers at the front skis, with the rider seated
    // on the chassis and hands on the grips unless doing a no-hander.
    const facing = cos(rotation)
    const lookBack = (1 - facing) * 0.5 * (1 - fly)
    const lean = r.lean * facing * (1 - 0.45 * fly) + 0.059 * sin(t * 2.35)
    const yaw = rotation - (heading + (r.board - heading) * (0.25 + 0.4 * r.drift))
    const slope =
      height(x - 0.5 * sin(yaw), s + 0.5 * cos(yaw)) - height(x + 0.5 * sin(yaw), s - 0.5 * cos(yaw))
    const pitch = Math.atan(slope) * (1 - fly) + fly * facing * clamp(r.vy * 0.035, -0.4, 0.31)
    const crossSlope =
      height(x + 0.5 * cos(yaw), s + 0.5 * sin(yaw)) - height(x - 0.5 * cos(yaw), s - 0.5 * sin(yaw))
    const roll = Math.atan(crossSlope) * (1 - fly) - 0.14 * lean
    const base = pose(v(x, y + 0.012 + abs(sin(roll)) * 0.115, -s), pitch, yaw, roll)
    put(board, base)
    drive(put, base, r, t)
    shadow?.copy(pose(v(x, height(x, s), -s), Math.atan(slope), yaw))
    const flex =
      0.06 * r.stumble +
      0.046 * abs(lean) +
      0.056 * r.pressure +
      0.07 * r.drift +
      0.162 * fly +
      0.177 * r.tuck * (1 - fly) +
      0.103 * r.grab +
      0.123 * impact +
      0.023 * sin(t * 4) +
      0.015 * sin(s * 0.82)
    const root = pose(v(x, y, -s), 0, yaw)
    const local = (x, y, z) => v(x, y, z).applyMatrix4(root)
    const hip = v(0.15 * lean, 0.864 - 0.041 * r.tuck - 0.046 * impact + 0.08 * fly, 0.18).applyMatrix4(base)
    const torso = pose(
      hip,
      -0.36 - flex * 0.59 - 0.13 * r.tuck,
      yaw + lean * 0.12 - lookBack * 0.26,
      -lean * 0.39,
    )
    put(seat, torso)
    put(jacket, torso)
    put(
      head,
      pose(
        v(0, 0.601, -0.055).applyMatrix4(torso),
        -0.092,
        yaw - 0.18 * turn - lookBack * 1.34,
        -lean * 0.19,
      ),
    )
    for (const { side: k, parts, runner } of limbs) {
      put(runner, base.clone().multiply(pose(v(k * 0.475, 0, -0.82), 0, -turn * 0.37 * facing)))
      const ankle = v(k * 0.284, 0.517, 0.049).applyMatrix4(base)
      const socket = hip.clone().add(local(k * 0.097, 0, 0).sub(local(0, 0, 0)))
      const kneeDirection = local(k * 0.42 + lean * 0.23, 0, -1).sub(local(0, 0, 0))
      const knee = hinge(socket, ankle, kneeDirection, legSegment, legSegment)
      put(parts[0], segment(socket, knee))
      put(parts[1], segment(knee, ankle))
      const shoulder = v(k * 0.203, 0.387, 0).applyMatrix4(torso)
      const hand = v(k * 0.338, 1.04, -0.31).applyMatrix4(base)
      hand.lerp(local(k * 0.81, 1.48, -0.17), r.grab)
      const elbow = hinge(shoulder, hand, local(k, -0.55, 0.62).sub(local(0, 0, 0)), upperArm, forearm)
      put(parts[2], segment(shoulder, elbow))
      put(parts[3], segment(elbow, hand))
    }
  }
}
