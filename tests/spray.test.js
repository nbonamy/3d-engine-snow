import test from 'node:test'
import assert from 'node:assert/strict'
import { createModelBuilder } from '@nbonamy/3d'
import { Matrix4 } from 'three'
import { surfacePlan } from '@nbonamy/3d/engine/render/mapped.js'
import { mountain, start, survey } from './fixtures.js'
import { followCamera } from '@nbonamy/3d-engine-snow/camera.js'
import { grooming } from '@nbonamy/3d-engine-snow/grooming.js'
import { rider } from '@nbonamy/3d-engine-snow/rider.js'
import { skier } from '@nbonamy/3d-engine-snow/skier.js'
import { powder, stripVertices, track } from '@nbonamy/3d-engine-snow/spray.js'
import { applyWeather, snowRendering } from '@nbonamy/3d-engine-snow/weather.js'

test('snow curls away from a loaded edge, disperses and clears on restart', () => {
  let seed = 127
  const spray = powder(() => (seed = (seed * 16807) % 2147483647) / 2147483647)
  let particles
  const scene = { setSprites: (sprites) => (particles = sprites.filter((p) => p.life)) }
  const r = { ...start('freeride'), pressure: 1, lean: 1, slip: 3 }
  for (let i = 1; i <= 30; i++) {
    r.time = i / 60
    r.s = r.speed * r.time
    spray(scene, r, r.time, 1 / 60, false)
  }
  const curl = particles.filter((p) => p.curl)
  const mist = particles.filter((p) => p.textured && !p.curl)
  const mean = (parts, key) => parts.reduce((sum, p) => sum + p[key], 0) / parts.length
  assert.ok(mean(curl, 'vx') < 0 && mean(mist, 'vx') < 0)
  assert.ok(mean(curl, 'life') < mean(mist, 'life'))
  assert.ok(mean(curl, 'size') < mean(mist, 'size'))
  spray(scene, start('freeride'), 0, 0, false)
  assert.equal(particles.length, 0)
})

test('faded spray skips the draw but can reappear when an open mountain rider turns back', () => {
  const spray = powder(() => 0.2)
  const r = { ...start('freeride'), course: mountain(), x: 10, pressure: 1, lean: 1, heading: 0, board: 0 }
  let sprites
  const scene = { setSprites: items => { sprites = items } }
  const other = [{ opacity: 0 }, { opacity: 0.0001 }, { opacity: 0.4 }]
  r.time = 0.05
  spray(scene, r, r.time, 0.05, false)
  const plume = sprites.filter(p => p.life)
  assert.ok(plume.length && plume.every(p => p.textured && p.opacity > 0))

  r.air = 1
  r.s += 5
  r.time += 0.01
  spray(scene, r, r.time, 0.01, false, 0.2, other)
  assert.ok(plume.every(p => p.opacity === 0))
  assert.ok(!sprites.some(p => p.life || p === other[0]))
  assert.deepEqual(sprites.slice(0, 2), other.slice(1))

  r.heading = Math.PI
  r.time += 0.01
  spray(scene, r, r.time, 0.01, false)
  assert.ok(plume.every((p, i) => p.opacity > 0 && sprites[i] === p))
})

test('twin ski cuts follow the stance and bury both outer edges', () => {
  let width
  const trace = track({
    patch: (columns) => {
      width = columns + 1
    },
  })
  const row = Array(width)
  const attribute = { setXYZ() {}, setXYZW() {}, addUpdateRange() {} }
  const scene = {
    model: {
      geometry: {
        attributes: {
          position: {
            ...attribute,
            setXYZ: (i, x, y) => {
              row[i % width] = { x, y }
            },
          },
          normal: attribute,
          pigment: attribute,
        },
      },
    },
  }
  const r = start('freeride', 'skis')
  r.x = r.heading = r.board = 0
  r.course = { ...r.course, height: () => 0 }
  for (const spread of [0.13, 0.27]) {
    r.time += 0.1
    r.s += 1
    trace(scene, r, spread)
    assert.ok(row[0].y < 0 && row.at(-1).y < 0)
    for (const { x } of row) assert.ok(row.some((p) => Math.abs(p.x + x) < 0.00001))
    assert.ok(row.some((p) => Math.abs(p.x - spread) < 0.00001))
  }
})

