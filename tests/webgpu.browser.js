import assert from 'node:assert/strict'

// Use the public snow API, a real WebGPU device and one live touch canvas.
// The rendered slope checks are shared with the pinned WebGL renderer.
export async function checkBackend(page) {
  await page.evaluate(async () => {
    const { createModelBuilder } = await import('@nbonamy/3d')
    const { rideControls } = await import('@nbonamy/3d-engine-snow/controls.js')
    const { createSnowEngine, snowRendering, applyWeather } = await import('@nbonamy/3d-engine-snow/weather.js')
    const { alpineSky, alpineSkyWGSL, mountainFaces, panoramaSky } = await import('@nbonamy/3d-engine-snow/terrain.js')
    const tile = document.createElement('canvas')
    const ctx = tile.getContext('2d')
    ctx.fillStyle = '#d2deea'
    ctx.fillRect(0, 0, tile.width, tile.height)
    const image = tile.toDataURL()
    const sun = [-.52, .43, .64]
    function slope(sky, weather = 'sunny', night = false, mountain = false) {
      const rendering = snowRendering({ texturedTracks: !mountain })
      Object.assign(rendering, { shadow: false, temporal: false, volumetrics: false })
      const textures = { snow: image, nylon: image, cutout: image, ice: image }
      if (mountain) {
        textures.cliff = textures.face = image
        mountainFaces(rendering.materials, { id: 28, texture: 'face', altitude: [-1, 1], distance: [8, 24] })
      } else textures.sky = image
      const world = {
        build() {
          const b = createModelBuilder(64)
          b.box(-1.3, 0, 0, 1, 1, 1, [.8, .9, 1, 23])
          b.box(0, 0, 0, 1, 1, 1, [.3, .7, .8, 24])
          b.box(1.3, 0, 0, 1, 1, 1, [1, 1, 1, mountain ? 28 : 23])
          return b.finish()
        },
        ...sky, aperture: 0, environment: { resolution: 32, center: [0, 4, 0] },
        lighting: { sun, sunlight: [1.2, 1, .8], ambient: .4 }, rendering, textures,
      }
      applyWeather(world, { weather, night })
      return world
    }

    const request = GPUAdapter.prototype.requestDevice
    let device
    GPUAdapter.prototype.requestDevice = async function (...args) {
      device = await request.apply(this, args)
      return device
    }
    const canvas = document.body.appendChild(document.createElement('canvas'))
    const r = { time: 1, course: {} }
    const controls = rideControls({ rider: () => r, active: () => true })
    const button = () => document.createElement('button')
    const onCanvasChange = controls.bindTouch({ canvas, jump: button(), grab: button(), spin: button() })
    const engine = createSnowEngine(canvas, { onCanvasChange })
    const alpine = { sky: alpineSky(sun, true), skyWGSL: alpineSkyWGSL(sun, true) }
    const scene = await engine.load(slope(alpine, 'sunny', false, true))
    if (scene.backend !== 'webgpu') throw Error('Mountain fallback ' + scene.fallback)
    scene.resize(320, 200, 1)
    scene.camera.position.set(0, 1, 4)
    scene.camera.lookAt(0, 0, 0)
    engine.setResolution(.5)
    const cuts = scene.uniforms.uSnowEdges.value
    let reference
    tile.width = 320
    tile.height = 200
    function capture() {
      scene.renderCapture(0)
      const { width, outputWidth } = engine.getResolution()
      ctx.drawImage(engine.canvas, 0, 0)
      const pixels = ctx.getImageData(0, 0, tile.width, tile.height).data
      let low = 255, high = 0, delta = 0
      for (let i = 0; i < pixels.length; i++) {
        if (i % 4 === 3) continue
        low = Math.min(low, pixels[i])
        high = Math.max(high, pixels[i])
        if (reference) delta += Math.abs(pixels[i] - reference[i])
      }
      if (high - low < 30) throw Error('Empty snow capture')
      const error = delta / (tile.width * tile.height * 3)
      if (error > 1) throw Error('Snow changed after fallback, mean RGB difference ' + error)
      reference = pixels
      scene.render(0)
      return [width, outputWidth, engine.getResolution().width]
    }
    window.slopeTest = {
      controls, engine, scene, canvas, cuts, capture,
      lose: () => device.destroy(),
      async reload() {
        const skies = [
          slope(panoramaSky(), 'fog', true),
          slope(panoramaSky({ haze: [.4,.6,.7], zenith: [.1,.3,.5] }), 'snow'),
          slope({ sky: alpineSky(sun), skyWGSL: alpineSkyWGSL(sun) }, 'snow', true, true),
        ]
        for (const world of skies) {
          const next = await engine.load(world)
          next.resize(320, 200, 1)
          next.render(0)
          if (next.backend !== 'webgpu') throw Error('Course fallback ' + next.fallback)
        }
        engine.dispose()
        GPUAdapter.prototype.requestDevice = request
      },
    }
  })
  const capture = () => page.evaluate(() => window.slopeTest.capture())
  assert.deepEqual(await capture(), [320, 320, 160])
  await page.mouse.move(90, 90)
  await page.mouse.down()
  await page.mouse.move(170, 90)
  assert.ok(await page.evaluate(() => window.slopeTest.controls.read().turn > .4))
  await page.evaluate(() => {
    window.slopeTest.controls.keyDown('Space')
    window.slopeTest.lose()
  })
  await page.waitForFunction(() => window.slopeTest.scene.backend === 'webgl2')
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => {
    const { engine, canvas, controls, cuts, scene } = window.slopeTest
    return {
      swapped: engine.canvas.isConnected && !canvas.isConnected,
      held: controls.read().tuck, turn: controls.read().turn, preserved: cuts === scene.uniforms.uSnowEdges.value,
    }
  }), { swapped: true, held: true, turn: 0, preserved: true })
  assert.deepEqual(await capture(), [320, 320, 160])
  await page.mouse.down()
  await page.mouse.move(70, 90)
  assert.ok(await page.evaluate(() => window.slopeTest.controls.read().turn < -.4))
  await page.mouse.up()
  await page.evaluate(() => window.slopeTest.reload())

  for (const query of ['?webgl2', '?basic', '?missing', '?denied']) {
    await page.goto(new URL(query, page.url()).href)
    const result = await page.evaluate(async () => {
      const { createModelBuilder } = await import('@nbonamy/3d')
      const { createSnowEngine } = await import('@nbonamy/3d-engine-snow/weather.js')
      let requests = 0
      const denied = { requestAdapter: async () => { requests++; return null } }
      Object.defineProperty(navigator, 'gpu', { value: location.search === '?missing' ? undefined : denied })
      const engine = createSnowEngine(document.createElement('canvas'))
      const scene = await engine.load({
        build() {
          const b = createModelBuilder(64)
          b.box(0, 0, 0, 1, 1, 1, [1, 1, 1, 11])
          return b.finish()
        },
        environment: { resolution: 32 }, rendering: { shadow: false, temporal: false, volumetrics: false },
      })
      scene.resize(160, 100, 1)
      scene.render(0)
      engine.dispose()
      return [scene.backend, scene.mode, requests]
    })
    assert.deepEqual(result, ['webgl2', query === '?basic' ? 'basic' : 'hdr', Number(query === '?denied')])
  }
}
