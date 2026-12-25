import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// Serve only the fixture and its installed modules. No game, assets or server.
const browser = await chromium.launch({
  args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader'],
})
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
    '@nbonamy/3d': '/node_modules/@nbonamy/3d/engine/index.js',
    '@nbonamy/3d-engine-snow/': '/src/',
  }
  await page.route('http://snow.test/**', route => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<script type="importmap">' + JSON.stringify({ imports }) + '</script>',
    })
    return route.fulfill({ path: '.' + pathname })
  })
  await page.goto('http://snow.test/')
  for (const mode of ['auto', 'basic']) {
    const result = await page.evaluate(async (mode) => {
      const { createEngine, createModelBuilder } = await import('@nbonamy/3d')
      const { PlaneGeometry } = await import('three')
      const { grooming } = await import('@nbonamy/3d-engine-snow/grooming.js')
      const { applyWeather, snowRendering } = await import('@nbonamy/3d-engine-snow/weather.js')
      const canvas = document.createElement('canvas')
      const engine = createEngine(canvas, { mode })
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
      async function render(worn, { landscape = false, day = false } = {}) {
        const rendering = snowRendering()
        Object.assign(rendering, { shadow: false, volumetrics: false, temporal: false })
        const { materials } = rendering
        materials.surfaces.push(grooming({ stadium: true }, 'sunny').surface, { id: 28 })
        if (landscape) materials.shader = { fragment: `
          bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) {
            if (id!=28.) return false;
            rgb=vec3(.8,.1,.1);
            return true;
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
        const gl = scene.renderer.getContext()
        function capture(x, y, z, target) {
          scene.camera.position.set(x, y, z)
          scene.camera.lookAt(x, 0, target)
          scene.render(0)
          const pixels = new Uint8Array(size * size * 4)
          gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          if (gl.getError()) throw Error('Could not read the snow surface')
          return pixels
        }
        const pixels = capture(0, 7.6, 0.001, 0)
        if (day && mode === 'basic') {
          // Keep the framing fixed beyond the join to the distant landscape.
          scene.camera.far = 320
          scene.camera.zoom = 240 / 7.6
          scene.camera.updateProjectionMatrix()
          return { mode: scene.mode, pixels, far: capture(0, 240, 0.001, 0) }
        }
        // Look along the wide strip with the camera banked into a turn.
        // The distant end crosses the point where fine detail fades out.
        scene.camera.fov = 55
        scene.camera.up.set(0.08, 1, 0)
        const downhill = capture(-26, 1.7, 3, -10)
        return { mode: scene.mode, pixels, downhill }
      }
      const stock = await render(false)
      const worn = await render(true)
      const custom = await render(true, { landscape: true })
      const sunny = await render(false, { day: true })
      const lit = await render(true, { day: true })
      engine.dispose()
      function band(mid, frame = worn) {
        let changed = 0, red = 0, count = 0
        const rgb = [0, 0, 0]
        for (let y = 16; y < size - 16; y++) {
          for (let x = mid - 32; x < mid + 32; x++) {
            const i = 4 * (y * size + x)
            if (Math.abs(stock.pixels[i] - frame.pixels[i]) > 3) changed++
            if (frame.pixels[i] > 1.5 * frame.pixels[i + 1]) red++
            for (let c = 0; c < 3; c++) rgb[c] += frame.pixels[i + c]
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
        modes: [stock.mode, worn.mode, custom.mode, sunny.mode, lit.mode],
        snow: band(43).changed,
        track: band(128).changed,
        landscape: band(213, custom).red,
        customSnow: band(43, custom).changed,
        snowRGB: [band(43, sunny).rgb, band(43, lit).rgb],
        farRGB: lit.far && [sunny, lit].map(frame => band(43, { pixels: frame.far }).rgb),
        jacketRGB: [band(213, sunny).rgb, band(213, lit).rgb],
        black,
      }
    }, mode)
    console.log(result)
    assert.deepEqual(errors, [])
    const expected = mode === 'auto' ? 'hdr' : 'basic'
    assert.ok(result.modes.every(m => m === expected), 'unexpected renderer fallback')
    assert.ok(result.snow > 0.15, 'grooming still looks uniformly combed')
    assert.ok(result.snow < 0.9, 'the entire groomed surface was replaced')
    assert.ok(result.track < 0.01, 'track texture or relief changed')
    assert.ok(result.landscape > 0.99, 'the custom landscape shader was lost')
    assert.ok(Math.abs(result.snow - result.customSnow) < 0.01, 'a custom shader changed the grooming')
    assert.equal(result.black, 0, 'black pixels on the slope')
    const [before, after] = result.jacketRGB
    assert.ok(after[0] > after[1] && after[1] > after[2], 'the orange jacket lost its hue')
    if (expected === 'hdr') {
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
} finally {
  await browser.close()
}
