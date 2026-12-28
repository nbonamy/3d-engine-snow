import test from 'node:test'
import assert from 'node:assert/strict'
import { createModelBuilder } from '@nbonamy/3d'
import { createRun as start } from '@nbonamy/3d-engine-snow/run.js'
import { powder, track } from '@nbonamy/3d-engine-snow/spray.js'
import { applyWeather, snowRendering } from '@nbonamy/3d-engine-snow/weather.js'
import { alpineSky, alpineSkyWGSL, mountainFaces, panoramaSky } from '@nbonamy/3d-engine-snow/terrain.js'

function rider() {
  return start('freeride', { launch: 18, height: () => 1450, centre: () => 0, depth: () => 0 })
}

function atmosphere(r, weather, t, night = false) {
  let sprites
  powder(Math.random, weather, night)({ setSprites: (s) => (sprites = s) }, r, t, 0, false)
  return sprites
}

test('clear runs keep fine crystals without the floating banks of snow', () => {
  const r = rider()
  for (const night of [false, true]) {
    const clear = atmosphere(r, 'sunny', 5, night)
    const fog = atmosphere(r, 'fog', 5, night)
    const snow = atmosphere(r, 'snow', 5, night)
    assert.ok(clear.length > 0 && clear.every((p) => p.size < 0.1))
    assert.deepEqual(clear, fog.filter((p) => p.textured === false))
    assert.ok(fog.some((p) => p.size > 1 && p.opacity > 0))
    assert.ok(snow.some((p) => p.size > 1 && p.opacity > 0))
  }
})

test('snow falls in world space, stays around the rider and freezes on pause', () => {
  const r = rider()
  r.x = -28
  r.s = 1295
  r.y = r.course.height(r.x, r.s)
  const flakes = (weather, t) => atmosphere(r, weather, t).filter((p) => p.textured === false)
  const a = flakes('snow', 5)
  const b = flakes('snow', 5.1)
  assert.ok(a.length > flakes('sunny', 5).length * 5)
  assert.ok(a.every((p) => Math.abs(p.x - r.x) < 22))
  assert.ok(a.filter((p, i) => b[i].y < p.y).length > 0.9 * a.length)
  assert.deepEqual(a, flakes('snow', 5))
})

test('open-world weather follows the skier on southbound and cross-valley descents', () => {
  const r = rider()
  Object.assign(r, { x: -3221, s: 5000, travelled: 32400 })
  Object.assign(r.course, {
    network: true,
    world: () => assert.fail('open-world particles are already in world space'),
    height: (x, s) => 1450 + 0.25 * (x - r.x) - 0.2 * (s - r.s),
  })
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    r.heading = heading
    for (const weather of ['snow', 'sunny', 'fog']) {
      const sprites = atmosphere(r, weather, 61)
      const grains = sprites.filter((p) => p.textured === false)
      const ahead = (p) => (p.x - r.x) * Math.sin(heading) - (p.z + r.s) * Math.cos(heading)
      assert.ok(grains.every((p) => Math.hypot(p.x - r.x, p.z + r.s) < 33))
      assert.ok(grains.filter((p) => ahead(p) >= 1).length > grains.length * 0.3)
      const wisps = sprites.filter((p) => p.aspect === 4)
      assert.equal(wisps.length > 0, weather !== 'sunny')
      for (const p of wisps) {
        const clearance = p.y - r.course.height(p.x, -p.z)
        assert.ok(clearance >= 0.5 && clearance <= 3.5 && ahead(p) >= 9.99)
      }
    }
  }
})

