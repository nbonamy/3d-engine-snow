import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { createModelBuilder } from '@nbonamy/3d'
import { practice as start } from './fixtures.js'
import { rider } from '@nbonamy/3d-engine-snow/rider.js'
import { followCamera } from '@nbonamy/3d-engine-snow/camera.js'

const flat = { height: () => 0 }

for (const ride of ['board', 'skis', 'sled']) {
  test(ride + ' first person keeps equipment, track spacing and contact shadow without the suit', () => {
    let suit
    const rig = rider({ ...createModelBuilder(64), skinned: mesh => { suit = mesh } }, ride)
    const transforms = new Map()
    const shadow = new Matrix4()
    const scene = {
      model: { updateTransform: (key, matrix) => transforms.set(key, matrix.clone()) },
      uniforms: { groundTransform: { value: shadow } },
      reset() {},
    }
    const visible = () => [...transforms.values()].filter(m => m.elements[13] > -100)
    const r = start('freeride', ride)
    r.snow = 1
    const follow = followCamera({ course: r.course, ride })
    const draw = mode => rig.animate(scene, follow.begin(scene, r, false, mode), 0)
    const spread = draw('follow')
    const full = visible()
    const ground = shadow.clone()
    const pelvis = suit?.skeleton.getBoneByName('pelvis')
    assert.equal(draw('first-person'), spread)
    assert.deepEqual(shadow, ground)
    assert.ok(visible().length > 0 && visible().length < full.length)
    if (pelvis) assert.ok(pelvis.position.y < -100)
    const copies = rig.ghostParts(r)
    assert.ok(copies.some(p => p.matrix?.elements[13] > -100))
    r.flip = 0.5
    draw('first-person')
    assert.equal(visible().length, 0)
    r.flip = 0
    draw('wide')
    assert.deepEqual(visible(), full)
    if (pelvis) assert.ok(pelvis.position.y > 0)
    assert.ok(!('firstPerson' in r))
  })

  test(ride + ' copies articulate without changing the player, live model or contact shadow', () => {
    const b = createModelBuilder(64)
    const rig = rider(b, ride)
    const model = b.finish()
    const shadow = new Matrix4()
    const scene = { model, uniforms: { groundTransform: { value: shadow } } }
    const player = start('freeride', ride)
    rig.animate(scene, player, 0)
    model.skinning?.update()
    const palette = model.skinning?.version
    const version = model.geometry.attributes.position.version
    const saved = shadow.clone()
    const g = { ...player, course: flat, x: 2, s: 8, y: 0, time: 0.5, trackTravel: 8 }
    const first = rig.ghostParts(g)
    const mesh = first[0].mesh
    const knee = mesh?.skeleton.getBoneByName('shinL')
    const straight = knee?.quaternion.clone()
    const next = rig.ghostParts({ ...g, turn: 1, lean: 0.6, tuck: 1, pressure: 1, time: 0.6 })
    if (model.skinning) {
      assert.equal(first.length, ride === 'skis' ? 5 : 2)
      assert.equal(mesh, next[0].mesh)
      assert.ok(mesh.isSkinnedMesh && knee.quaternion.angleTo(straight) > 0.1)
      model.skinning.update()
      assert.equal(model.skinning.version, palette)
    } else assert.ok(first.length >= (ride === 'sled' ? 56 : ride === 'skis' ? 15 : 12))
    assert.ok(first.some(({ matrix }, i) => matrix && !matrix.equals(next[i].matrix)))
    assert.equal(new Set(first.map((p) => p.item ?? p.mesh)).size, first.length)
    for (const { item, matrix, mesh } of next) {
      if (mesh) continue
      assert.ok(matrix.elements.every(Number.isFinite))
      const [geometry] = model.copyParts(item)
      assert.ok(geometry.attributes.position.count > 0)
      geometry.dispose()
    }
    if (ride === 'sled') assert.ok(new Set(first.map((p) => p.matrix.elements[14])).size > 35)
    assert.equal(model.geometry.attributes.position.version, version)
    assert.deepEqual(shadow, saved)
    assert.deepEqual(player, start('freeride', ride))
  })
}
