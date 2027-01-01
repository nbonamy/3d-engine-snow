import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BufferAttribute, PlaneGeometry, Vector3 } from 'three'
import { createModelBuilder } from '@nbonamy/3d'
import { relief, terrainEnd } from '@nbonamy/3d-engine-snow/terrain.js'
import { track } from '@nbonamy/3d-engine-snow/spray.js'
import { crestVertices, skyline, staticScenery, unobstructed, visiblePeaks } from '@nbonamy/3d-engine-snow/lookout.js'
import { placeLabels, planLabels } from '../src/labels.js'
import { mountain, survey } from './fixtures.js'

const terrain = mountain().terrain

test('nearby summits use different heights and keep their markers inside the view', () => {
  const screen = { width: 1024, top: 8, bottom: 750, stem: 42, obstacles: [] }
  const pins = [500, 617, 630, 641, 962, 20].map(x => ({ x, y: 400, half: 90, height: 55 }))
  const boxes = placeLabels(pins, screen)
  assert.equal(boxes.length, pins.length)
  assert.equal(boxes[0].x, pins[0].x)
  assert.equal(boxes[1].x, pins[1].x)
  assert.ok(boxes[1].bottom < boxes[0].top)
  for (const box of boxes) {
    assert.ok(box.left >= 0 && box.right <= screen.width)
    assert.ok(box.top >= screen.top && box.bottom <= screen.bottom)
    // Sample the connector all the way from label to summit.
    for (let i = 0; i <= 100; i++) {
      const x = box.x + (box.pin.x - box.x) * i / 100
      const y = box.y + (box.pin.y - box.y) * i / 100
      assert.ok(!boxes.some(b => b !== box && x > b.left && x < b.right && y > b.top && y < b.bottom))
    }
  }
})

test('panning reserves existing label positions before adding a new peak', () => {
  const screen = { width: 940, top: 8, bottom: 720, stem: 42, obstacles: [] }
  const peak = { x: 400, y: 350, half: 80, height: 55 }
  const neighbour = { ...peak, x: 510 }
  const original = placeLabels([peak, neighbour], screen)
  for (const { pin, x, y } of original) pin.slot = { offset: x - pin.x, rise: pin.y - y }
  const shifted = { ...neighbour, x: 180, y: 420 }
  const arriving = { ...peak, x: 65, y: 355, slot: null }
  for (const pins of [[shifted], [arriving, shifted]]) {
    const boxes = placeLabels(pins, screen)
    assert.equal(boxes.length, pins.length)
    const box = boxes.find(b => b.pin === shifted)
    assert.equal(box.x - shifted.x, neighbour.slot.offset)
    assert.equal(shifted.y - box.y, neighbour.slot.rise)
  }
})

test('peaks entering together share a layout across the ±180° bearing seam', () => {
  const screen = { width: 1024, height: 768, top: 8, bottom: 760, stem: 42, obstacles: [] }
  const peaks = [175, -175].map(degrees => ({
    heading: degrees * Math.PI / 180, tilt: 0, label: { half: 86, height: 55, y: 380 },
  }))
  planLabels(peaks, screen, 48)
  // The lens spreads two labels apart near the edge. Both must still
  // fit as the peaks approach the centre and appear closer together.
  const pins = peaks.map(p => p.label)
  for (const [left, right] of [[740, 917], [437, 587]]) {
    pins[0].x = left
    pins[1].x = right
    const boxes = placeLabels(pins, screen)
    assert.equal(boxes.length, 2)
    assert.ok(boxes[0].right <= boxes[1].left || boxes[0].bottom < boxes[1].top || boxes[1].bottom < boxes[0].top)
    for (const { pin, x, y } of boxes) pin.slot = { offset: x - pin.x, rise: pin.y - y }
  }
})

test('a tightly packed ridge stays readable as it approaches the screen edge', () => {
  const screen = { width: 1440, height: 900, top: 8, bottom: 892, stem: 42, obstacles: [] }
  const pins = [
    [964, 451, 88], [1110, 462, 90.5], [889, 491, 87.5], [824, 523, 89.5], [903, 530, 86],
    [997, 568, 96.5], [766, 578, 86], [784, 580, 87.5], [765, 582, 93], [598, 602, 87],
  ].map(([x, y, half]) => ({ x, y, half, height: 55 }))
  const boxes = placeLabels(pins, screen)
  assert.equal(boxes.length, pins.length)
  for (const { pin, x, y } of boxes) {
    pin.slot = { offset: x - pin.x, rise: pin.y - y }
    pin.x -= 500
  }
  assert.equal(placeLabels(pins, screen).length, pins.length)
})

// Capture the actual moving terrain without player geometry or a GPU.
function mesh(course) {
  let geometry
  const setup = relief({ emit(grid) { geometry = grid } }, course, 0)
  const { vertex, first } = terrainEnd(0, course.terrain)
  const { position } = geometry.attributes
  assert.equal(position.count, vertex)
  assert.equal(geometry.index.count, first)
  for (const [name, size] of [['pigment', 4], ['uv', 2]]) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(vertex * size), size))
  }
  return { position, faces: geometry.index.array, draw: setup({ geometry }) }
}