test('baking a continuous ski line keeps the previous rows and writes only the new section', () => {
  const b = createModelBuilder(64)
  track(b)
  const stroke = track(b, 1)
  const scene = { model: b.finish() }
  const r = { ...start('freeride', 'skis'), course: mountain(), time: 1, leg: 1 }
  const { position, normal, pigment } = scene.model.geometry.attributes
  const attributes = [position, normal, pigment]
  const set = position.setXYZ.bind(position)
  let writes = 0
  position.setXYZ = (...args) => {
    writes++
    return set(...args)
  }
  for (let i = 1; i <= 65; i++) {
    // Check an early sample, one after landing, and one after a full strip.
    const before = [3, 23, 65].includes(i) && attributes.map(a => a.array.slice())
    Object.assign(r, { x: 10, s: i, travelled: i, air: i === 21 })
    writes = 0
    stroke(scene, r)
    if (!before) continue
    assert.equal(writes, 14)
    attributes.forEach(({ array, itemSize }, n) => {
      const start = stripVertices * itemSize
      assert.deepEqual(array.slice(0, start), before[n].slice(0, start))
      assert.deepEqual(array.slice(start, -14 * itemSize), before[n].slice(start + 14 * itemSize))
    })
    assert.equal(position.getZ(position.count - 1), -i)
  }
})

test('two riders cut separate strips of snow without touching the terrain', () => {
  const b = createModelBuilder(64)
  const local = track(b)
  const rival = track(b, 1)
  const scene = { model: b.finish() }
  const { position } = scene.model.geometry.attributes
  const rider = start('freeride')
  Object.assign(rider, { time: 1, s: 10, x: -1 })
  local(scene, rider)
  const left = position.array.slice(0, position.array.length / 2)
  rival(scene, { ...rider, x: 1 })
  assert.deepEqual(position.array.slice(0, left.length), left)
  assert.ok(position.getX(position.count - 1) > 0.55)
  assert.ok(position.getX(position.count / 2 - 1) < -0.55)
})

function carve(course, ride, piste) {
  const b = createModelBuilder(64)
  const world = { rendering: snowRendering({ ride, texturedTracks: !course.network }), textures: { snow: 'snow' } }
  applyWeather(world)
  const trace = track(b, 0, piste)
  const scene = { model: b.finish(), uniforms: surfacePlan(world.rendering).uniforms }
  const r = { ...start('freeride', ride), course, x: 0, heading: 0, board: 0 }
  if (course.network) r.heading = r.board = Math.PI
  const { position, normal } = scene.model.geometry.attributes
  const row = (back) => Array.from({ length: 14 }, (_, j) => {
    const i = stripVertices - (back + 1) * 14 + j
    const e = position.getX(i), n = -position.getZ(i)
    const { axis } = course.world(r.x, r.s)
    const angle = axis + r.heading
    return {
      across: e * Math.cos(angle) - n * Math.sin(angle),
      height: position.getY(i) - course.ground(e, n),
      tilt: normal.getX(i) * Math.cos(angle) + normal.getZ(i) * Math.sin(angle),
    }
  })
  return {
    row,
    scene,
    move(step, extra = {}) {
      Object.assign(r, { s: course.network ? -step : step, travelled: step, time: step / 20 }, extra)
      trace(scene, r)
    },
  }
}

test('a skid scrapes corduroy and cuts the same trench as fresh snow past the shoulder', () => {
  for (const c of [survey(), mountain()]) {
    const piste = grooming(c, 'sunny')
    const run = carve(c, 'board', piste)
    const untracked = carve(c, 'board')
    const { uv } = run.scene.model.geometry.attributes
    const sample = stripVertices - 8
    const skid = { slip: 12, pressure: 1, drift: 1, lean: 1, board: c.network ? Math.PI + 0.8 : 0.8 }
    run.move(1, { slip: 4, pressure: 1, lean: 1 })
    assert.ok(uv.getX(sample) === 0)
    run.move(2, skid)
    assert.ok(uv.getX(sample) < 0 && uv.getY(sample) === 0)
    for (let i = 3; i <= 5; i++) {
      run.move(i, { ...skid, x: 12 })
      untracked.move(i, { ...skid, x: 12 })
    }
    assert.ok(uv.getX(sample) > 0 && uv.getY(sample) === -1)
    // Compare both walls and the floor, excluding the random chips on the rims.
    assert.deepEqual(run.row(1).slice(3, -3), untracked.row(1).slice(3, -3))
    run.move(6, { x: 0, drift: 0, slip: 0 })
    assert.ok(uv.getX(sample) === 0 && uv.getY(sample) === 0)
  }
})

test('the oldest groove stays capped when the strip switches to plain tracks', () => {
  const { move, row, scene } = carve(mountain(), 'skis')
  for (let i = 1; i <= 52; i++) move(i)
  scene.uniforms = {}
  for (let i = 53; i <= 58; i++) move(i)
  assert.ok(row(53)[3].height > 0)
  assert.ok(row(52)[3].height < -0.045)
})

