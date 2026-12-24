import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { followCamera } from '@nbonamy/3d-engine-snow/camera.js'
import { createRun } from '@nbonamy/3d-engine-snow/run.js'
import { course, mountain, survey } from './fixtures.js'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' expected ' + b)

function scene(aspect = 1.8) {
  return {
    camera: new PerspectiveCamera(53, aspect),
    resets: 0,
    reset() { this.resets++ },
    setShadowCenter(...p) { this.shadow = p },
  }
}

test('the portrait multiplayer chase keeps the original smoothing, zoom and shoulder offset', () => {
  const view = scene(0.5)
  const r = createRun('race', course())
  const follow = followCamera({ course: r.course, multiplayer: true })
  assert.equal(follow.begin(view, r), r)
  follow.update(view, r, r, 0, 1 / 60, { x: 0.9 })
  Object.assign(r, { time: 0.3, x: 1, s: 5, y: -1.25, heading: 0.4, lean: 0.7, tuck: 0.8, pressure: 0.5, boost: 0.9, speed: 20 })
  follow.update(view, r, follow.begin(view, r), 0.3, 1 / 60, { x: 0.2 })
  const { position, rotation, fov } = view.camera
  // Reference frame from the original chase camera, including both riders.
  near(position.x, 0.8654179990978674)
  near(position.y, 1.216030486061311)
  near(position.z, 1.7441219442452436)
  near(rotation.x, -0.2585153161623773)
  near(rotation.y, 0.03924634389824484)
  near(rotation.z, 0.0037499169538847375)
  near(fov, 65.81635682059236)
  assert.equal(rotation.order, 'YXZ')
  follow.begin(view, createRun('race', r.course))
  assert.equal(view.resets, 1)
})

test('the camera, shadow, terrain window and headlamp share the projected frame', () => {
  const r = createRun('freeride', survey(), 'skis')
  const view = scene()
  const follow = followCamera({ course: r.course, ride: r.ride, gradeFactor: 0.74 })
  const pose = follow.begin(view, r)
  assert.deepEqual([pose.x, pose.s, pose.heading, pose.board], [20, -40, 0.6, 0.6])
  assert.equal(pose.course.height, r.course.ground)
  assert.equal(r.x, 0)
  assert.equal(follow.project({ ...r, heading: 1 }).heading, 1.6)
  let windowArgs
  const tiles = follow.update(view, r, pose, 0, 1 / 60, null, (...args) => {
    windowArgs = args
    return 17
  })
  const { position } = view.camera
  assert.equal(tiles, 17)
  assert.deepEqual(windowArgs, [r.s, r.x, position.x, -position.z, 0, r.course])
  assert.ok(position.y >= r.course.ground(position.x, -position.z) + 0.78)
  near(view.shadow[0], 20 + 10 * Math.sin(0.6))
  near(view.shadow[2], 40 - 10 * Math.cos(0.6))
  const lamp = new Vector3()
  const beam = new Vector3()
  follow.aimLamp({ lamps: { value: [lamp] }, fixtureDirection: { value: [beam] } }, r, pose)
  near(lamp.y, r.y + 1.6)
  near(lamp.x, pose.x + 0.38 * Math.sin(0.6))
  near(beam.length(), 1)
  near(Math.atan2(beam.x, -beam.z), 0.6)
  assert.ok(beam.y < -0.3)
})

test('southbound progress keeps the view continuous, while a new leg or view key resets it', () => {
  const r = createRun('explore', mountain())
  const view = scene()
  const follow = followCamera({ course: r.course, clearValley: true })
  for (let i = 0; i < 10; i++) {
    r.time = i / 60
    r.travelled = i
    r.s = 100 - i
    r.y = r.course.height(r.x, r.s)
    follow.update(view, r, follow.begin(view, r), r.time, 1 / 60)
    near(view.shadow[2], -r.s + 10)
  }
  assert.equal(view.resets, 0)
  Object.assign(r, { leg: 1, heading: Math.PI / 2 })
  follow.update(view, r, follow.begin(view, r), r.time, 1 / 60)
  assert.equal(view.resets, 1)
  assert.ok(view.camera.position.x < r.x - 3)
  for (const key of [true, true, false, 'ridge', 'summit', 'summit', undefined]) follow.begin(view, r, key)
  assert.equal(view.resets, 6)
})