test('the far mesh follows an unnamed ridge without splitting a shared edge twice', () => {
  // At this distance the mesh uses 64 m cells. The arête is halfway
  // between two grid lines at eastings 2,880 m and 2,944 m.
  const sample = (e, n, land) => land ? 0 : 2400 + 300 * Math.max(0, 1 - Math.abs(e - 2912) / 320)
  const detail = { ...terrain, sample, ridges: skyline(sample).ridges }
  const { draw, faces, position } = mesh({ terrain: detail, ground: sample })
  for (const e of [0, 270, -40]) {
    draw(e, 0)
    const ridge = new Set()
    for (const i of faces) {
      if (position.getX(i) === 2912 && position.getZ(i) === 0) ridge.add(i)
    }
    assert.equal(ridge.size, 1)
    assert.equal(position.getY([...ridge][0]), 2700)
  }
})

test('a high viewpoint can refine lower ridges within the same mesh budget', () => {
  const sample = (e, n, land) => land ? 0 : 1600 + 300 * Math.max(0, 1 - Math.abs(e - 2912) / 320)
  const normal = skyline(sample)
  const high = skyline(sample, [], { ridgeFloor: 1500 })
  const heights = []
  for (const shape of [normal, high]) {
    const detail = { ...terrain, sample, ...shape }
    const { draw, faces, position } = mesh({ terrain: detail, ground: sample })
    draw(0, 0)
    const ridge = new Set()
    for (const i of faces) {
      if (position.getX(i) === 2912 && position.getZ(i) === 0) ridge.add(position.getY(i))
    }
    heights.push([...ridge])
  }
  assert.deepEqual(heights, [[], [1900]])
  assert.deepEqual(terrainEnd(0, normal), terrainEnd(0, high))
})

test('scrolling a summit survey reuses samples and matches a full ridge rebuild after teleports', () => {
  const ground = (e, n, land) => land ? 0 : 2800 + 60 * Math.cos(e / 54) + 35 * Math.sin(n / 75)
  const points = [{ at: [-3600.25, 875.75] }, { at: [8580.5, -31.125] }]
  function grid(summit) {
    let queries = 0
    const shape = skyline((e, n) => { queries++; return ground(e, n) }, points, { summit })
    const model = mesh({ terrain: { ...terrain, sample: ground, ...shape }, ground })
    return { ...model, count: () => queries }
  }
  // Keep the fixed patch outside both views so only the sampling strategy differs.
  const fresh = grid(), rolling = grid([80000, 80000])
  for (const [e, n] of [[0, 0], [270, 0], [-600, 900], [32768, -16384], [0, 0]]) {
    rolling.draw(e, n)
    fresh.draw(e, n)
    assert.deepEqual(rolling.faces, fresh.faces)
    assert.deepEqual(rolling.position.array, fresh.position.array)
    if (e === 270) assert.ok(rolling.count() < fresh.count() * 0.8)
  }
})

test('crest samples meet exactly on both sides of a moving terrain rim', () => {
  for (const step of [4,8,16,32,64,128,256]) {
    const h = 2748
    for (const [e,n] of [[0.38,4.76],[126.92,0.65],[128.6,64.9],[62,128.8],[-1,-1]]) {
      const peaks = [{ at:[e*step,n*step], height:h }]
      const fine = crestVertices(peaks, {x:0,y:0,step}, 128)
      const coarse = crestVertices(peaks, {x:-64*step,y:-64*step,step:step*2}, 128)
      const i = Math.round(e/2), j = Math.round(n/2)
      const pt = fine.get(2*i+2*j*129)
      assert.equal(pt.height, h)
      assert.deepEqual(pt, coarse.get((i+32)+(j+32)*129))
      const [di,dj] = i===0 || i===64 ? [0,j===64 ? -1 : 1] : [i===64 ? -1 : 1,0]
      const mid = fine.get(2*i+di+(2*j+dj)*129)
      assert.equal(mid.e, (pt.e + (i+di)*step*2)/2)
      assert.equal(mid.n, (pt.n + (j+dj)*step*2)/2)
    }
  }
})

test('only the opaque parts of a tree hide the panorama behind it', () => {
  const tree = new PlaneGeometry(4, 4).translate(0, 0, -5)
  tree.setAttribute('pigment', new BufferAttribute(new Float32Array(16).fill(22), 4))
  const fir = { at: [-2, 10], height: 2 }
  const gap = { at: [2, 10], height: 2 }
  const above = { at: [0, 10], height: 5 }
  const visible = unobstructed([fir, gap, above], new Vector3(), [tree], (u, v) => u < 0.5 && v > 0.5)
  assert.deepEqual(visible, [gap, above])
})

