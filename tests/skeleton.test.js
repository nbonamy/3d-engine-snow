import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { createModelBuilder } from '@nbonamy/3d'
import { rider } from '@nbonamy/3d-engine-snow/rider.js'
import { start, advance } from './fixtures.js'
import { canPop } from '@nbonamy/3d-engine-snow/run.js'
import { skier } from '@nbonamy/3d-engine-snow/skier.js'
import { snowboarder } from '@nbonamy/3d-engine-snow/snowboard.js'
import { riderSkeleton } from '@nbonamy/3d-engine-snow/skeleton.js'

function build(ride, multiplayer = false) {
  const b = createModelBuilder(64)
  const skins = []
  const register = b.skinned
  b.skinned = (mesh, ...args) => {
    skins.push(mesh)
    register(mesh, ...args)
  }
  const player = rider(b, ride)
  const opponent = multiplayer && rider(b, ride, true)
  const model = b.finish()
  const scene = { model, uniforms: { groundTransform: { value: new Matrix4() } } }
  return { player, opponent, scene, skins }
}

for (const ride of ['board', 'skis']) {
  test(ride + ' cloth bends across each knee and elbow in the engine skin', () => {
    const { skins, scene, player } = build(ride)
    assert.equal(skins.length, 1)
    const [mesh] = skins
    const { skinIndex, skinWeight, pigment } = mesh.geometry.attributes
    const blends = new Set()
    for (let i = 0; i < skinIndex.count; i++) {
      if (!skinWeight.getY(i)) continue
      for (let j = 0; j < 4; j++) {
        if (skinWeight.getComponent(i, j) > 0)
          blends.add(mesh.skeleton.bones[skinIndex.getComponent(i, j)].name)
      }
    }
    for (const side of ['L', 'R'])
      for (const name of ['thigh', 'shin', 'knee', 'ankle', 'upperArm', 'forearm', 'elbow', 'hand'])
        assert.ok(blends.has(name + side), name + side)
    assert.ok(blends.has('chest') && blends.has('pelvis'))
    assert.ok(pigment.count === skinWeight.count)
    const { skinning } = scene.model
    const r = start('freeride', ride)
    player.animate(scene, r, 0)
    skinning.update()
    const before = skinning.version
    const rest = mesh.geometry.attributes.position.array.slice()
    Object.assign(r, { tuck: 1, time: 0.6 })
    player.animate(scene, r, r.time)
    skinning.update()
    assert.ok(skinning.version > before)
    assert.deepEqual(mesh.geometry.attributes.position.array, rest)
    assert.ok(skinning.uniforms.skinMatrices.value.image.data.every(Number.isFinite))
  })

  test(
    ride + ' IK preserves the stance through tucks, jumps, grabs, landings and switch',
    () => {
      const make = ride === 'skis' ? skier : snowboarder
      const skeleton = riderSkeleton(ride)
      const draw = make(skeleton)
      const reference = make()
      for (const backwards of [false, true]) {
        const r = start('freestyle', ride)
        r.backwards = backwards
        let grabbed = false
        while (r.time < 8) {
          advance(r, {
            turn: r.s > 100 ? Math.sin(r.time * 5) : 0,
            tuck: r.s > 40 && r.s < 52,
            jump: r.s >= 52 && r.s < 55 && canPop(r),
            spin: r.air && r.spin < 0.47 ? 1 : 0,
            grab: r.air > 0.25 && r.air < 0.89,
          })
          grabbed ||= r.grab > 0.94
          const target = reference(r, r.time)
          const body = draw(r, r.time)
          for (const [i, limb] of body.limbs.entries()) {
            for (const key of ['knee', 'ankle', 'elbow', 'hand'])
              assert.ok(limb[key].distanceTo(target.limbs[i][key]) < 0.0001, key + ' at ' + r.time)
          }
        }
        assert.ok(grabbed)
      }
    },
  )

  test(
    ride + ' elbows stay on the same side of the reach during tuck transitions',
    () => {
      for (const backwards of [true, false]) {
        const skeleton = riderSkeleton(ride)
        const draw = (ride === 'skis' ? skier : snowboarder)(skeleton)
        const r = start('freestyle', ride)
        r.backwards = backwards
        const arms = ['forearmL', 'forearmR'].map((name) => skeleton.rig.bone(name).quaternion)
        const last = arms.map((q) => q.clone())
        for (let i = 0; i < 1200; i++) {
          advance(r, { turn: Math.sin(r.time * 2), drift: i % 240 >= 180, tuck: i % 180 < 72 })
          draw(r, r.time)
          for (const [j, q] of arms.entries()) {
            if (i) assert.ok(q.angleTo(last[j]) < 0.63, 'elbow flipped at ' + r.time)
            last[j].copy(q)
          }
        }
      }
    },
  )

  test(
    ride + ' live and replay joints stay attached to their own gear in a flip',
    () => {
      const { skins, scene, player } = build(ride)
      const r = start('freestyle', ride)
      r.s = 422
      r.x = r.course.centre(r.s)
      Object.assign(r, {
        air: 0.5,
        time: 23,
        y: r.course.height(r.x, r.s) + 3,
        spin: 0.37,
        flip: -0.31,
        grab: 0.78,
      })
      player.animate(scene, r, r.time)
      scene.model.skinning.update()
      const [{ mesh }, ...gear] = player.ghostParts(r)
      assert.equal(mesh.geometry, skins[0].geometry)
      assert.notEqual(mesh.skeleton, skins[0].skeleton)
      for (const actor of [mesh, skins[0]]) {
        for (const [index, side] of ['L', 'R'].entries()) {
          const joint = (name) => actor.skeleton.getBoneByName(name + side).getWorldPosition(new Vector3())
          const boot =
            ride === 'skis'
              ? new Vector3(0, 0.202, 0.015).applyMatrix4(gear[2 * index].matrix)
              : new Vector3(-0.042, 0.177, (index ? 1 : -1) * 0.286).applyMatrix4(gear[0].matrix)
          assert.ok(joint('ankle').distanceTo(boot) < 0.0001)
          if (ride === 'skis') {
            const grip = new Vector3().setFromMatrixPosition(gear[2 * index + 1].matrix)
            assert.ok(joint('hand').distanceTo(grip) < 0.0001)
          }
        }
      }
    },
  )

  test(
    ride + ' the blue opponent can leave and return without moving the orange rider',
    () => {
      const { skins, player, opponent, scene } = build(ride, true)
      const r = start('freeride', ride)
      const [orange, blue] = skins
      assert.notEqual(orange.skeleton, blue.skeleton)
      function shell(mesh) {
        const { pigment } = mesh.geometry.attributes
        for (let i = 0; i < pigment.count; i++)
          if (pigment.getW(i) === 26 && (pigment.getX(i) > 2 || pigment.getZ(i) > 2))
            return pigment.getX(i) > pigment.getZ(i) ? 'orange' : 'blue'
      }
      assert.equal(shell(orange), 'orange')
      assert.equal(shell(blue), 'blue')
      player.animate(scene, r, 0)
      scene.model.skinning.update()
      const playerPose = orange.skeleton.bones.map((b) => b.matrixWorld.clone())
      const shadow = scene.uniforms.groundTransform.value.clone()
      const rival = { ...r, x: r.x + 3, tuck: 1, time: 0.5 }
      const pelvis = blue.skeleton.getBoneByName('pelvis')
      for (const other of [rival, null, rival]) {
        opponent.animate(scene, other, 0.5)
        scene.model.skinning.update()
        assert.equal(pelvis.position.y < -100, !other)
        if (other) assert.ok(Math.abs(pelvis.position.x - other.x) < 0.5)
        assert.deepEqual(scene.uniforms.groundTransform.value, shadow)
        assert.deepEqual(
          orange.skeleton.bones.map((b) => b.matrixWorld),
          playerPose,
        )
      }
    },
  )
}
