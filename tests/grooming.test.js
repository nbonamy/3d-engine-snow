import test from 'node:test'
import assert from 'node:assert/strict'
import { createModelBuilder } from '@nbonamy/3d'
import { grooming } from '@nbonamy/3d-engine-snow/grooming.js'
import { relief } from '@nbonamy/3d-engine-snow/terrain.js'
import { powder, stripVertices, track } from '@nbonamy/3d-engine-snow/spray.js'
import { createRun } from '@nbonamy/3d-engine-snow/run.js'
import { advance, course, mountain, survey } from './fixtures.js'

// Put a straight, groomed stretch through the origin so grid shifts resample it.
function straight() {
  const c = survey()
  const ground = (e, n) => 1200 - 0.25 * n
  return {
    ...c,
    ground,
    height: ground,
    world: (e, n) => ({ e, n, bearing: 0, axis: 0 }),
    yaw: () => 0,
  }
}

function fork() {
  const lane = (shift) => ({
    terrain: { sample: () => -1, stations: Array(101) },
    settings: {},
    finish: 1000,
    world: (x, s) => ({ e: x, n: s, axis: 0 }),
    width: () => 6,
    centre: (s) => shift * Math.max(0, Math.min(1, (s - 100) / 40, (250 - s) / 40)),
  })
  const c = lane(0)
  const loop = lane(15)
  c.fork = { loop, split: 100, merge: 250 }
  return c
}

test('both sides of a fork keep their own grooves and their shared powder edges', () => {
  const c = fork()
  const { loop } = c.fork
  const piste = grooming(c, 'sunny')
  assert.ok(piste.contains(0, 160, c))
  assert.ok(piste.contains(15, 160, loop))
  assert.ok(piste.contains(9.5, 160, loop))
  assert.ok(!piste.contains(7, 160, c))
  assert.ok(!piste.contains(22, 160, loop))
})

test('grooves stay continuous through a split, overlapping shoulders and the merge', () => {
  const c = fork()
  const { split, merge, loop } = c.fork
  const piste = grooming(c, 'sunny')
  const uv = {
    setXY(_, u, v) {
      this.u = u
      this.v = v
    },
  }
  let overlap = false
  for (const route of [c, loop]) {
    const join = merge + route.finish - c.finish
    let previousU, previousV
    for (let s = split - 16; s <= join + 100; s += 0.5) {
      const x = route.centre(s)
      assert.ok(piste.contains(x, s, route), 'missing corduroy on ' + route.finish + ' at ' + s)
      const { e, n } = route.world(x, s)
      piste.map(e, n, c.terrain.sample(e, n, true), uv, 0)
      // The groomer can drift sideways along the join, never step across it.
      if (previousU != null) {
        assert.ok(Math.abs(uv.u - previousU) * 15.36 < 0.4, 'crossed grooves at ' + s)
        assert.ok(Math.abs(uv.v - previousV) * 38.4 < 1, 'stretched grooves at ' + s)
      }
      previousU = uv.u
      previousV = uv.v
      if (s > split && s < split + 80 && piste.contains(x + route.width(s) + 2, s, route)) overlap = true
    }
  }
  assert.ok(overlap, 'the second piste should overlap the first shoulder')
})

test('grooming follows the marked stretches and leaves powder between them', () => {
  const c = { ...straight(), finish: 1280 }
  c.settings = { groomedRuns: [[120, 400], [820, 1030]] }
  const snow = grooming(c, 'sunny')
  for (const [s, groomed] of [
    [80, false], [120, true], [240, true], [400, false], [615, false],
    [820, true], [910, true], [1030, false], [1200, false],
  ]) {
    assert.equal(snow.contains(c.centre(s), s), groomed, 'surface at ' + s)
    assert.equal(snow.map(0, s, -0.5), groomed, 'terrain at ' + s)
  }
})

