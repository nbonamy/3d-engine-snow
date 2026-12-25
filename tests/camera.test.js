import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { cameraModes, followCamera, nextCameraMode } from '@nbonamy/3d-engine-snow/camera.js'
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

test('the three riding cameras cycle in order and unknown preferences fall back to Follow', () => {
  assert.deepEqual(cameraModes, ['follow', 'wide', 'first-person'])
  assert.ok(Object.isFrozen(cameraModes))
  assert.deepEqual(cameraModes.map(nextCameraMode), ['wide', 'first-person', 'follow'])
  assert.equal(nextCameraMode('obsolete'), 'follow')
  const view = scene()
  const r = createRun('race', course())
  const follow = followCamera({ course: r.course })
  const draw = mode => {
    const pose = follow.begin(view, r, false, mode)
    follow.update(view, r, pose, 0, 0)
    return [view.camera.fov, ...view.camera.position.toArray(), ...view.camera.rotation.toArray()]
  }
  const initial = draw()
  assert.deepEqual(draw('follow'), initial)
  assert.deepEqual(draw('invalid'), initial)
  assert.notDeepEqual(draw('wide'), initial)
  assert.notDeepEqual(draw('first-person'), initial)
  assert.deepEqual(draw('follow'), initial)
})

for (const [name, terrain] of [['bounded', course], ['surveyed', survey], ['open', mountain]]) {
  test(name + ' cameras frame the rider and stream from the active eye without changing the run', () => {
    for (const ride of ['board', 'skis', 'sled']) {
      for (const aspect of [0.48, 1.78]) {
        const view = scene(aspect)
        const r = createRun('freeride', terrain(), ride)
        const before = { ...r }
        const follow = followCamera({ course: r.course, ride })
        const draw = mode => {
          const pose = follow.begin(view, r, false, mode)
          let windowArgs
          const result = follow.update(view, r, pose, 0, 1 / 60, null, (...args) => {
            windowArgs = args
            return 'tiles'
          })
          assert.equal(result, 'tiles')
          const camera = view.camera.clone()
          const { x, y, z } = camera.position
          assert.deepEqual(windowArgs, [r.s, r.x, x, -z, 0, r.course])
          assert.ok(y >= pose.course.height(x, -z) + 0.78)
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          if (mode === 'first-person') {
            assert.ok(Math.hypot(x - pose.x, z + pose.s) < 0.5)
            assert.ok(y - pose.y > 1.15 && y - pose.y < 1.8)
            near(camera.rotation.y, -pose.heading)
          } else {
            for (const h of [0, 1.6]) {
              const screen = new Vector3(pose.x, pose.y + h, -pose.s).project(camera)
              assert.ok(Math.abs(screen.x) < 0.98 && Math.abs(screen.y) < 0.98 && screen.z < 1)
            }
          }
          return camera
        }
        const normal = draw('follow')
        const wide = draw('wide')
        assert.ok(wide.fov > normal.fov + 5)
        assert.ok(wide.position.y > normal.position.y)
        assert.ok(normal.position.distanceTo(wide.position) > 1)
        const dip = normal.rotation.x - wide.rotation.x
        assert.ok(dip > 0.05 && dip < 0.1, 'Wide adds only a few degrees of downward pitch')
        const eyes = draw('first-person')
        assert.ok(eyes.fov > wide.fov)
        assert.deepEqual(r, before)
        assert.ok(!follow.project(r).firstPerson)
      }
    }
  })
}

test('switches cut the old view once, including at a standstill, and never leak to a second view', () => {
  const view = scene()
  const r = createRun('explore', mountain())
  const follow = followCamera({ course: r.course })
  const other = followCamera({ course: r.course })
  const second = scene()
  const draw = (mode, key = false) => {
    const pose = follow.begin(view, r, key, mode)
    follow.update(view, r, pose, r.time, 0)
    assert.equal(pose.firstPerson, mode === 'first-person' ? true : undefined)
    assert.equal(other.begin(second, r).firstPerson, undefined)
  }
  draw('follow')
  r.time = 1
  draw('wide')
  draw('wide')
  draw('first-person')
  draw('first-person')
  assert.equal(view.resets, 2)
  r.travelled = 5
  draw('first-person')
  draw('follow', 'external')
  draw('follow', 'external')
  draw('first-person')
  assert.equal(view.resets, 4)
  assert.equal(second.resets, 0)
})

test('first person keeps a stable horizon through rotations and follows the unrestricted heading at night', () => {
  const view = scene()
  const r = createRun('explore', mountain())
  Object.assign(r, { heading: 5 * Math.PI, board: 5 * Math.PI, air: 1, y: r.y + 4 })
  const follow = followCamera({ course: r.course, multiplayer: true })
  const draw = () => {
    const pose = follow.begin(view, r, false, 'first-person')
    follow.update(view, r, pose, r.time, 1 / 60, { x: 1 })
    return pose
  }
  draw()
  r.time = 1
  const direction = new Vector3()
  const lamp = new Vector3()
  for (let i = 0; i <= 60; i++) {
    r.spin = i / 30
    r.flip = i / 60
    r.backwards = i > 30
    const pose = draw()
    const { rotation } = view.camera
    near(rotation.z, 0)
    near(rotation.y, -r.heading)
    assert.ok(rotation.x < 0 && rotation.x > -0.8)
    follow.aimLamp({ lamps: { value: [lamp] }, fixtureDirection: { value: [direction] } }, r, pose)
    near(direction.x, 0)
    assert.ok(direction.z > 0 && direction.y < 0)
  }
})

test('first person looks over a rising lip, then lowers the eye for a tuck', () => {
  const view = scene()
  const ramp = course({ height: (x, s) => s <= 4 ? s * 0.5 : 2 - (s - 4) * 0.9 })
  const r = createRun('freestyle', ramp, 'skis')
  const follow = followCamera({ course: ramp, ride: r.ride })
  const draw = () => follow.update(view, r, follow.begin(view, r, false, 'first-person'), r.time, 1 / 60)
  draw()
  const standing = view.camera.position.y
  assert.ok(view.camera.rotation.x > 0, 'the crest is still ahead')
  r.tuck = 1
  draw()
  assert.ok(view.camera.position.y < standing - 0.25)
})

test('the first-person snowmobile eye moves forward with the bars on steep pitches', () => {
  const view = scene()
  const r = createRun('freeride', course({ height: (x, s) => -0.6 * s }), 'sled')
  const follow = followCamera({ course: r.course, ride: r.ride })
  follow.update(view, r, follow.begin(view, r, false, 'first-person'), 0, 0)
  const forward = -view.camera.position.z - r.s
  assert.ok(forward > 0.3 && forward < 0.5)
})
