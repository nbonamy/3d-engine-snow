import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { createModelBuilder } from '@nbonamy/3d'
import { practice as start } from './fixtures.js'
import { rider } from '@nbonamy/3d-engine-snow/rider.js'
import { ski } from '@nbonamy/3d-engine-snow/equipment.js'
import { followCamera } from '@nbonamy/3d-engine-snow/camera.js'
import { skiBoot, boardBoot } from '../src/boots.js'

const flat = { height: () => 0 }

// Include the bindings, snow buildup and rigid parts in each budget.
// The same model is drawn again for the opponent in multiplayer.
const budgets = {
  board: { vertices: 46807, triangles: 42152 },
  skis: { vertices: 50853, triangles: 43072 },
  sled: { vertices: 89989, triangles: 68300 },
}

test('boot soles stay seated and the toe boxes clear the front of the foot', () => {
  for (const skis of [true, false]) {
    const b = createModelBuilder(64)
    if (skis) skiBoot(b, 1)
    else boardBoot(b, [1, 0.4, 0.1, 8])
    const { position } = b.finish().geometry.attributes
    const points = Array.from({ length: position.count }, (_, i) => [
      position.getX(i), position.getY(i), position.getZ(i),
    ])
    // Measure both sides of the forefoot, away from the instep and hardware.
    for (const side of [-1, 1]) {
      const toe = points.filter(([x, , z]) => side * x > 0.04 && z < (skis ? -0.145 : -0.124))
      assert.ok(toe.some(([, y]) => y >= (skis ? 0.105 : 0.092)))
    }
    const base = skis ? 0.04 : -0.014
    assert.ok(Math.abs(Math.min(...points.map(([, y]) => y)) - base) < 1e-5)
  }
})

test('ski buckles close on the outside of each foot', () => {
  for (const side of [-1, 1]) {
    const b = createModelBuilder(64)
    ski(b, side)
    const { position, pigment } = b.finish().geometry.attributes
    const levers = []
    for (let i = 0; i < position.count; i++) {
      // Isolate the copper levers from the ankle pivot and the binding.
      if (pigment.getX(i) > 0.6 && pigment.getY(i) < 0.3 && position.getZ(i) < -0.035) {
        assert.ok(side * position.getX(i) > 0.03)
        levers.push(position.getZ(i))
      }
    }
    assert.ok(levers.some(z => z < -0.1) && levers.some(z => z > -0.08))
  }
})

test('the goggle lens wraps to the temples and leaves clearance over the nose', () => {
  const b = createModelBuilder(64)
  let suit
  rider({ ...b, skinned: mesh => { suit = mesh } }, 'skis')
  const { position, pigment } = suit.geometry.attributes
  const lens = []
  for (let i = 0; i < position.count; i++) {
    if (pigment.getW(i) === 19) lens.push([position.getX(i), position.getY(i), position.getZ(i)])
  }
  const low = (near) => Math.min(...lens.filter(([x]) => near(Math.abs(x))).map(p => p[1]))
  const bridge = low(x => x < 0.006)
  const cheek = low(x => x > 0.04 && x < 0.085)
  assert.ok(Number.isFinite(bridge) && bridge - cheek > 0.018)
  for (const side of [-1, 1]) {
    const rim = lens.filter(([x]) => side * x > 0.098)
    assert.ok(Math.max(...lens.map(([x]) => side * x)) < 0.111)
    assert.ok(rim.length && Math.max(...rim.map(p => p[2])) - Math.min(...lens.map(p => p[2])) > 0.07)
  }
})

for (const ride of ['board', 'skis', 'sled']) {
  test(ride + ' stays inside the original geometry budget with finite vertex data', () => {
    const b = createModelBuilder(64)
    rider(b, ride)
    const { geometry } = b.finish()
    const { vertices, triangles } = budgets[ride]
    assert.ok(geometry.attributes.position.count <= vertices)
    assert.ok(geometry.index.count / 3 <= triangles)
    for (const [name, attribute] of Object.entries(geometry.attributes))
      assert.ok(attribute.array.every(Number.isFinite), name)
  })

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
