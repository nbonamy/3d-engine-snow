import { approach, clamp, zone } from './math.js'

export const cameraModes = Object.freeze(['follow', 'wide', 'first-person'])
export const nextCameraMode = (mode) => cameraModes[(cameraModes.indexOf(mode) + 1) % cameraModes.length]

// Convert a raw ride exactly once. Follow poses use a world-height facade,
// while the panorama still needs the original course and its surveyed peaks.
export function worldPose(r, projected = r.course) {
  if (!r.course.world) return r
  const { e, n, bearing } = r.course.world(r.x, r.s)
  return { ...r, x: e, s: n, course: projected, board: r.board + bearing, heading: r.heading + bearing }
}

// Each view owns its smoothing state, including the frame used by its headlamp.
export function followCamera({
  course,
  ride = 'board',
  multiplayer = false,
  gradeFactor = 0.91,
  clearValley = false,
}) {
  const projected = { height: course.ground }
  const elevation = course.world ? course.ground : course.height
  let lastS = 0,
    lastLeg = course.network ? 0 : undefined,
    lastViewKey = false,
    mode = 'follow',
    reset = false,
    pan = 0,
    tilt = 0,
    lift = 0,
    grade = 0,
    pace = 0,
    rush = 0
  function project(r) {
    return course.world ? worldPose(r, projected) : r
  }

  // Northing can decrease during an open run. Follow distance travelled and
  // let the game signal camera transitions by changing the view key.
  function begin(scene, r, viewKey = false, cameraMode = 'follow') {
    const station = r.travelled ?? r.s
    const next = cameraModes.includes(cameraMode) ? cameraMode : 'follow'
    reset = !r.time || station < lastS || r.leg !== lastLeg || viewKey !== lastViewKey || mode !== next
    if (reset) {
      pan = tilt = lift = rush = 0
      if (lastS > 0 || mode !== next) scene.reset()
    }
    mode = next
    lastS = station
    lastLeg = r.leg
    lastViewKey = viewKey
    // Only the local rig sees the camera choice. Never mark the simulation,
    // ghost or second rider as being viewed from inside the helmet.
    if (mode !== 'first-person') return project(r)
    const pose = course.world ? project(r) : { ...r }
    pose.firstPerson = true
    return pose
  }

  function update(scene, r, pose, t, delta, other, windowCourse) {
    const { camera } = scene
    const { x: east, s: north } = pose
    const frame = course.world
    const first = mode === 'first-person'
    const wide = mode === 'wide'
    const bearing = course.network ? pose.heading : pose.heading - r.heading
    const facing = pose.heading
    scene.setShadowCenter?.(east + 10 * Math.sin(bearing), r.y - 3, -north - 10 * Math.cos(bearing))
    // At cruising speed bring the foreground snow closer. Ease back to
    // the higher sightline for fast runs without a zoom on the first frame.
    pace = reset ? r.speed : approach(pace, r.speed, 7, delta)
    const speed = clamp(pace / 31)
    const low = zone(pace, 0, 21.5, 9)
    rush = approach(rush, r.boost, 7, delta)
    // Keep the chase camera on the actual line as the piste turns away.
    pan = reset ? facing : approach(pan, facing, first ? 11 : 5.6, delta)
    if (frame || first) {
      const surface = elevation(east, north)
      const dx = Math.sin(pan), dn = Math.cos(pan)
      let fall = (surface - elevation(east + 13 * dx, north + 13 * dn)) / 13
      // On the approach to a crest, keep looking up the ramp until the
      // rider can actually see the landing beyond it.
      if (first && !r.air) {
        const near = (surface - elevation(east + 3 * dx, north + 3 * dn)) / 3
        fall = Math.min(fall, near + 0.1)
      }
      const pitch = clamp(Math.atan(fall), first ? -0.65 : -0.05, 0.89)
      grade = reset ? pitch : approach(grade, pitch, 5.1, delta)
    }
    tilt = approach(tilt, r.lean * 0.067 + r.stumble * 0.085 * Math.sin(42 * t), 5, delta)
    lift = approach(lift, r.rail ? 0 : (r.y - r.course.height(r.x, r.s)) * 0.22, 7, delta)
    const portrait = clamp((1.1 - camera.aspect) * 1.6)
    if (first) {
      // Look along travel, independent of the board's switch, spin or flip.
      // Move across the edge with the rider, then compress on landing.
      const sled = ride === 'sled'
      const lean = tilt * 2.4
      // The grips swing forward as the chassis tips downhill. On skis or a
      // board leave room at the bottom of the frame for the tips.
      const back = sled ? -Math.max(0.06, 0.045 + 0.66 * Math.sin(grade)) : 0.23 * (1 - r.tuck)
      const x = east + lean * Math.cos(pan) - back * Math.sin(pan)
      const z = -north + lean * Math.sin(pan) + back * Math.cos(pan)
      const height = sled ? 1.55 - r.tuck * 0.06 : 1.5 - r.tuck * 0.36
      const y = Math.max(elevation(x, -z) + 0.78, r.y + height - r.pressure * 0.1 - r.impact * 0.13)
      camera.position.set(x, y, z)
      const pitch = -grade * 0.82 - (sled ? 0.1 : 0.225) - Math.min(lift * 0.07, 0.18)
      camera.rotation.set(pitch, -pan, tilt * 0.62, 'YXZ')
      camera.fov = 76 + speed * 5 + rush * 0.75 + portrait * 8
      return windowCourse?.(r.s, r.x, x, -z, t, r.course)
    }
    const moving = clamp(r.time * 1.65)
    const shoulder = moving * (1 - 0.39 * portrait)
    const startPair = multiplayer ? clamp(1 - r.time / 3) : 0
    const back =
      (ride === 'sled' ? 5.38 : 4.02) +
      0.55 * speed +
      lift -
      0.1 * low +
      portrait * 1.25 +
      startPair * (0.48 + portrait) +
      (wide ? 2.2 : 0)
    const x = east - back * Math.sin(pan) + shoulder * 0.342 * Math.cos(bearing),
      z = -north + back * Math.cos(pan) + shoulder * 0.342 * Math.sin(bearing)
    const y = Math.max(
      elevation(x, -z) + 0.78,
      r.y +
        (frame ? back * Math.tan(grade * 0.89) - 1.04 : 0) +
        (ride === 'sled' ? 3.19 : 2.26) +
        speed * 0.12 +
        moving * 0.3 -
        0.3 * low +
        portrait * 0.38 -
        r.pressure * 0.26 -
        r.tuck * 0.22 +
        lift * (course.stadium ? 0.62 : -0.64) -
        r.impact * 0.14 +
        (wide ? 1.5 : 0),
    )
    const tiles = windowCourse?.(r.s, r.x, x, -z, t, r.course)
    camera.position.set(x, y, z)
    // Let the opposite ridge clear the top edge on a sunny descent.
    const headroom = clearValley ? 0.045 * clamp(grade * 4) * (1 - 0.5 * portrait) : 0
    camera.rotation.set(
      (frame ? 0.023 - grade * gradeFactor + headroom : -0.199) -
        0.024 * speed -
        (course.stadium ? lift * 0.035 : 0) -
        moving * 0.071 +
        low * 0.022 +
        r.pressure * 0.036 -
        0.056 * portrait +
        0.011 * Math.sin(t * 1.2) +
        0.027 * Math.sin(r.s * 0.054) +
        0.019 * r.impact -
        (wide ? 0.084 : 0),
      -pan +
        shoulder * 0.078 +
        startPair * (other ? clamp((r.x - other.x) / 1.8, -1, 1) : 0) * (0.075 + portrait * 0.054),
      tilt,
      'YXZ',
    )
    camera.fov = (wide ? 61 : 52) + speed * 6 + rush * 0.75 + portrait * 11
    return tiles
  }

  function aimLamp(uniforms, r, pose) {
    const { x: east, s: north } = pose
    // Follow the rider's gaze and aim down the approaching pitch.
    const dx = Math.sin(pan),
      dz = Math.cos(pan)
    const down = (elevation(east + dx * 13, north + dz * 13) - r.y - 1.6) / 13
    uniforms.lamps.value[0].set(east + dx * 0.38, r.y + 1.6, -north - dz * 0.38)
    uniforms.fixtureDirection.value[0].set(dx, clamp(down, -0.92, -0.22), -dz).normalize()
  }

  return { begin, project, update, aimLamp }
}