test('groomer passes follow the piste through bends, leaving the shoulders in powder', () => {
  const uv = {
    setXY(_, u, v) {
      this.u = u
      this.v = v
    },
  }
  const courses = [
    { ...survey(), id: 'survey' },
    { ...straight(), id: 'straight', settings: { groomedRuns: [[0, 20], [48, 80]] } },
    { ...fork().fork.loop, id: 'loop' },
  ]
  for (const c of courses) {
    const id = c.id
    // Measure each shoulder in isolation, including where two pistes overlap.
    const piste = grooming({ ...c, fork: null }, 'sunny')
    for (let s = 0; s < c.finish; s += 27) {
      const read = (offset) => {
        const { e, n } = c.world(c.centre(s) + offset, s)
        const groomed = piste.map(e, n, c.terrain.sample(e, n, true), uv, 0)
        assert.equal(piste.contains(c.centre(s) + offset, s), groomed)
        return groomed
      }
      const { unmarked, groomedRuns } = c.settings
      if (
        (unmarked && s >= unmarked[0] && s < unmarked[1]) ||
        (groomedRuns && !groomedRuns.some(([a, b]) => s >= a && s < b))
      ) {
        assert.ok(!read(0))
        continue
      }
      assert.ok(read(0), id + ' missing corduroy at ' + s)
      const centre = uv.u
      assert.ok(read(1))
      assert.ok(Math.abs((uv.u - centre) * 15.36 - 1) < 0.06, id + ' ribs stretched at ' + s)
      assert.ok(Math.abs(uv.v * 38.4 - s) < 1e-8, id + ' grooves stretched at ' + s)
      for (const side of [-1, 1]) {
        assert.ok(read(side * 0.78 * c.width(s)), id + ' missing pass at ' + s)
        assert.ok(!read(side * (c.width(s) + 2)), id + ' groomed shoulder at ' + s)
      }
    }
  }
})

test('the moving terrain keeps the same grooves in place and snowfall covers them', () => {
  const c = straight()
  const sunny = grooming(c, 'sunny')
  const fog = grooming(c, 'fog')
  assert.ok(fog.surface.relief > 0 && fog.surface.relief < sunny.surface.relief)
  assert.equal(grooming(c, 'snow'), null)
  assert.equal(grooming(course(), 'sunny'), null)
  function build(piste) {
    const b = createModelBuilder(64)
    track(b)
    track(b, 1)
    const setup = relief(b, c, 2, piste)
    const model = b.finish()
    const move = setup(model)
    const { position, uv, pigment } = model.geometry.attributes
    const first = 2 * stripVertices
    return (e) => {
      move(e, 0)
      const index = first + 64 * 129 + 64 - 2 * e
      assert.equal(position.getX(index), 0)
      assert.ok(position.getZ(index) === 0)
      assert.equal(pigment.getW(first - 1), 25)
      return [pigment.getW(index), uv.getX(index), uv.getY(index)]
    }
  }
  const move = build(sunny)
  const origin = move(0)
  assert.equal(origin[0], sunny.surface.id)
  assert.deepEqual(move(12), origin)
  assert.deepEqual(build(fog)(0), origin)
  assert.equal(build(null)(0)[0], 23)
})

test('corduroy takes a fine, shallow cut per edge and leaves deep powder marks past the piste', () => {
  const c = straight()
  const piste = grooming(c, 'sunny')
  const rider = { ...createRun('freeride', c), time: 1, heading: 0, board: 0 }
  const b = createModelBuilder(64)
  const trace = track(b, 0, piste)
  const scene = { model: b.finish() }
  const { position, pigment } = scene.model.geometry.attributes
  const row = (n = 0) => {
    const points = []
    for (let i = stripVertices - (n + 1) * 14; i < stripVertices - n * 14; i++) {
      const e = position.getX(i)
      const north = -position.getZ(i)
      const rise = position.getY(i) - c.ground(e, north)
      if (rise > 0) points.push({ e, north, rise, id: pigment.getW(i) })
    }
    return points
  }
  const span = (p) => Math.hypot(p[0].e - p.at(-1).e, p[0].north - p.at(-1).north)
  for (const [ride, width] of [
    ['board', 0.16],
    ['skis', 0.075],
    ['sled', 0.44],
  ]) {
    const s = rider.s + 1
    const x = c.centre(s)
    trace(scene, Object.assign(rider, { ride, x, s }), 0.21)
    const cut = row()
    assert.ok(cut.length >= 8)
    assert.ok(
      cut.every((p) => p.rise < 0.018 && p.id !== 25),
      ride + ' left a powder berm',
    )
    if (ride === 'skis') {
      assert.ok(span(cut) > 0.42 && span(cut) < 0.5)
      assert.ok(span(cut.slice(0, cut.length / 2)) < width)
    } else assert.ok(span(cut) < width)
    trace(scene, { ...rider, x: x + c.width(s) + 3, s: s + 0.4 })
    assert.deepEqual(row(1), cut)
    assert.ok(row().every((p) => p.id === 25))
    assert.ok(span(row()) > span(cut))
  }
})

