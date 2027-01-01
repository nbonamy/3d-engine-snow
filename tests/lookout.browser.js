import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium, webkit } from 'playwright'

// Use a real perspective camera, dialog and pointer capture. The game loop
// drives each frame explicitly, independent of OS key repeat or GPU speed.
const driver = process.argv.includes('--webkit') ? webkit : chromium
const browser = await driver.launch()
const origin = 'http://127.0.0.1:5791'
const imports = {
  three: '/node_modules/three/build/three.module.js',
  '@nbonamy/3d-engine-snow/': '/src/',
}
const errors = []

async function fixture(photos, preferAhead = false) {
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 }, hasTouch: true })
  page.on('pageerror', e => errors.push(e.message))
  await page.route(origin + '/**', route => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width">' +
        '<script type="importmap">' + JSON.stringify({ imports }) + '</script>' +
        '<link rel="stylesheet" href="/src/lookout.css"><body style="font:600 14px sans-serif">',
    })
    return route.fulfill({ path: resolve('.' + pathname) })
  })
  await page.goto(origin)
  await page.evaluate(async ({ photos, preferAhead }) => {
    const { PerspectiveCamera } = await import('three')
    const { panorama, skyline } = await import('@nbonamy/3d-engine-snow/lookout.js')
    const { survey, mountain } = await import('/tests/fixtures.js')
    const course = photos ? mountain() : survey()
    const rider = { x: 8, s: 21, y: 2400, heading: 0.1, board: 0.2, course }
    const { e, n } = course.world(rider.x, rider.s)
    const points = [
      { name: 'North ridge', at: [e - 60, n + 600], altitude: 2698 },
      { name: 'Shoulder', at: [e - 120, n + 1000], altitude: 2640 },
      { name: 'East peak', at: [e + 1500, n], altitude: 2957 },
      { name: 'Beyond far plane', at: [e, n - 4000], altitude: 2400 },
    ]
    const sample = (x, y) => y === n + 600 ? 2690 : y === n + 1000 ? 2640 : x === e + 1500 ? 2950 : 2400
    Object.assign(course.terrain, { sample, sight: 5000 }, skyline(sample, points))
    const camera = new PerspectiveCamera(55, 1, 0.2, 3000)
    const calls = window.calls = []
    let adapter
    if (photos) {
      // Only the optional host supplies a photo UI and capture callbacks.
      const ids = ['shutter', 'photo-in', 'photo-out', 'photo-home', 'close-camera', 'selfie', 'scenery']
      document.body.innerHTML = '<dialog id="lookout"><div id="camera-ui"><div id="camera-title"></div>' +
        ids.map(id => '<button id="' + id + '">' + id + '</button>').join('') + '</div></dialog>'
      adapter = {
        hasTargets: true,
        title: r => r.y + ' m',
        openAlbum: () => calls.push('album'),
        selfie: (c, r, heading, tilt, fov) => { c.fov = fov; calls.push('selfie') },
        capture: {
          reset() { this.pending = false },
          press() { this.pending = true },
          frame(r, self, camera, canvas, { covered }) {
            if (this.pending) calls.push([r === rider, self, covered(0.25, 0.75), covered(0.75, 0.75)])
            this.pending = false
          },
        },
      }
    }
    const trees = document.createElement('canvas')
    trees.getContext('2d').fillRect(0, 0, trees.width / 2, trees.height / 2)
    const view = window.view = panorama(() => rider, () => calls.push('reset'), { ...adapter, preferAhead })
    window.tick = (delta = 0.7) => {
      view.pan(delta)
      camera.aspect = innerWidth / innerHeight
      camera.near = 0.2
      view.aim(camera, [], trees)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      view.label(camera)
      return { x: camera.position.x, y: camera.position.y, n: -camera.position.z,
        heading: -camera.rotation.y, tilt: camera.rotation.x, fov: camera.fov, near: camera.near }
    }
    window.rider = rider
    window.anchor = [e, n]
  }, { photos, preferAhead })
  return page
}

