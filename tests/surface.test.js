import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { surfacePlan } from '@nbonamy/3d/engine/render/mapped.js'
import { grooming } from '@nbonamy/3d-engine-snow/grooming.js'
import { applyWeather, snowRendering } from '@nbonamy/3d-engine-snow/weather.js'
import { alpineSky } from '@nbonamy/3d-engine-snow/terrain.js'
import { course, mountain, survey } from './fixtures.js'

function scene(c, weather = 'sunny', texturedTracks = true) {
  const rendering = snowRendering({ texturedTracks })
  const { materials } = rendering
  const piste = grooming(c, weather)
  if (piste) materials.surfaces.push(piste.surface, { id: 20 })
  return {
    rendering,
    lighting: { sunlight: [2, 1, 1], ambient: 0.5 },
    sky: alpineSky([0, 0.1, 1]),
  }
}

function outdoor(c, weather = 'sunny', texturedTracks = true) {
  const world = scene(c, weather, texturedTracks)
  world.lighting = {
    sun: Object.freeze([-0.69, 0.39, 0.61]),
    sunlight: Object.freeze([3.05, 2.23, 1.55]),
    skyTint: Object.freeze([0.46, 0.658, 1.04]),
    ambient: 0.44,
    exposure: 1.04,
    shadowRadius: 39,
  }
  world.rendering.hemisphere = 0.71
  world.rendering.shadow = { size: 2048 }
  world.rendering.volumetrics = false
  return world
}

test('bright pistes keep the course sun and shadow budget while separating direct and reflected light', () => {
  for (const c of [course({ stadium: true }), survey(), mountain()]) {
    const world = outdoor(c)
    const { lighting, rendering } = world
    const { sun, sunlight, skyTint } = lighting
    const { hemisphere, shadow } = rendering
    const before = surfacePlan(rendering)
    applyWeather(world)
    const after = surfacePlan(rendering)
    assert.equal(lighting.sun, sun)
    assert.ok(lighting.sunlight[0] / lighting.sunlight[2] < sunlight[0] / sunlight[2])
    assert.ok(lighting.skyTint[1] < skyTint[1])
    assert.ok(rendering.hemisphere < hemisphere)
    assert.equal(lighting.shadowRadius, 39)
    assert.equal(rendering.shadow, shadow)
    assert.equal(rendering.volumetrics, false)
    assert.equal(rendering.lighting, undefined)
    assert.ok(after.maps.length <= before.maps.length)
  }
})

test('a low sun and ungroomed powder retain the original light', () => {
  const dim = outdoor(survey())
  dim.lighting.sun = [0, 0.08, -1]
  for (const world of [outdoor(course()), dim]) {
    const before = structuredClone(world.lighting)
    applyWeather(world)
    assert.deepEqual(world.lighting, before)
    assert.equal(world.rendering.hemisphere, 0.71)
  }
})

test('daylight fades with the sun angle and accepts either form of direction', () => {
  const bright = outdoor(survey())
  const low = outdoor(survey())
  const vector = outdoor(survey())
  low.lighting.sun = [0, 1, 3]
  vector.lighting.sun = new Vector3(0, 2, 6)
  const original = low.lighting.exposure
  for (const world of [bright, low, vector]) applyWeather(world)
  assert.ok(low.lighting.exposure > original && low.lighting.exposure < bright.lighting.exposure)
  assert.deepEqual(vector.lighting.sunlight, low.lighting.sunlight)
  assert.deepEqual(vector.lighting.skyTint, low.lighting.skyTint)
  assert.deepEqual(vector.lighting.sun.toArray(), [0, 2, 6])
})

test('overcast and night scenes use their original sky and direct light', () => {
  for (const weather of ['snow', 'fog', 'sunny']) {
    for (const night of [true, false]) {
      if (!night && weather === 'sunny') continue
      const world = outdoor(survey(), weather)
      const control = outdoor(course(), weather)
      applyWeather(world, { weather, night })
      applyWeather(control, { weather, night })
      assert.deepEqual(world.lighting, control.lighting)
      assert.deepEqual(world.sky, control.sky)
      assert.equal(world.rendering.hemisphere, 0.71)
    }
  }
})