test('tracks follow distance travelled and clear with the spray after a lift', () => {
  const r = rider()
  Object.assign(r, { leg: 0, travelled: 0, s: 500, heading: Math.PI, board: Math.PI })
  r.course.network = true
  const spray = powder(() => 0.5)
  const b = createModelBuilder(64)
  const stroke = track(b)
  const scene = { model: b.finish() }
  const { position } = scene.model.geometry.attributes
  for (let i = 1; i <= 3; i++) {
    r.time = i / 20
    r.travelled++
    r.s--
    stroke(scene, r)
    assert.ok(spray(null, r, r.time, 0.05, false).length)
  }
  const trail = Array.from({ length: position.count }, (_, i) => -position.getZ(i))
  assert.ok(trail.includes(498) && trail.includes(497))
  Object.assign(r, { leg: 1, s: 900, time: 0.2, air: 1 })
  stroke(scene, r)
  for (let i = 0; i < position.count; i++) assert.ok(position.getY(i) < 0)
  assert.deepEqual(spray(null, r, r.time, 0.05, false), [])
})

test('night lights are installed before haze, with a separate daylight tint and multiplayer capacity', () => {
  const tint = [0.12, 0.17, 0.32]
  for (const night of [true, false]) {
    const world = {
      rendering: snowRendering(),
      lighting: { sunlight: [1, 2, 3], ambient: 0.5 },
      sky: alpineSky([0, 0.1, 1]),
    }
    let configured = false
    const masts = {
      configure(world) {
        configured = true
        assert.equal(world.rendering.lighting.fixtures.lights.length, 1)
        assert.equal(world.rendering.haze.density, 0.006)
      },
    }
    applyWeather(world, { weather: 'snow', tint, night, masts, multiplayer: true })
    assert.equal(configured, night)
    assert.equal(world.rendering.sprites.capacity, 2900 + 560)
    assert.deepEqual(world.rendering.haze.color, night ? [0.048, 0.075, 0.152] : tint)
    assert.match(world.sky, /vec3 landscapeSky\(/)
    assert.equal(world.sky.match(/vec3 atmosphere\(/g).length, 1)
    assert.equal(world.sky.includes('float moon='), night)
  }
})

test('world materials are independent and low-sampler scenes can use untextured tracks', () => {
  const a = snowRendering({ ride: 'sled', texturedTracks: false })
  const b = snowRendering()
  delete a.materials.types.ice
  assert.equal(b.materials.types.ice, 24)
  assert.deepEqual(a.groundShadow.size, [1.24, 2.88])
  assert.equal(a.materials.surfaces.find(s => s.id === 25).texture, undefined)
  assert.equal(b.materials.surfaces.find(s => s.id === 25).texture, 'snow')
  const world = { rendering: b, lighting: { sunlight: [2, 1, 1], ambient: 0.5 }, sky: alpineSky([0, 0.1, 1]) }
  applyWeather(world, { weather: 'fog' })
  assert.equal(b.sprites.capacity, 1800)
  assert.equal(b.haze.density, 0.058)
  assert.deepEqual(world.lighting.sunlight, [0.64, 0.32, 0.32])
})

test('both alpine skies and a custom panorama keep a single weather entry point', () => {
  const sun = [-0.59, 0.282, -0.76]
  const panorama = 'fn atmosphere(d: vec3f, air: vec3f) -> vec3f { return air; }'
  for (const skyWGSL of [alpineSkyWGSL(sun), alpineSkyWGSL(sun, true), panorama]) {
    for (const weather of ['sunny', 'snow', 'fog']) for (const night of [true, false]) {
      const world = {
        lighting: { sunlight: [1, 2, 3], ambient: 0.5 },
        rendering: snowRendering(), sky: alpineSky(sun), skyWGSL,
      }
      applyWeather(world, { weather, night, tint: [0.2, 0.3, 0.4] })
      assert.equal(world.skyWGSL.match(/fn atmosphere\(/g).length, 1)
      if (!night && weather === 'sunny') assert.equal(world.skyWGSL, skyWGSL)
      else {
        assert.match(world.skyWGSL, /fn landscapeSky\(/)
        assert.ok(world.skyWGSL.includes(world.rendering.haze.color.join(',')))
        assert.equal(world.skyWGSL.includes('let moon'), night)
      }
    }
  }
})

test('ordinary slopes supply both shaders and GLSL-only scenery keeps the WebGL fallback', () => {
  const rendering = snowRendering()
  assert.equal(rendering.flatMaterial, 'last')
  applyWeather({ rendering, lighting: {}, textures: { snow: 'tile' } })
  const { shader } = rendering.materials
  assert.match(shader.wgsl, /fn shadeSurface\(/)
  assert.match(shader.wgslFinish, /fn finishSurface\(/)
  assert.match(shader.wgslFinish, /cutSnow\(v\.p\)/)
  assert.equal(shader.wgslShadow, undefined)

  const legacy = snowRendering()
  const fragment = 'bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) { return false; }'
  legacy.materials.shader = { fragment }
  const world = { rendering: legacy, lighting: {}, textures: { snow: 'tile' }, sky: alpineSky([1, 1, 1]) }
  applyWeather(world, { night: true })
  assert.ok(legacy.materials.shader.fragment.startsWith(fragment))
  assert.equal(legacy.materials.shader.wgsl, undefined)
  assert.equal(world.skyWGSL, undefined)
})

test('snow preserves landscape hooks and mutable typed cut arrays for one or two riders', () => {
  const fragment = 'bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) { return false; }'
  const wgsl = 'fn shadeSurface(id:u32,p:vec3f,n:vec3f,eye:vec3f,tint:vec3f,uv:vec2f) -> vec4f { return vec4f(0); }'
  const strength = { value: 0.7 }
  for (const multiplayer of [false, true]) {
    const rendering = snowRendering({ texturedTracks: false })
    rendering.materials.shader = { fragment, wgsl, uniforms: { strength } }
    rendering.shadow = { size: 512 }
    const world = { rendering, textures: { snow: 'tile' }, lighting: { shadowRadius: 16 } }
    applyWeather(world, { multiplayer })
    const shader = rendering.materials.shader
    assert.ok(shader.fragment.startsWith(fragment))
    assert.equal(shader.wgsl, wgsl)
    assert.match(shader.wgslFinish, /fn finishSurface\(/)
    assert.match(shader.wgslShadow, /fn shadowPoint\(/)
    assert.equal(shader.uniforms.strength, strength)
    const riders = multiplayer ? 2 : 1
    for (const [key, count, itemSize] of [
      ['uSnowEdges', 54 * riders, 4], ['uSnowBoxes', 10 * riders, 4],
      ['uSnowSpan', riders, 2], ['uSnowWidths', Math.ceil(54 * riders / 4), 4],
    ]) {
      const uniform = shader.uniforms[key]
      assert.equal(uniform.itemSize, itemSize)
      assert.ok(uniform.value instanceof Float32Array)
      assert.equal(uniform.value.length, count * itemSize)
    }
  }
})

test('panoramas and the alpine snow line take colours and elevation ranges from the course', () => {
  const high = panoramaSky()
  const wide = panoramaSky({ zenith: [0.19, 0.34, 0.61], haze: [0.5, 0.64, 0.73] })
  for (const { sky, skyWGSL } of [high, wide]) {
    assert.match(sky, /texture\(panorama,/)
    assert.match(skyWGSL, /textureSample\(panorama, panoramaSampler,/)
  }
  for (const code of [wide.sky, wide.skyWGSL]) {
    assert.ok(code.includes('0.5,0.64,0.73'))
    assert.ok(code.includes('0.19,0.34,0.61'))
  }
  const rendering = snowRendering({ texturedTracks: false })
  const { materials } = rendering
  mountainFaces(materials, { id: 33, texture: 'face', altitude: [1800, 1980], distance: [900, 2450] })
  assert.equal(materials.surfaces[0].texture, 'face')
  assert.equal(materials.surfaces[0].id, 33)
  applyWeather({ rendering, lighting: {}, textures: { snow: 'snow', cliff: 'rock' } })
  for (const code of [materials.shader.fragment, materials.shader.wgsl]) {
    for (const value of ['surfaceMap0', 'cliffMap', '1800', '1980', '900', '2450']) assert.ok(code.includes(value))
  }
})
