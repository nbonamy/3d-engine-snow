import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { createModelBuilder } from '@nbonamy/3d'
import { start, advance } from './fixtures.js'
import { dt } from '@nbonamy/3d-engine-snow/run.js'
import { beltPose, beltLength, sledDrive } from '@nbonamy/3d-engine-snow/equipment.js'

test('paddles move toward the tail at ground level and loop continuously around both idlers', () => {
  const first = beltPose(0)
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, [a, b])
  near(first.z - beltPose(beltLength - 0.02).z, 0.02)
  near(first.y, beltPose(beltLength - 0.02).y)
  assert.ok(beltPose(0.15).y > first.y)
  for (let i = 0; i < 500; i++) {
    const d = (beltLength * i) / 500
    const a = beltPose(d),
      b = beltPose(d + 0.0001)
    near(a.y, beltPose(d + beltLength).y)
    near(a.z, beltPose(d + beltLength).z)
    near(b.y - a.y, -0.0001 * Math.sin(a.pitch))
    near(b.z - a.z, 0.0001 * Math.cos(a.pitch))
    assert.ok(a.y >= 0.04 && a.y <= 0.395)
  }
})

test('snowmobile track travel follows speed through turns and resets on restart', () => {
  const r = start('freeride', 'sled')
  let travelled = 0
  for (let i = 0; i < 120; i++) {
    advance(r, { turn: 1, tuck: true })
    travelled += dt * r.speed
  }
  assert.ok(r.trackTravel > r.s)
  assert.equal(r.trackTravel, travelled)
  assert.equal(start('freeride', 'sled').trackTravel, 0)
})

test('the assembled drive keeps contact and exposes both brake lamps only under braking', () => {
  const builder = createModelBuilder(64)
  const drive = sledDrive((build) => {
    const key = {}
    builder.movable(key, () => build(builder))
    return key
  })
  const model = builder.finish()
  const { position, pigment } = model.geometry.attributes
  const r = start('freeride', 'sled')
  const base = new Matrix4().makeTranslation(3, 0, -20)
  for (const brake of [false, true, false]) {
    for (let i = 0; i < 36; i++) advance(r, { brake })
    drive(model.updateTransform, base, r, r.time)
    let lowest = Infinity
    const lamps = new Set()
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i)
      if (y < -100) continue // hidden lamps
      lowest = Math.min(lowest, y)
      if (pigment.getW(i) !== 29) continue
      assert.ok(y > 0.45 && y < 0.53 && position.getZ(i) > -18.7)
      lamps.add(Math.sign(position.getX(i) - 3))
    }
    assert.ok(Math.abs(lowest) < 0.005)
    assert.deepEqual(lamps, new Set(brake ? [-1, 1] : []))
  }
})