test('one continuous board trench and two ski grooves sit below the local snow on either heading', () => {
  for (const c of [survey(), mountain()]) {
    for (const ride of ['board', 'skis']) {
      const { move, row } = carve(c, ride)
      for (let i = 1; i <= 70; i++) move(i, { lean: 0.9, pressure: 0.8, slip: 2 })
      const points = row(1), previous = row(2)
      for (let i = 1; i < points.length; i++) {
        assert.ok(points[i].across > points[i - 1].across, 'folded cross section')
        assert.ok(Math.abs(points[i].across - previous[i].across) < 0.001, 'wandering cut')
      }
      for (const [left, floor, right] of ride === 'board' ? [[3, 6, 10]] : [[2, 3, 5], [8, 10, 11]]) {
        assert.ok(points[floor].height < -0.045, 'the floor must be below the mountain')
        for (const i of [left, right]) assert.ok(points[i].height >= 0 && points[i].height < 0.04)
        assert.ok(points[left].tilt > 0 && points[right].tilt < 0, 'walls must face into the groove')
      }
      if (ride === 'skis') assert.ok(points[6].height < 0 && points[7].height < 0)
    }
  }
})

test('powder opens on the outside of a turn and pinches back down between turns', () => {
  for (const ride of ['board', 'skis']) {
    const { move, row } = carve(mountain(), ride)
    const width = p => ride === 'skis' ? p[5].across - p[2].across : p[10].across - p[3].across
    for (let i = 1; i <= 4; i++) move(i)
    const straight = row(1)
    for (let i = 5; i <= 8; i++) move(i, { lean: 1, pressure: 1, slip: 5, board: Math.PI + 0.3 })
    const turn = row(1)
    assert.ok(width(turn) > 1.8 * width(straight))
    assert.ok(turn[1].height > turn[12].height, 'outer bank should collect the thrown snow')
    for (let i = 9; i <= 12; i++) move(i, { lean: 0, pressure: 0, slip: 0, board: Math.PI })
    assert.ok(Math.abs(width(row(1)) - width(straight)) < 0.001)
  }
})

test('a hard skid sweeps through the snow between the skis, then separates again', () => {
  const { move, row } = carve(mountain(), 'skis')
  for (let i = 1; i < 6; i++) move(i, { board: Math.PI - 0.85, lean: -1, slip: -9, pressure: 1 })
  const skid = row(1)
  assert.ok(Math.abs(skid[5].across - skid[8].across) < 0.001)
  for (let j = 3; j <= 10; j++) assert.ok(skid[j].height < 0)
  for (let i = 6; i < 11; i++) move(i, { board: Math.PI, lean: 0, slip: 0, pressure: 0 })
  const straight = row(1)
  assert.ok(straight[8].across - straight[5].across > 0.2)
})

test('tracks meet both staggered ski tails through turns, in switch and on a surveyed bend', () => {
  for (const course of [survey(), mountain()]) {
    const b = createModelBuilder(64)
    const trace = track(b)
    const rig = rider(b, 'skis')
    const solve = skier()
    const world = { rendering: snowRendering({ ride: 'skis' }), textures: { snow: 'snow' } }
    applyWeather(world)
    const uniforms = surfacePlan(world.rendering).uniforms
    uniforms.groundTransform = { value: new Matrix4() }
    const scene = { model: b.finish(), uniforms }
    const { position } = scene.model.geometry.attributes
    const follow = followCamera({ course, ride: 'skis' })
    const r = { ...start('freeride', 'skis'), course, pressure: 1 }
    for (let i = 1; i <= 30; i++) {
      const side = i < 13 ? 1 : -1
      const heading = course.network ? Math.PI + 0.3 : -0.2
      const s = course.network ? -i : i
      Object.assign(r, { heading, board: heading + 0.28 * side, turn: side, lean: side,
        backwards: i > 20, s, y: course.height(r.x, s), time: i / 30, travelled: i })
      const pose = follow.project(r)
      const spread = rig.animate(scene, pose, r.time)
      const { limbs } = solve(pose, r.time)
      trace(scene, r, spread)
      for (const { ski } of limbs) {
        const m = ski.elements
        const matches = [3, 10].some(j => {
          const x = position.getX(stripVertices - 14 + j) - m[12]
          const z = position.getZ(stripVertices - 14 + j) - m[14]
          const along = (x * m[8] + z * m[10]) / (m[8] ** 2 + m[10] ** 2)
          return Math.abs(x * m[10] - z * m[8]) < 0.002 &&
            Math.abs(along - (r.backwards ? -0.8 : 0.8)) < 0.1
        })
        assert.ok(matches, 'ski tail misses the groove at ' + i)
      }
    }
  }
})
