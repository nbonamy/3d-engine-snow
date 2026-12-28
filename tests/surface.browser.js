import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium, webkit } from 'playwright'
import { checkBackend } from './webgpu.browser.js'

// Loopback is a secure context for WebGPU. Serve only the fixture and its
// modules via Playwright, with an optional local renderer for development.
const origin = 'http://127.0.0.1:5789'
const native = process.argv.includes('--webgpu')
const renderer = process.argv.find(arg => arg.startsWith('--engine='))?.slice(9) ?? 'node_modules/@nbonamy/3d'
const platform = process.argv.includes('--webkit') ? webkit : chromium
const args = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader']
const browser = await platform.launch(platform === chromium ? { args } : {})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /shader failure|texture units/i.test(m.text())) errors.push(m.text())
  })
  const imports = {
    'three': '/node_modules/three/build/three.module.js',
    'three/addons/': '/node_modules/three/examples/jsm/',
    '@nbonamy/3d': '/engine/index.js',
    '@nbonamy/3d-engine-snow/': '/src/',
  }
  await page.route(origin + '/**', route => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<script type="importmap">' + JSON.stringify({ imports }) + '</script>',
    })
    return route.fulfill({ path: resolve(pathname.startsWith('/engine/') ? renderer : '.', '.' + pathname) })
  })
  await page.goto(origin + (native ? '/' : '/?webgl2'))
  for (const mode of ['auto', 'basic']) {
    const result = await page.evaluate(async ({ mode, native }) => {
      const { createModelBuilder } = await import('@nbonamy/3d')
      const { PlaneGeometry } = await import('three')
      const { grooming } = await import('@nbonamy/3d-engine-snow/grooming.js')
      const { track, stripIndices } = await import('@nbonamy/3d-engine-snow/spray.js')
      const { applyWeather, snowRendering, createSnowEngine } = await import('@nbonamy/3d-engine-snow/weather.js')
      const canvas = document.createElement('canvas')
      const engine = createSnowEngine(canvas, { mode })
      const backend = native && mode !== 'basic' ? 'webgpu' : 'webgl2'
      function check(scene) {
        if ((scene.backend ?? 'webgl2') !== backend) {
          throw Error('Expected ' + backend + ', got ' + scene.backend + ' ' + (scene.fallback ?? ''))
        }
      }
      const tile = document.createElement('canvas')
      tile.width = 1024
      tile.height = 256
      const ctx = tile.getContext('2d')
      ctx.fillStyle = '#d6dbe2'
      ctx.fillRect(0, 0, tile.width, tile.height)
      ctx.fillStyle = '#b7bdc8'
      for (let x = 0; x < tile.width; x += 4) ctx.fillRect(x, 0, 2, tile.height)
      const stripes = tile.toDataURL()
      // Larger features stay visible at the much smaller track texture scale.
      ctx.fillStyle = '#e6ecf5'
      ctx.fillRect(0, 0, tile.width, tile.height)
      ctx.fillStyle = '#b7bdc8'
      for (let x = 0; x < tile.width; x += 128) ctx.fillRect(x, 0, 45, tile.height)
      const powder = tile.toDataURL()
      const size = 256
      const sample = document.createElement('canvas')
      sample.width = sample.height = size
      const copy = sample.getContext('2d', { willReadFrequently: true })
      copy.setTransform(1, 0, 0, -1, 0, size)
      async function read(scene) {
        check(scene)
        // A WebGPU canvas presents one texture per animation frame. WebKit
        // reuses the first snapshot if several reads happen in one frame.
        if (scene.backend === 'webgpu') await new Promise(requestAnimationFrame)
        scene.render(0)
        check(scene)
        if (scene.backend === 'webgpu') {
          copy.drawImage(engine.canvas, 0, 0)
          return copy.getImageData(0, 0, size, size).data
        }
        const gl = scene.renderer.getContext()
        const pixels = new Uint8Array(size * size * 4)
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        if (gl.getError()) throw Error('Could not read the snow surface')
        return pixels
      }

      // Isolate texture from weather lighting. Red marks only the parts of
      // each track BELOW the surface. Green under the field catches holes.
      async function field(weather, shadows = false) {
        const rendering = snowRendering({ texturedTracks: false })
        const shadow = shadows && { size: 512, distance: 76, near: 0.1, far: 155 }
        Object.assign(rendering, { shadow, volumetrics: false, temporal: false })
        rendering.materials.shader = { fragment: `
          bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) {
            if (id==25. && p.y<-.025) { rgb=vec3(1.,0.,0.); return true; }
            if (id==28.) { rgb=vec3(0.,1.,0.); return true; }
            return false;
          }`, wgsl: `
          fn shadeSurface(id: u32, p: vec3f, n: vec3f, eye: vec3f, tint: vec3f, uv: vec2f) -> vec4f {
            if (id == 25u && p.y < -.025) { return vec4f(1,0,0,1); }
            if (id == 28u) { return vec4f(0,1,0,1); }
            return vec4f(0);
          }` }
        let board, skis
        const lighting = { sun: [0.85, 0.36, 0.31], sunlight: [1.2, 1, 0.8], ambient: 0.4, shadowRadius: 9.75 }
        const world = {
          build() {
            const b = createModelBuilder(64)
            board = track(b)
            skis = track(b, 1)
            const plane = new PlaneGeometry(30, 30).rotateX(-Math.PI / 2)
            // Like the rolling terrain, both triangles must take their
            // material from their shared last corner. Mark the other side
            // of the cell green so a first-corner lookup fails visibly.
            plane.setIndex([0, 2, 1, 2, 3, 1])
            b.emit(plane, [1, 1, 1, 23])
            b.emit(plane.clone().translate(0, -0.5, 0), [1, 1, 1, 28])
            // A small caster directly between the light and the centre pixel.
            if (shadows) b.box(...lighting.sun.map(x => 2 * x), 0.48, 0.48, 0.48, [1, 1, 1, 23])
            const model = b.finish()
            const { index, attributes: { pigment } } = model.geometry
            const start = 2 * stripIndices
            for (const i of [start, start + 3]) pigment.setW(index.getX(i), 28)
            return model
          },
          aperture: 0,
          environment: { resolution: 32, center: [0, 4, 0] },
          sky: 'vec3 atmosphere(vec3 d) { return vec3(.55,.65,.82); }',
          skyWGSL: 'fn atmosphere(d: vec3f, air: vec3f) -> vec3f { return vec3f(.55,.65,.82); }',
          lighting: { ...lighting },
          textures: { snow: powder, nylon: stripes, cutout: stripes },
          rendering,
        }
        if (weather) {
          const { sky, skyWGSL } = world
          applyWeather(world, { weather, multiplayer: true })
          world.sky = sky
          world.skyWGSL = skyWGSL
          world.lighting = lighting
          delete rendering.haze
        }
        const scene = await engine.load(world)
        scene.resize(size, size, 1)
        // Cover several drifts, then move in close to inspect the two strips.
        scene.camera.position.set(0, 15, 0.001)
        scene.camera.lookAt(0, 0, 0)
        const pixels = await read(scene)
        let brightness = 0
        for (let i = 0; i < pixels.length; i += 4) brightness += pixels[i] / (size * size)
        if (shadows) return { mode: scene.mode, brightness, centre: pixels[2 * size * (size + 1)] }
        // Compare adjacent blocks so film grain doesn't dominate the relief.
        let variation = 0
        for (let y = 0; y < size; y += 4)
          for (let x = 0; x < size - 4; x += 4) {
            let delta = 0
            for (let v = 0; v < 4; v++)
              for (let u = 0; u < 4; u++) {
                const p = 4 * ((y + v) * size + x + u)
                delta += pixels[p] - pixels[p + 16]
              }
            variation += Math.abs(delta)
          }
        variation /= size * (size - 4)
        if (!weather) return { mode: scene.mode, variation }
        scene.camera.position.set(0, 4, 0.001)
        scene.camera.lookAt(0, 0, 0)
        const course = { height: () => 0, depth: () => 1 }
        const r = { course, lean: 0, slip: 0, pressure: 0, board: 0, heading: 0, leg: 0 }
        for (let i = 1; i <= 42; i++) {
          const step = { ...r, travelled: i, s: (i - 21) * 0.2, time: i / 30 }
          board(scene, { ...step, ride: 'board', x: -0.65 })
          skis(scene, { ...step, ride: 'skis', x: 0.65 }, 0.22)
        }
        async function grooves(gap = false) {
          const frame = await read(scene)
          let bands = 0, red = false, holes = 0, before = false, after = false
          for (let i = 0; i < frame.length; i += 4) {
            const color = frame[i + 1]
            if (color > 100 && color > 2 * frame[i]) holes++
            const y = Math.floor(i / (size * 4))
            const hit = frame[i] > 100 && frame[i] > 2 * color
            if (hit && y === size / 4) before = true
            if (hit && y === 3 * size / 4) after = true
            if (y !== size / 2) continue
            if (hit && !red) bands++
            red = hit
          }
          return gap ? { bands, holes, before, after } : { bands, holes }
        }
        const both = await grooves()
        board(scene, { ...r, time: 0, s: 0, ride: 'board' })
        const twin = await grooves()
        skis(scene, { ...r, leg: 1, time: 0.1, s: 0, air: 1, ride: 'skis' })
        const empty = await grooves()
        // Fill and scroll the strip past a break. The groove must still
        // show up either side of the gap, never across its centre.
        const gaps = []
        for (const reason of ['air', 'ice', 'rail']) {
          board(scene, { ...r, time: 0, s: 0 })
          for (let i = 1; i <= 70; i++) {
            const s = (i - 45) * 0.2
            board(scene, { ...r, ride: 'board', x: 0, s, time: i / 30, travelled: i, [reason]: Math.abs(s) < 0.6 })
          }
          gaps.push(await grooves(true))
        }
        return { mode: scene.mode, variation, brightness, both, twin, empty, gaps }
      }
      async function render(worn, { landscape = false, day = false } = {}) {
        const rendering = snowRendering()
        Object.assign(rendering, { shadow: false, volumetrics: false, temporal: false })
        const { materials } = rendering
        materials.surfaces.push(grooming({ stadium: true }, 'sunny').surface, { id: 20 }, { id: 28 })
        if (landscape) materials.shader = { fragment: `
          bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) {
            if (id!=28.) return false;
            rgb=vec3(.8,.1,.1);
            return true;
          }`, wgsl: `
          fn shadeSurface(id: u32, p: vec3f, n: vec3f, eye: vec3f, tint: vec3f, uv: vec2f) -> vec4f {
            if (id == 28u) { return vec4f(.8,.1,.1,1); }
            return vec4f(0);
          }` }
        const world = {
          build() {
            const b = createModelBuilder(64)
            // Three adjacent strips under the same grazing light.
            for (const [x, width, id] of [[-26, 50, 21], [0, 2, 25], [2, 2, day ? 26 : 28]]) {
              const strip = new PlaneGeometry(width, 80).rotateX(-Math.PI / 2).translate(x, 0, 0)
              const { position, uv } = strip.attributes
              for (let i = 0; i < position.count; i++)
                uv.setXY(i, position.getX(i) / 15.36, -position.getZ(i) / 38.4)
              b.emit(strip, id === 26 ? [2.58, 0.16, 0.022, id] : [1, 1, 1, id])
            }
            // Same material on a baked track (ordinary UVs) and a live
            // board skid (negative U). Only the latter should show grains.
            for (const sign of [1, -1]) {
              const strip = new PlaneGeometry(3, 10).rotateX(-Math.PI / 2).translate(10 - 1.5 * sign, 0, 0)
              const { uv } = strip.attributes
              for (let i = 0; i < uv.count; i++) uv.setX(i, sign * uv.getX(i))
              b.emit(strip, [0.55, 0.59, 0.65, 20])
            }
            return b.finish()
          },
          aperture: 0,
          environment: { resolution: 32, center: [0, 4, 0] },
          lighting: day ? {
            sun: [-0.69, 0.39, 0.61], sunlight: [3.05, 2.23, 1.55],
            skyTint: [0.46, 0.658, 1.04], ambient: 0.44, exposure: 1.04,
          } : { sun: [0.85, 0.36, 0.31], ambient: 0.4 },
          textures: { snow: powder, corduroy: stripes, nylon: stripes, cutout: stripes },
          rendering,
        }
        if (worn) applyWeather(world)
        const scene = await engine.load(world)
        scene.resize(size, size, 1)
        function capture(x, y, z, target) {
          scene.camera.position.set(x, y, z)
          scene.camera.lookAt(x, 0, target)
          return read(scene)
        }
        const pixels = await capture(0, 7.6, 0.001, 0)
        const marks = !day && !landscape && await capture(10, 7.6, 0.001, 0)
        if (day && mode === 'basic') {
          // Keep the framing fixed beyond the join to the distant landscape.
          scene.camera.far = 320
          scene.camera.zoom = 240 / 7.6
          scene.camera.updateProjectionMatrix()
          return { mode: scene.mode, pixels, far: await capture(0, 240, 0.001, 0) }
        }
        // Look along the wide strip with the camera banked into a turn.
        // The distant end crosses the point where fine detail fades out.
        scene.camera.fov = 55
        scene.camera.up.set(0.08, 1, 0)
        const downhill = await capture(-26, 1.7, 3, -10)
        return { mode: scene.mode, pixels, downhill, marks }
      }
      // The visor should reflect a bright snow field below a darker sky.
      // Frame the actual helmet in its animated pose, clear of the probe.
      async function visor(environmentReflections = true) {
        const { rider } = await import('@nbonamy/3d-engine-snow/rider.js')
        const { createRun } = await import('@nbonamy/3d-engine-snow/run.js')
        const rendering = snowRendering({ ride: 'skis' })
        Object.assign(rendering, { shadow: false, volumetrics: false, temporal: false, environmentReflections })
        let player, head
        const world = {
          build() {
            const b = createModelBuilder(64)
            const register = b.skinned
            b.skinned = mesh => {
              head = mesh.skeleton.getBoneByName('head')
              register(mesh)
            }
            player = rider(b, 'skis')
            b.emit(new PlaneGeometry(120, 120).rotateX(-Math.PI / 2), [1, 1, 1, 23])
            return b.finish()
          },
          aperture: 0,
          environment: { resolution: 32, center: [0, 2, 0], exclude: 1.65 },
          sky: 'vec3 atmosphere(vec3 d) { return vec3(.09,.15,.25); }',
          skyWGSL: 'fn atmosphere(d: vec3f, air: vec3f) -> vec3f { return vec3f(.09,.15,.25); }',
          lighting: { sun: [0.8, 0.6, 0], sunlight: [3, 2.2, 1.6], ambient: 0.45 },
          textures: { snow: powder, nylon: stripes, cutout: stripes },
          rendering,
        }
        applyWeather(world)
        const scene = await engine.load(world)
        scene.resize(size, size, 1)
        player.animate(scene, createRun('freeride', { height: () => 0, launch: 16 }, 'skis'), 0)
        scene.model.skinning.update()
        const c = scene.camera
        const center = head.getWorldPosition(c.position.clone())
        center.y += 0.025
        c.position.copy(center)
        c.position.z -= 0.6
        c.lookAt(center)
        c.fov = 33
        c.updateProjectionMatrix()
        await read(scene)
        const pixels = await read(scene)
        const blue = []
        for (let y = 90; y < 166; y++) for (let x = 56; x < 200; x++) {
          const i = 4 * (y * size + x)
          if (pixels[i + 2] > pixels[i] + 45) blue.push(pixels[i + 1])
        }
        blue.sort((a, b) => a - b)
        return { mode: scene.mode, area: blue.length, range: blue[Math.floor(blue.length * .9)] - blue[Math.floor(blue.length * .1)] }
      }

      const stock = await render(false)
      const worn = await render(true)
      const custom = await render(true, { landscape: true })
      const sunny = await render(false, { day: true })
      const lit = await render(true, { day: true })
      const original = await field()
      const clear = await field('sunny')
      const fresh = await field('snow')
      const shadow = clear.mode === 'hdr' && await field('sunny', true)
      const lens = await visor()
      const reduced = lens.mode === 'hdr' && await visor(false)
      engine.dispose()
      function band(mid, frame = worn, key = 'pixels') {
        const pixels = frame[key]
        let changed = 0, red = 0, count = 0
        const rgb = [0, 0, 0]
        for (let y = 16; y < size - 16; y++) {
          for (let x = mid - 32; x < mid + 32; x++) {
            const i = 4 * (y * size + x)
            if (Math.abs(stock[key][i] - pixels[i]) > 3) changed++
            if (pixels[i] > 1.5 * pixels[i + 1]) red++
            for (let c = 0; c < 3; c++) rgb[c] += pixels[i + c]
            count++
          }
        }
        return { changed: changed / count, red: red / count, rgb: rgb.map(v => Math.round(v / count)) }
      }
      // Discontinuous texture derivatives can leave black pixels at the
      // transition from individual ridges to distant packed snow.
      let black = 0
      for (let i = 0; i < worn.downhill.length; i += 4)
        if (stock.downhill[i] > 80 && worn.downhill[i] < 12) black++
      return {
        backend,
        modes: [stock.mode, worn.mode, custom.mode, sunny.mode, lit.mode, original.mode, clear.mode, fresh.mode],
        original, clear, fresh, shadow, lens, reduced,
        snow: band(43).changed,
        track: band(128).changed,
        baked: band(64, worn, 'marks').changed,
        skid: band(192, worn, 'marks').changed,
        landscape: band(213, custom).red,
        customSnow: band(43, custom).changed,
        snowRGB: [band(43, sunny).rgb, band(43, lit).rgb],
        farRGB: lit.far && [sunny, lit].map(frame => band(43, { pixels: frame.far }).rgb),
        jacketRGB: [band(213, sunny).rgb, band(213, lit).rgb],
        black,
      }
    }, { mode, native })
    console.log(platform.name(), result)
    assert.deepEqual(errors, [])
    const expected = mode === 'auto' ? 'hdr' : 'basic'
    assert.ok(result.modes.every(m => m === expected), 'unexpected renderer fallback')
    for (const lens of [result.lens, result.reduced].filter(Boolean)) {
      assert.equal(lens.mode, expected)
      assert.ok(lens.area > 2000, 'blue visor missing from the animated skier')
      assert.ok(lens.range > 40, 'visor lost its reflective contrast')
    }
    assert.equal(result.clear.empty.holes, 0, 'terrain triangles lost their shared last-corner material')
    assert.ok(result.clear.variation < result.original.variation * 0.6, 'unbroken snow is still clumpy')
    assert.ok(result.fresh.variation > 0 && result.fresh.variation < result.clear.variation * 0.8,
      'snowfall should soften fine detail without leaving a flat colour')
    for (const field of [result.clear, result.fresh]) {
      assert.deepEqual(field.both, { bands: 3, holes: 0 })
      assert.deepEqual(field.twin, { bands: 2, holes: 0 })
      assert.deepEqual(field.empty, { bands: 0, holes: 0 })
      for (const gap of field.gaps)
        assert.deepEqual(gap, { bands: 0, holes: 0, before: true, after: true })
    }
    assert.ok(result.snow > 0.15, 'grooming still looks uniformly combed')
    assert.ok(result.snow < 0.9, 'the entire groomed surface was replaced')
    assert.ok(result.track < 0.01, 'track texture or relief changed')
    assert.ok(result.baked < 0.01, 'a baked track picked up board spray texture')
    assert.ok(result.skid > 0.15, 'the skid has no scraped snow texture')
    assert.ok(result.landscape > 0.99, 'the custom landscape shader was lost')
    assert.ok(Math.abs(result.snow - result.customSnow) < 0.01, 'a custom shader changed the grooming')
    assert.equal(result.black, 0, 'black pixels on the slope')
    const [before, after] = result.jacketRGB
    assert.ok(after[0] > after[1] && after[1] > after[2], 'the orange jacket lost its hue')
    if (expected === 'hdr') {
      assert.equal(result.shadow.mode, 'hdr')
      assert.ok(result.shadow.brightness > result.clear.brightness - 10, 'the snow shadows itself at low sun angles')
      assert.ok(result.shadow.centre < result.shadow.brightness - 20, 'the caster lost its shadow')
      assert.ok(after[0] < before[0], 'sunlit nylon still blooms')
    } else {
      const [shade, sun] = result.snowRGB
      assert.ok(sun[0] > shade[0], 'sunlit snow got darker')
      assert.ok(Math.abs(sun[0] - sun[2]) < Math.abs(shade[0] - shade[2]), 'sunlit snow still looks blue')
      const [oldFar, newFar] = result.farRGB
      assert.ok(oldFar[0] > 80 && newFar.every((v, i) => Math.abs(v - oldFar[i]) < 8),
        'local sun correction leaked onto the backdrop')
    }
  }
  if (native) {
    await checkBackend(page)
    assert.deepEqual(errors, [])
    console.log(platform.name(), 'skies, mountain, capture, loss, rebind, course change and fallback passed')
  }
} finally {
  await browser.close()
}