test('label altitudes stay independent of the sampled crest and the finest ring supplies its pin', () => {
  const at = [158, 234]
  const point = { at, name: 'Pass', altitude: 2700 }
  const sample = (e, n) => 2620 + 0.1 * n
  const shape = skyline(sample, [point])
  const [peak] = shape.peaks
  assert.equal(peak.height, sample(...at))
  assert.equal(point.height, undefined)
  const patch = (step, x = 0) => shape.crests({ x, y: 0, step }, 128)
  assert.equal(patch(2), undefined)
  patch(64)
  const coarse = shape.pinAt(peak)
  assert.notDeepEqual(coarse, at)
  patch(4)
  assert.deepEqual(shape.pinAt(peak), at)
  patch(4, 600)
  assert.deepEqual(shape.pinAt(peak), coarse)
  const [visible] = visiblePeaks({ ...shape, sample, sight: 500 }, 0, 0, 2622)
  assert.equal(visible.distance, Math.hypot(...at))
  assert.equal(visible.altitude, point.altitude)
  assert.equal(visible.heading, Math.atan2(...coarse))
  assert.equal(visible.tilt, Math.atan2(peak.height - 2622, Math.hypot(...coarse)))
  patch(64, 900)
  assert.deepEqual(shape.pinAt(peak), at)
})

test('visibility uses 3D range, relief and the shoulder tolerance on the final approach', () => {
  const peak = { at: [0, 550], height: 2550 }
  const peaks = [peak, { at: [0, 44], height: 2401 }, { at: [0, -540], height: 2600 }]
  const look = at => visiblePeaks({
    peaks, sight: 572,
    sample: (e, n) => Math.abs(n - at) < 4 ? 2400 + 150 * n / 550 + 2.2 : 2400,
  }, 0, 0, 2400)
  assert.deepEqual(look(274), [])
  assert.deepEqual(look(493).map(p => p.at), [peak.at])
})

test('a raised landmark clears a ridge without lifting the rock underneath', () => {
  const at = [0, 1000]
  const sample = (e, n) => n === 1000 ? 3830 : Math.abs(n - 500) < 10 ? 3818 : 3400
  const point = { at, name: 'Terrace', altitude: 3842, offset: 12 }
  const shape = skyline(sample, [{ at }, point], { summit: at })
  const view = { ...shape, sample, sight: 1500 }
  const peaks = visiblePeaks(view, 0, 0, 3800)
  assert.equal(peaks.length, 1)
  assert.equal(peaks[0].name, point.name)
  assert.equal(peaks[0].height, 3842)
  assert.equal(peaks[0].tilt, Math.atan2(42, 1000))
  assert.equal(peaks[0].distance, 1000)
  assert.deepEqual(visiblePeaks({ ...view, sight: 1000.5 }, 0, 0, 3800), [])
  assert.equal(shape.peaks[1].height, 3830)
  assert.equal(shape.crests({ step: 64, x: -4096, y: -4096 }, 128), undefined)
})

test('a fixed summit stays clear of moving crest and midpoint overrides', () => {
  const summit = [2912, 0]
  const sample = (e, n, land) => land ? 0 : 3200 + 300 * Math.max(0, 1 - Math.abs(e - summit[0]) / 320)
  const points = [{ at: summit }, { at: [4096, 0] }]
  const shape = skyline(sample, points, { summit })
  const c = survey()
  Object.assign(c.terrain, shape, { summit, sample })
  c.ground = sample
  const b = createModelBuilder(64)
  const setup = relief(b, c, 0)
  const model = b.finish()
  const draw = setup(model)
  const { position } = model.geometry.attributes
  const { vertex } = terrainEnd(0, c.terrain)
  for (const e of [0, 280, -300]) {
    draw(e, 0)
    const pins = new Set()
    for (const i of model.geometry.index.array) {
      if (position.getX(i) === summit[0] && position.getZ(i) === 0 && position.getY(i) === 3500) pins.add(i)
    }
    assert.equal(pins.size, 1)
    assert.ok([...pins][0] >= vertex)
    assert.deepEqual(shape.pinAt(shape.peaks[0]), summit)
  }
  const crests = shape.crests({ step: 64, x: 0, y: -4096 }, 128)
  assert.equal(crests.size, 1)
  assert.deepEqual([...crests.values()][0], { e: 4096, n: 0, height: 3200 })
})

test('expedition sightlines use just the static scenery between the snow mesh and movable parts', () => {
  const c = survey()
  c.terrain.summit = [1000, 2000]
  const b = createModelBuilder(64)
  track(b, 0)
  track(b, 1)
  relief(b, c, 2)
  b.box(0, 0, -6, 2, 2, 2, [1, 1, 1, 8])
  b.movable({ x: 0, z: 0 }, () => b.box(4, 0, -4, 2, 2, 2, [1, 1, 1, 8]))
  const model = b.finish()
  const tiles = staticScenery(model, 2, c.terrain)
  assert.equal(tiles[0].index.array.length, 36)
  assert.equal(tiles[0].index.array.buffer, model.geometry.index.array.buffer)
  const hidden = { at: [0, 80], height: 0 }
  const visible = { at: [80, 80], height: 0 }
  const near = { at: [0, 4], height: 0 }
  const embedded = { at: [0, 5.2], height: 0, subjectRadius: 0.35 }
  const peaks = [hidden, visible, near, embedded]
  assert.deepEqual(unobstructed(peaks, new Vector3(), tiles), [visible, near, embedded])
})
