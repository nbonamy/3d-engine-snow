import test from 'node:test'
import assert from 'node:assert/strict'
import { createModelBuilder } from '@nbonamy/3d'
import { grooming } from '@nbonamy/3d-engine-snow/grooming.js'
import { stripIndices, stripVertices, track } from '@nbonamy/3d-engine-snow/spray.js'
import { terrainEnd, relief } from '@nbonamy/3d-engine-snow/terrain.js'
import { course, mountain, survey } from './fixtures.js'

test('corduroy follows surveyed strips, open piste edges and the stadium runout', () => {
  const piste = grooming(survey(), 'sunny')
  assert.equal(piste.contains(0, 15), true)
  assert.equal(piste.contains(0, 35), false)
  assert.equal(piste.contains(0, 45), true)
  assert.equal(piste.contains(11, 45), false)
  assert.equal(grooming(course(), 'sunny'), null)
  const stadium = grooming(course({ stadium: {} }), 'sunny')
  assert.equal(stadium.contains(27, 10), true)
  assert.equal(stadium.contains(28, 10), false)
  const open = grooming(mountain(), 'fog')
  assert.equal(open.surface.relief, 0.009)
  assert.equal(open.contains(5, -12), true)
  assert.equal(open.contains(6, -12), false)
  assert.equal(open.contains(22, -12), false)
  assert.equal(grooming(mountain(), 'snow'), null)
})

test('rolling ground starts after both riders and updates only when a grid cell changes', () => {
  const builder = createModelBuilder(64)
  const c = mountain()
  const piste = grooming(c, 'sunny')
  track(builder, 0, piste)
  track(builder, 1, piste)
  const setup = relief(builder, c, 2, piste)
  const model = builder.finish()
  const update = setup(model)
  const { index, attributes: { position, normal, pigment } } = model.geometry
  const { vertex, first } = terrainEnd(2, c.terrain)
  assert.equal(position.count, vertex)
  assert.equal(index.count, first)
  assert.ok(index.array instanceof Uint32Array)
  const base = 2 * stripVertices
  const trackMesh = position.array.slice(0, 3 * base)
  const center = base + 64 * 129 + 64
  update(0, 0)
  assert.equal(position.getY(center), c.ground(0, 0))
  assert.equal(pigment.getW(center), piste.surface.id)
  assert.equal(pigment.getW(center + 20), 23)
  assert.ok(normal.getY(center) > 0.95)
  assert.ok(index.array.subarray(2 * stripIndices).every(i => i >= base && i < vertex))
  const version = position.version
  update(1, 0)
  assert.equal(position.version, version)
  update(5, -5)
  assert.ok(position.version > version)
  assert.equal(position.getX(center), 4)
  assert.equal(position.getZ(center), 4)
  assert.deepEqual(position.array.slice(0, 3 * base), trackMesh)
})