try {
  const page = await fixture(false)
  const tick = delta => page.evaluate(dt => tick(dt), delta)
  const press = key => page.keyboard.press(key)
  const peak = page.getByRole('button', { name: /North ridge/ })
  const compass = () => page.textContent('#compass')
  const open = (weather = 'sunny', night = false) => page.evaluate(opts => view.open(opts), { weather, night })
  await open()
  const first = await tick()
  assert.deepEqual([first.x, first.n], await page.evaluate(() => anchor))
  assert.equal(first.y, 2402.5)
  assert.equal(first.fov, 48)
  assert.equal(first.near, 38 / 48)
  assert.match(await compass(), /N +354°/)
  assert.match(await peak.innerText(), /2,698 m.*603 m away/)
  assert.equal(await page.locator('#skyline button:visible').count(), 2, 'show both peaks at adjacent bearings')
  assert.equal(await page.locator('#skyline button').count(), 3, 'cycle only through peaks within camera range')
  assert.equal(await page.locator('#peak-photo').count(), 0)
  await press('f')
  assert.equal(await page.evaluate(() => view.isPhoto()), false)
  await page.keyboard.down('ArrowRight')
  const moving = await tick(0.08)
  assert.ok(moving.heading > first.heading && (await tick(0.1)).heading > moving.heading)
  await page.keyboard.up('ArrowRight')
  const turned = await tick()
  await press('ArrowLeft')
  assert.ok((await tick()).heading < turned.heading)
  await peak.click()
  assert.notEqual((await tick(0.04)).heading, first.heading)
  assert.equal((await tick()).heading, first.heading)
  await page.tap('#peak-right')
  assert.ok((await tick(0.12)).heading > first.heading)
  assert.equal((await tick()).heading, Math.PI / 2)
  assert.match(await compass(), /E +090°/)
  assert.match(await page.locator('#skyline button:visible').innerText(), /1.5 km away/)
  await page.click('#peak-plus')
  assert.equal((await tick()).fov, 48 / 1.3)
  await page.mouse.move(300, 450)
  await page.mouse.down()
  await page.mouse.move(580, 475, { steps: 4 })
  await page.mouse.up()
  assert.ok((await tick(0.016)).heading > (await tick()).heading)
  for (const [deltaY, fov] of [[-5000, 13], [5000, 75]]) {
    await page.evaluate(deltaY => document.querySelector('#lookout').dispatchEvent(new WheelEvent('wheel', { deltaY })), deltaY)
    assert.equal((await tick()).fov, fov)
  }
  if (driver === chromium) {
    const touch = await page.context().newCDPSession(page)
    const gesture = (type, xs) => touch.send('Input.dispatchTouchEvent', {
      type, touchPoints: xs.map((x, id) => ({ id, x, y: 460 })),
    })
    await gesture('touchStart', [300, 600])
    await gesture('touchMove', [150, 750])
    await gesture('touchEnd', [])
    assert.equal((await tick()).fov, 37.5)
  }
  await press('v')
  assert.equal(await page.isVisible('#lookout'), false)
  for (const [weather, night] of [['fog', false], ['snow', false], ['sunny', true]]) {
    await open(weather, night)
    assert.equal((await tick()).heading, 0.7)
    assert.equal(await page.locator('#skyline button').count(), 0)
    assert.equal(await page.isVisible('#peak-right'), false)
    await press('Escape')
  }
  await open()
  for (const [width, height] of [[390, 844], [512, 300]]) {
    await page.setViewportSize({ width, height })
    await tick()
    const box = await peak.boundingBox({ timeout: 1000 })
    assert.ok(box && Math.abs(box.x + box.width / 2 - width / 2) < 1, 'centred on ' + width + '×' + height)
    const bearing = await page.locator('#compass').boundingBox()
    assert.ok(box.y > bearing.y + bearing.height, 'the compass clears the centred label')
    const tools = await page.locator('#peak-tools').boundingBox()
    assert.ok(tools.x >= 0 && tools.x + tools.width <= width)
  }
  await page.tap('#back-to-snow')
  assert.ok(!await page.isVisible('#lookout'))
  assert.deepEqual(await page.evaluate(() => [rider.x, rider.s, rider.y, rider.heading]), [8, 21, 2400, 0.1])

  // From a high start, even a summit straight ahead can project behind
  // the bottom toolbar in landscape. Reframe on entry, never while panning.
  await page.evaluate(() => {
    const [e, n] = anchor
    const at = [e + 1500 * Math.sin(0.7), n + 1500 * Math.cos(0.7)]
    rider.course.terrain.peaks = [{ name: 'Lower peak', altitude: 2100, height: 2100, at }]
    rider.course.terrain.sample = () => 1800
  })
  await open()
  await tick()
  const low = page.getByRole('button', { name: /Lower peak/ })
  assert.ok(await low.isVisible(), 'frame a lower summit above the toolbar')
  await page.keyboard.down('ArrowUp')
  await tick(0.5)
  await page.keyboard.up('ArrowUp')
  await tick()
  assert.ok(!await low.isVisible())
  // Multiplayer keeps the simulation running with the overlay open.
  await page.evaluate(() => { rider.s += 6 })
  const moved = await tick()
  assert.ok(moved.x > first.x && moved.n > first.n)
  assert.ok(!await low.isVisible(), 'survey updates must keep the player’s chosen tilt')
  await page.close()

  // An expedition can start on a dome with a nearby shoulder behind
  // the rider. The resort still opens centred on the nearest summit.
  const expedition = await fixture(false, true)
  const start = await expedition.evaluate(() => {
    const [e, n] = anchor
    const site = (name, distance, height) => ({
      name, height, altitude: height,
      at: [e + distance * Math.sin(0.7), n + distance * Math.cos(0.7)],
    })
    rider.course.terrain.peaks = [site('Shoulder', -669, 2450), site('Valley', 2500, 1900)]
    rider.course.terrain.sample = () => 1800
    view.open({ weather: 'sunny' })
    return tick()
  })
  assert.equal(start.heading, 0.7)
  assert.ok(Math.abs(start.tilt - Math.atan2(1900 - start.y, 2500)) < 1e-8, 'frame the distant ridge below the horizon')
  assert.match(await expedition.locator('#skyline button:visible').innerText(), /Valley/)
  await expedition.tap('#peak-right')
  await expedition.evaluate(() => tick())
  assert.match(await expedition.locator('#skyline button:visible').innerText(), /Shoulder/)
  await expedition.close()

  // The valley can put several distinct summits at almost the same bearing.
  // Keep the text clear of the other labels and every dot on its own peak.
  const cluster = await fixture(false, true)
  await cluster.setViewportSize({ width: 1440, height: 900 })
  await cluster.evaluate(() => {
    const [e, n] = anchor
    const f = 450 / Math.tan(24 * Math.PI / 180)
    window.sites = [
      [570, 620], [744, 590], [747, 590], [768, 585], [776, 627],
      [818, 520], [880, 491], [920, 615], [955, 450], [1101, 461],
    ]
    rider.course.terrain.peaks = sites.map(([x, y], i) => {
      const dx = x - 720
      return {
        name: 'Mountain pass ' + i, altitude: 2400, height: 2402.5 + 450 - y,
        at: [e + dx * Math.cos(0.7) + f * Math.sin(0.7), n - dx * Math.sin(0.7) + f * Math.cos(0.7)],
      }
    })
    rider.course.terrain.sample = () => 1800
    view.open({ weather: 'sunny' })
    tick()
  })
  const positions = () => cluster.evaluate(() => [...document.querySelectorAll('#skyline button:not([hidden])')].map(pin => {
    const { x, y, width, height } = pin.getBoundingClientRect()
    const dot = getComputedStyle(pin, '::after')
    const line = getComputedStyle(pin, '::before')
    const angle = parseFloat(line.rotate) * Math.PI / 180
    const id = Number(pin.querySelector('strong').textContent.split(' ').pop())
    return {
      x, y, width, height, id, site: sites[id],
      dotX: x + parseFloat(dot.left), dotY: y + parseFloat(dot.top),
      endX: x + width / 2 - parseFloat(line.height) * Math.sin(angle),
      endY: y + parseFloat(line.top) + parseFloat(line.height) * Math.cos(angle),
    }
  }))
  const labels = await positions()
  assert.equal(labels.length, 10, 'fit the whole cluster in the available sky')
  for (const p of labels) {
    assert.ok(Math.hypot(p.dotX - p.site[0], p.dotY - p.site[1]) < 1)
    assert.ok(Math.hypot(p.dotX - p.endX, p.dotY - p.endY) < 1)
    assert.ok(p.x >= 0 && p.x + p.width <= 1440 && p.y >= 0 && p.y + p.height <= 900)
    for (const q of labels) {
      if (p === q) continue
      assert.ok(p.x + p.width < q.x || q.x + q.width < p.x || p.y + p.height < q.y || q.y + q.height < p.y)
      assert.ok(q.dotX < p.x || q.dotX > p.x + p.width || q.dotY < p.y || q.dotY > p.y + p.height)
    }
  }
  assert.ok(new Set(labels.map(p => Math.round(p.dotY - p.y - p.height))).size >= 3)
  // Follow the summit, preserving the length and direction of its line
  // through slow drags, large frame steps and a reversal at the edge.
  await cluster.mouse.move(1100, 100)
  await cluster.mouse.down()
  for (const [x, y] of [[1000, 100], [800, 100], [370, 140], [800, 100], [1100, 100]]) {
    await cluster.mouse.move(x, y)
    await cluster.evaluate(x => {
      // Multiplayer can move the observer enough to refresh sightlines mid-drag.
      if (x === 370) rider.s += 6
      tick()
    }, x)
    const current = await positions()
    if (x === 1100) assert.equal(current.length, labels.length)
    else if (x === 370) assert.ok(current.length > 0 && current.length < labels.length)
    else assert.ok(current.length >= 9)
    for (const p of current) {
      const start = labels.find(q => q.id === p.id)
      assert.ok(Math.abs((p.x - p.dotX) - (start.x - start.dotX)) < 1, 'keep horizontal offset')
      assert.ok(Math.abs((p.y - p.dotY) - (start.y - start.dotY)) < 1, 'keep vertical offset')
    }
  }
  await cluster.mouse.up()
  // Tapping an offset label should centre the dot, even next to another peak.
  await cluster.getByRole('button', { name: /Mountain pass 2/ }).tap()
  await cluster.evaluate(() => tick())
  for (const [width, height] of [[1440, 900], [390, 844], [512, 300]]) {
    await cluster.setViewportSize({ width, height })
    await cluster.evaluate(() => tick())
    const visible = await positions()
    const selected = visible.find(p => p.id === 2)
    assert.ok(selected && Math.hypot(selected.dotX - width / 2, selected.dotY - height / 2) < 1)
    const compass = await cluster.locator('#compass').boundingBox()
    const toolbar = await cluster.locator('#peak-tools').boundingBox()
    for (const p of visible) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.width <= width && p.y + p.height <= height)
      for (const q of [compass, toolbar]) {
        assert.ok(p.x + p.width < q.x || q.x + q.width < p.x || p.y + p.height < q.y || q.y + q.height < p.y)
      }
    }
  }
  await cluster.close()

  const photo = await fixture(true)
  await photo.evaluate(() => view.open({ weather: 'sunny' }))
  const before = await photo.evaluate(() => tick())
  await photo.keyboard.press('f')
  assert.deepEqual(await photo.evaluate(() => tick()), before)
  assert.equal(await photo.textContent('#camera-title'), '2400 m')
  await photo.keyboard.press('x')
  await photo.keyboard.press('Space')
  assert.equal(await photo.evaluate(() => view.capturing), true)
  assert.equal((await photo.evaluate(() => tick())).fov, 46)
  assert.equal(await photo.evaluate(() => view.capturing), false)
  await photo.keyboard.press('b')
  assert.deepEqual(await photo.evaluate(() => calls), ['reset', 'selfie', [true, true, true, false], 'album'])
  await photo.keyboard.press('f')
  assert.ok(!await photo.isVisible('#lookout'))
  assert.deepEqual(errors, [])
  console.log(driver.name(), 'panorama, projected and open terrain, labels, controls, weather and photo hooks passed')
} finally {
  await browser.close()
}
