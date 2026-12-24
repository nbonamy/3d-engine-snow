import * as engine from '@nbonamy/3d'
import { Matrix4, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { upperArm, forearm, legSegment } from './rig.js'
import { clamp } from './run.js'

const suffix = (side) => (side < 0 ? 'L' : 'R')

// The bind pose stands at the pelvis, with both arms and legs pointing down.
// Each joint has a second bone at its pivot that follows half the bend. This
// gives the outside of a tightly folded sleeve or knee room to round the bend.
function joints(ride) {
  const hip = ride === 'skis' ? 0.098 : 0.101
  const bones = [
    { name: 'pelvis' },
    { name: 'chest', parent: 'pelvis' },
    { name: 'head', parent: 'chest', position: [0, 0.601, -0.055] },
  ]
  for (const side of [-1, 1]) {
    const s = suffix(side)
    bones.push(
      { name: 'thigh' + s, parent: 'pelvis', position: [side * hip, 0, 0] },
      { name: 'shin' + s, parent: 'thigh' + s, position: [0, -legSegment, 0] },
      { name: 'ankle' + s, parent: 'shin' + s, position: [0, -legSegment, 0] },
      { name: 'knee' + s, parent: 'thigh' + s, position: [0, -legSegment, 0] },
      { name: 'upperArm' + s, parent: 'chest', position: [side * 0.203, 0.387, 0] },
      { name: 'forearm' + s, parent: 'upperArm' + s, position: [0, -upperArm, 0] },
      { name: 'hand' + s, parent: 'forearm' + s, position: [0, -forearm, 0] },
      { name: 'elbow' + s, parent: 'upperArm' + s, position: [0, -upperArm, 0] },
    )
  }
  return bones
}

export function riderSkeleton(ride, { createRig, solveTwoBoneIK } = engine) {
  const rig = createRig(joints(ride))
  const { bone } = rig
  const pelvis = bone('pelvis'),
    chest = bone('chest'),
    head = bone('head')
  const rotation = new Quaternion()
  const pole = new Vector3()
  function place(hips, torso, gaze) {
    pelvis.position.setFromMatrixPosition(hips)
    pelvis.quaternion.setFromRotationMatrix(hips)
    rotation.setFromRotationMatrix(torso)
    chest.quaternion.copy(pelvis.quaternion).invert().multiply(rotation)
    head.quaternion.setFromRotationMatrix(gaze).premultiply(rotation.invert())
  }

  function solve(start, hinge, end, fold, origin, target, bend) {
    // Start from bind twist each frame, even when seeking a replay or restarting.
    start.quaternion.identity()
    hinge.quaternion.identity()
    solveTwoBoneIK(start, hinge, end, target, pole.addVectors(origin, bend))
    fold.quaternion.identity().slerp(hinge.quaternion, 0.5)
    target.setFromMatrixPosition(end.matrixWorld)
    return new Vector3().setFromMatrixPosition(hinge.matrixWorld)
  }
  function leg({ side, hip, ankle }, bend) {
    const s = suffix(side)
    return solve(bone('thigh' + s), bone('shin' + s), bone('ankle' + s), bone('knee' + s), hip, ankle, bend)
  }
  function arm(side, shoulder, hand, bend) {
    const s = suffix(side)
    return solve(
      bone('upperArm' + s),
      bone('forearm' + s),
      bone('hand' + s),
      bone('elbow' + s),
      shoulder,
      hand,
      bend,
    )
  }
  const up = new Vector3(0, 1, 0)
  const axis = new Vector3()
  function localUp(joint, frame) {
    rotation.setFromRotationMatrix(joint.parent.matrixWorld).invert()
    return axis.copy(up).transformDirection(frame).applyQuaternion(rotation)
  }
  function finish(body, matrix, grab) {
    for (const { side, ski, pole } of body.limbs) {
      const s = suffix(side)
      // The boot supports the cuff as the knee rolls inward. Preserve shin
      // twist so one snowboard binding can't wind the whole leg around.
      const ankle = bone('ankle' + s)
      const boot = localUp(ankle, ski || body.base)
      rotation.setFromUnitVectors(up, boot)
      ankle.quaternion.identity().rotateTowards(rotation, 0.54)

      // Relax the mitts towards the deck. A closed fist instead follows
      // the ski grip as the wrist flicks the pole forward to plant it.
      const hand = bone('hand' + s)
      const grip = localUp(hand, pole || body.base)
      if (pole) grip.multiplyScalar(-0.74 * grip.y).add(up)
      else grip.lerp(up, 0.78 - (side > 0 ? 0.23 * grab : 0))
      hand.quaternion.setFromUnitVectors(up, grip.normalize())
    }
    if (matrix) pelvis.applyMatrix4(matrix)
  }
  function hide() {
    pelvis.position.set(0, -400, 0)
  }
  const down = new Matrix4().makeRotationX(Math.PI)
  const patch = new Matrix4()
  const anchors = ['thigh', 'shin', 'upperArm', 'forearm']
  function clothing(side, put) {
    for (const [i, name] of anchors.entries())
      put(i, patch.multiplyMatrices(bone(name + suffix(side)).matrixWorld, down))
  }
  return { rig, place, leg, arm, finish, hide, clothing }
}

// Weight one uninterrupted trouser leg or sleeve. The top seam is sewn
// to the body and the fabric fans around the fold at the joint.
function limbWeights(side, leg) {
  const s = suffix(side)
  const anchor = leg ? 'pelvis' : 'chest'
  const upper = (leg ? 'thigh' : 'upperArm') + s
  const lower = (leg ? 'shin' : 'forearm') + s
  const end = (leg ? 'ankle' : 'hand') + s
  const fold = (leg ? 'knee' : 'elbow') + s
  const pivot = leg ? legSegment : upperArm
  const span = leg ? 0.145 : 0.112
  const cuff = leg ? 0.128 : 0.067
  const length = pivot + (leg ? legSegment : forearm)
  return (x, y) => {
    if (y < 0.085) {
      const t = clamp((0.085 - y) * 3.6)
      return { [upper]: 1 - t, [anchor]: t }
    }
    if (y > length - cuff) {
      const t = clamp((length - y) / cuff)
      return t ? { [lower]: t, [end]: 1 - t } : end
    }
    const distance = y - pivot
    const bone = distance < 0 ? upper : lower
    const t = Math.abs(distance) / span
    if (t >= 1) return bone
    return { [bone]: t, [fold]: 1 - t }
  }
}

export function bindSuit(rig, palette, { bib, coat, helmet, continuousLimb }) {
  const pieces = [],
    influences = []
  function piece(name, draw, weights, down = false) {
    const b = engine.createModelBuilder(64)
    draw(b, palette)
    const { geometry } = b.finish()
    const { position } = geometry.attributes
    for (let i = 0; i < position.count; i++)
      influences.push(weights ? weights(position.getX(i), position.getY(i), position.getZ(i)) : name)
    if (down) geometry.rotateX(Math.PI)
    pieces.push(geometry.applyMatrix4(rig.bone(name).matrixWorld))
  }
  piece('pelvis', bib)
  piece('chest', coat, (x, y, z) => {
    // Keep the pack on the chest while the jacket hem follows the hip belt.
    const t = clamp((0.235 - y) * 5) * clamp((0.19 - z) * 22)
    return t ? { pelvis: t, chest: 1 - t } : 'chest'
  })
  piece('head', helmet)
  for (const side of [-1, 1]) {
    const s = suffix(side)
    piece('thigh' + s, (b) => continuousLimb(b, true, side, palette), limbWeights(side, true), true)
    piece('upperArm' + s, (b) => continuousLimb(b, false, side, palette), limbWeights(side, false), true)
  }
  return rig.bind(mergeGeometries(pieces), (x, y, z, i) => influences[i])
}

// Reuse the bind vertices and indices. Replay time and joint matrices are local
// to the ghost, so seeking it never moves the player's model or its shadow.
export function replaySuit(mesh, rig) {
  const copy = new SkinnedMesh(mesh.geometry, null)
  copy.bind(rig.skeleton, new Matrix4())
  return copy
}