test('wear uses the existing groomer and powder maps on stadium, survey and open snow', () => {
  for (const c of [course({ stadium: true }), survey(), mountain()]) {
    for (const weather of ['sunny', 'fog']) {
      const world = scene(c, weather, !c.network)
      const before = surfacePlan(world.rendering)
      applyWeather(world, { weather, night: weather === 'fog' })
      const { maps, custom } = surfacePlan(world.rendering)
      assert.ok(custom.length > 0)
      assert.equal(maps.filter(m => m.key === 'corduroy').length, 1)
      assert.equal(maps.filter(m => m.key === 'snow').length, 1)
      assert.ok(maps.every(m => before.maps.some(prev => prev.key === m.key)))
    }
  }
})

test('powder and snowfall need no shader when the world has no snow texture', () => {
  const empty = {}
  applyWeather(empty)
  assert.deepEqual(empty, {})
  for (const [c, weather] of [[course(), 'sunny'], [mountain(), 'snow']]) {
    const world = scene(c, weather)
    const before = structuredClone(world.rendering.materials)
    applyWeather(world, { weather })
    assert.deepEqual(world.rendering.materials, before)
  }
})

test('sunny powder and fresh snowfall share the existing snow sampler without grooming', () => {
  for (const textured of [true, false]) {
    const plans = ['sunny', 'snow'].map(weather => {
      const world = scene(course(), weather, textured)
      world.textures = { snow: 'powder' }
      const original = surfacePlan(world.rendering)
      applyWeather(world, { weather })
      const plan = surfacePlan(world.rendering)
      assert.equal(plan.maps.filter(m => m.key === 'snow').length, 1)
      assert.ok(plan.maps.every(m => original.maps.some(prev => prev.key === m.key)))
      assert.ok(plan.uniforms.uSnowEdges)
      return plan
    })
    assert.notEqual(plans[0].custom, plans[1].custom)
    assert.notEqual(plans[0].uniforms.uSnowEdges.value, plans[1].uniforms.uSnowEdges.value)
  }
})

test('a custom shader can address maps that come after a textured track', () => {
  const world = scene(survey())
  const { materials } = world.rendering
  materials.surfaces.push({ id: 28, texture: 'landscape' })
  materials.shader = { fragment: `
    bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) {
      if (id!=28.) return false;
      rgb=texture(surfaceMap3,uv).rgb;
      return true;
    }` }
  const { maps } = surfacePlan(world.rendering)
  assert.equal(maps.find(m => m.key === 'landscape').uniform, 'surfaceMap3')
  applyWeather(world)
  assert.deepEqual(surfacePlan(world.rendering).maps, maps)
})

test('an open mountain keeps its own landscape shader, texture order and live uniforms', () => {
  const world = outdoor(mountain(), 'sunny', false)
  const { materials } = world.rendering
  const fragment = `uniform float uTint;
    bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) {
      if (id!=28.) return false;
      rgb=texture(surfaceMap0,uv).rgb*tint*uTint;
      return true;
    }`
  const uTint = { value: 0.7 }
  materials.surfaces.unshift({ id: 28, texture: 'landscape' })
  materials.shader = { fragment, uniforms: { uTint } }
  const plan = surfacePlan(world.rendering)
  applyWeather(world)
  const { custom, uniforms, maps } = surfacePlan(world.rendering)
  assert.equal(world.rendering.hemisphere, 0.71)
  assert.deepEqual(maps, plan.maps)
  assert.equal(uniforms.uTint, uTint)
  assert.ok(custom.includes(fragment))
  assert.notEqual(custom, plan.custom)
  assert.equal(materials.surfaces.find(s => s.id === 25).texture, undefined)
})