test('a loaded edge still sprays on corduroy, with less loose snow than on a snowy piste', () => {
  const c = straight()
  const r = { ...createRun('freeride', c), time: 0.05, s: 7, x: c.centre(7), pressure: 1, lean: 1 }
  const spray = (weather) =>
    powder(() => 0.4, weather, false, 1, grooming(c, weather))(null, r, 1, 0.05, false)
  const flakes = spray('sunny')
  const full = spray('snow')
  assert.ok(flakes.length > 0 && flakes.length < full.length * 0.75)
  assert.ok(flakes[0].vy < full[0].vy)
})

test('a board cuts a narrow line on either edge and sweeps a wide strip in a skid', () => {
  for (const c of [survey(), mountain()]) {
    const piste = grooming(c, 'sunny')
    const b = createModelBuilder(64)
    const trace = track(b, 0, piste)
    const scene = { model: b.finish() }
    const { position, pigment } = scene.model.geometry.attributes
    function width(input) {
      const r = createRun('freeride', c)
      trace(scene, r)
      for (let i = 0; i < 60; i++) {
        const { x, s } = r
        advance(r, input)
        if (c.network) r.travelled += Math.hypot(r.x - x, r.s - s)
      }
      assert.ok(piste.contains(r.x, r.s, c))
      trace(scene, r)
      const yaw = r.heading + c.world(r.x, r.s).axis
      const offsets = []
      for (let i = stripVertices - 14; i < stripVertices; i++) {
        const x = position.getX(i), z = position.getZ(i)
        const h = position.getY(i) - c.ground(x, -z)
        assert.equal(pigment.getW(i), 20)
        assert.ok(h < 0.018)
        if (h > 0) offsets.push(x * Math.cos(yaw) + z * Math.sin(yaw))
      }
      assert.ok(offsets.length >= 8)
      assert.ok(offsets.every((x, i) => !i || x > offsets[i - 1]))
      return offsets.at(-1) - offsets[0]
    }
    for (const turn of [-1, 0.5, 1]) {
      const cut = width({ turn })
      assert.ok(cut > 0.02 && cut < 0.09, `carve width ${cut}`)
      assert.ok(width({ turn, drift: true }) > 0.35)
    }
    assert.ok(width({ brake: true }) > 0.35)
  }
})

test('a loaded board edge flicks grains, and skidding or braking throws a plume on corduroy', () => {
  for (const c of [survey(), mountain()]) {
    const piste = grooming(c, 'fog')
    function spray(input) {
      const r = createRun('freeride', c)
      let seed = 127
      const emit = powder(() => (seed = seed * 16807 % 2147483647) / 2147483647, 'fog', false, 1, piste)
      let particles
      for (let i = 1; i <= 60; i++) {
        advance(r, input)
        if (i % 2 === 0) particles = emit(null, r, r.time, 1 / 60, !!input.brake)
      }
      return particles
    }
    for (const turn of [-1, 0.5, 1]) {
      const clean = spray({ turn })
      assert.ok(clean.length > 0 && clean.every(p => !p.textured))
      for (const skid of [spray({ turn, drift: true }), spray({ brake: true })]) {
        assert.ok(skid.length > 4 * clean.length)
        assert.ok(skid.some(p => p.textured && p.opacity > 0))
      }
    }
  }
})
