import { clamp, mix } from './math.js'
import { boardPistes, boardSkid } from './board-contact.js'
import { rows, skiBindings, updateCuts } from './cuts.js'

const { sin, cos, random, abs } = Math
const cross = [-0.32, -0.24, -0.19, -0.15, -0.115, -0.09, -0.03, 0.04, 0.08, 0.105, 0.15, 0.205, 0.26, 0.33]
const shade = [0.9, 0.82, 1.04, 1.18, 0.78, 0.52, 0.66, 0.59, 0.63, 0.68, 1.1, 0.86, 0.92, 0.9]
const relief = [
  -0.042, 0.014, 0.038, 0.071, 0.032, 0.019, 0.016, 0.018, 0.02, 0.034, 0.062, 0.04, 0.012, -0.038,
]
// Each ski cuts its own groove. Bury the strip between the two
// inside edges so the original snow remains visible between tracks.
const skiCross = [-0.122, -0.093, -0.068, 0, 0.042, 0.072, 0.112]
const skiRelief = [-0.048, 0.018, 0.036, 0.002, 0.013, 0.024, -0.07]
// From the outside towards the centre. The wall normals point into the
// groove. Only the loose snow outside it varies from section to section.
const boardCut = {
  edge: 3,
  reach: [0.225, 0.173, 0.143, 0.127, 0.106, 0.077, 0.026],
  fan: [0.82, 0.67, 0.41, 0.20, 0.163, 0.106, 0.042],
  rise: [-0.045, 0.007, 0.017, 0.014, -0.051, -0.082, -0.098],
  light: [0.76, 0.77, 0.85, 0.78, 0.78, 0.58, 0.55],
  slope: [0, 0.05, 0.08, -0.12, -2.6, -0.94, -0.25],
}
const skiCut = {
  edge: 2,
  reach: [0.105, 0.079, 0.06, 0, -0.035, -0.06, -0.088],
  rise: [-0.05, 0.008, 0.012, -0.075, -0.039, 0.013, -0.06],
  light: [0.76, 0.79, 0.75, 0.56, 0.63, 0.76, 0.75],
  slope: [0, 0.05, -0.26, -0.30, 0.95, 0.19, -0.12],
}

// Sample just before the tips curl up. Binding stagger, slope and roll are
// already in the projected pose. In switch the noses become the trailing ends.
function tails(bindings, r, angle) {
  if (!bindings.left || bindings.time !== r.time || r.pivot) return
  const a = bindings.left.elements, b = bindings.right.elements
  const back = a[10] * cos(angle) - a[8] * sin(angle)
  const z = back > 0 ? 0.77 : -0.77
  const x = a[12] + z * a[8], s = -a[14] - z * a[10]
  const dx = b[12] + z * b[8] - x, ds = -b[14] - z * b[10] - s
  const distance = Math.hypot(dx, ds)
  const side = Math.sign(dx * cos(angle) - ds * sin(angle))
  if (!side || distance < 0.16) return
  return {
    x: x + dx / 2, s: s + ds / 2, spread: distance / 2,
    dx: side * dx / distance, ds: side * ds / distance,
  }
}

// Cut one continuous board trough or two ski grooves in the snow. A ski
// sweeps a wider path as it slips sideways. When those paths overlap, the
// last ridge between the skis collapses into the floor of the turn.
function powderRow(r, stance, spacing, pivot, sweep, scale, frame) {
  const { ground = r.course.height } = r.course
  const skis = r.ride === 'skis'
  const profile = skis ? skiCut : boardCut
  const load = clamp(0.7 * r.lean + sin(r.board - r.heading), -1, 1) * r.pressure
  const angle = r.board - r.heading - (r.braking || 0) * 0.67
  const swept = 0.112 + 0.65 * abs(sin(angle)) + 0.065 * abs(load) + 0.28 * pivot
  const width = Math.min(2 * spacing, swept)
  const merge = skis ? clamp((swept - 2 * spacing) / 0.085) : 0
  const depth = 0.73 + 0.23 * r.course.depth(r.x, r.s) + 0.1 * r.pressure
  const points = []
  for (let j = 0; j < cross.length; j++) {
    const side = Math.sign(cross[j])
    const i = side < 0 ? j : cross.length - 1 - j
    const outside = Math.max(0, -side * load)
    let reach
    if (skis) {
      reach = spacing + skiCut.reach[i] * (width / 0.12)
      if (i < skiCut.edge) reach += outside * (i ? 0.22 : 0.56)
      if (i >= 5) reach = Math.max(reach, 0)
    } else reach = boardCut.reach[i] * scale + boardCut.fan[i] * outside
    const d = side * reach - (stance ? 0 : sweep)
    const x = stance ? stance.x + d * stance.dx : frame.e + d * frame.dx
    const s = stance ? stance.s + d * stance.ds : frame.n + d * frame.ds
    const rim = i > 0 && i < profile.edge
    const floor = i > profile.edge && (!skis || i < 5)
    const chip = rim ? random() - 0.5 : 0
    const flatten = i >= 4 ? merge : 0
    const slope = side * (profile.slope[i] + chip * (0.12 + 0.5 * outside)) * (1 - flatten)
    let rise = profile.rise[i]
    if (floor) rise *= depth
    if (rim) rise *= 1 + outside * 4.7 + chip * (0.73 + outside * 1.7)
    if (i >= 5 && merge) rise = 0.013 - 0.062 * merge
    points.push({
      x, y: ground(x, s) + rise, s,
      loose: i < profile.edge ? 0.18 + 0.82 * outside : i === profile.edge ? 0.08 + 0.5 * outside : 0.04,
      cap: floor || flatten ? 0.014 - rise : 0,
      light: (profile.light[i] * (1 - flatten) + 0.64 * flatten) * (1 + chip * 0.29),
      nx: frame.nx + slope * frame.dx,
      nz: frame.nz - slope * frame.ds,
    })
  }
  // The shader interpolates the inner edges as a fraction of this span.
  const cut = {
    left: points[profile.edge],
    right: points.at(-1 - profile.edge),
    width: skis ? width / (2 * spacing + width) : 0,
  }
  return { points, cut }
}

// From the untouched corduroy to the centre of the edge mark. A sliding
// base scrapes a wider, paler swath with loose grains along its shoulders.
const edgeLight = [0.68, 0.71, 0.68, 0.63, 0.51, 0.34, 0.22]
const skidLight = [0.68, 0.68, 0.55, 0.48, 0.57, 0.49, 0.56]
function boardMark(r, e, n, angle, nx, nz) {
  const { ground = r.course.height } = r.course
  const skid = boardSkid(r)
  const yaw = sin(r.board - r.heading - 0.67 * (r.braking || 0))
  const width = 0.065 + skid * (0.32 + 0.58 * abs(yaw))
  // Follow the loaded edge near the tail, then the whole base as it slides.
  const offset = mix(0.11 * r.lean - 0.6 * yaw, -0.09 * yaw, skid)
  const dx = cos(angle), ds = -sin(angle)
  const points = []
  for (let j = 0; j < cross.length; j++) {
    const side = Math.sign(cross[j])
    const i = Math.min(j, cross.length - 1 - j)
    const outside = skid * clamp(-side * yaw * 2)
    // The two outer vertices are buried. The other twelve span the mark.
    const across = (j - 1) / (cross.length - 3) - 0.5
    const d = offset + width * (across + skid * (random() - 0.5) * 0.06)
    const x = e + d * dx, s = n + d * ds
    const grain = (random() - 0.5) * skid
    const lip = i === 1 ? outside : 0
    const wall = i === 2 ? outside : 0
    const rise = i ? 0.007 + lip * (0.007 + 0.006 * grain) : -0.04
    const slope = 0.13 * grain - side * 0.36 * wall
    points.push({
      x, y: ground(x, s) + rise, s, groomed: true,
      loose: i <= 2 ? 0.62 * skid + 0.32 * outside : 0.24 * skid,
      light: mix(edgeLight[i], skidLight[i], skid) + 0.14 * grain + 0.19 * lip - 0.14 * wall,
      nx: nx + slope * dx, nz: nz - slope * ds,
    })
  }
  return { points }
}

function trackRow(r, spread, bindings, groomed, carve) {
  const { height, ground = height } = r.course
  const skis = r.ride === 'skis', sled = r.ride === 'sled'
  const sweep = (skis ? 0.23 : sled ? 0.12 : 0.48) * sin(r.board - r.heading)
  // The broadside of the equipment brushes out a wider strip in a switch.
  const pivot = r.pivot ? sin(Math.PI * r.pivot) : 0
  const k = 0.85 + abs(sweep) * 1.4 + r.pressure * 0.22 + 1.3 * pivot
  const cut = groomed ? 0.31 : 1
  let nx, nz, stance
  if (groomed || (carve && !sled)) {
    const { e, n, bearing = 0 } = r.course.world?.(r.x, r.s) ?? { e: r.x, n: r.s }
    nx = ground(e - 0.5, n) - ground(e + 0.5, n)
    nz = ground(e, n + 0.5) - ground(e, n - 0.5)
    const angle = r.heading + bearing
    if (groomed && r.ride === 'board') return boardMark(r, e, n, angle, nx, nz)
    if (skis) stance = tails(bindings, r, angle)
    if (!groomed) {
      const frame = { e, n, nx, nz, dx: cos(angle), ds: -sin(angle) }
      const spacing = stance?.spread ?? Math.max(0.08, spread + 0.42 * pivot)
      return powderRow(r, stance, spacing, pivot, sweep, k, frame)
    }
  }

  // Hardpack, snowmobile treads and standalone strips without a snow shader.
  const points = []
  for (let j = 0; j < cross.length; j++) {
    const side = Math.sign(cross[j])
    const index = side < 0 ? j : cross.length - 1 - j
    const berm = clamp(-side * (r.slip * 0.17 + r.lean * 0.61))
    const d =
      (skis
        ? side * ((stance?.spread ?? spread + 0.42 * pivot) - skiCross[index] * cut)
        : sled
          ? cross[j] * ((groomed ? 0.78 : 1.46) + 1.5 * pivot)
          : cross[j] * k * cut * (1 + cut * (berm * 0.37 + random() * 0.27))) - (stance ? 0 : sweep)
    const x = r.x + d * cos(r.heading),
      s = r.s - d * sin(r.heading)
    const profile = skis ? skiRelief[index] : relief[j]
    if (groomed) {
      const p = stance ? { e: stance.x + d * stance.dx, n: stance.s + d * stance.ds } : r.course.world?.(x, s)
      const e = p?.e ?? x, n = p?.n ?? s
      const rise = profile > 0 ? 0.006 + profile * 0.12 : profile
      const tone = skis ? (index === 3 ? 0.54 : 1) : sled ? 0.9 + 0.08 * cos(29 * s) : shade[j]
      const light = 0.65 * (0.37 + 0.59 * tone + 0.08 * random())
      points.push({ x: e, y: ground(e, n) + rise, s: n, light, nx, nz, groomed })
      continue
    }
    const ramp = profile > 0.03
    const rise = ramp ? profile * (0.42 + random() * 0.99 + berm * 1.13) : profile
    const y = height(x, s) + rise + (rise > 0 ? 0.015 : 0)
    const light =
      (skis
        ? 1.06 - 0.46 * Number(abs(skiCross[index]) < 0.042)
        : sled && abs(d) < 0.216
          ? 0.58 + 0.23 * cos(17 * s)
          : shade[j]) *
      (0.74 + random() * 0.48)
    const p = r.course.world?.(x, s)
    points.push({
      x: p?.e ?? x,
      y,
      s: p?.n ?? s,
      light,
      nx: ramp ? (random() - 0.5) * 1.38 : (random() - 0.5) * 0.49,
      nz: -0.31 + (random() - 0.5) * 0.77,
    })
  }
  return { points }
}

// Cross sections are fixed in the snow while the board moves away.
// A buried row at each takeoff and landing separates the two grooves.
export const stripVertices = rows * cross.length
export const stripIndices = (rows - 1) * (cross.length - 1) * 6
export function track(b, index = 0, piste) {
  const offset = index * stripVertices
  const bindings = skiBindings(b, index)
  b.patch(cross.length - 1, rows - 1, () => [0, -400, 0], [1, 1, 1, 25])
  const samples = []
  let last = 0,
    plainStrip,
    leg,
    gap = true
  return (scene, r, spread = 0.202) => {
    if (!index && r.ride === 'board') boardPistes.set(r, piste)
    // On an open mountain s is northing. Use path length to space cuts,
    // and break the trail at each lift exit or change of rider.
    const station = r.travelled ?? r.s
    if (station < last || !r.time || leg !== r.leg) {
      leg = r.leg
      if (!samples.length) return
      samples.length = 0
      last = 0
      gap = true
    } else if (station - last < 0.15) return
    const masks = scene.uniforms?.uSnowEdges?.value
    const carve = masks && index < masks.length / (4 * rows)
    const buried = !!(r.air || r.rail || r.ice)
    const slide = !carve && !buried && !gap && plainStrip === scene.model.geometry
    // Keep the takeoff intact while airborne, and never bridge across ice.
    if (r.time && (!buried || !gap)) {
      // Surface changes affect only the new section at contact.
      const row = trackRow(r, spread, bindings, piste?.contains(r.x, r.s, r.course), carve)
      if (gap || buried) samples.push({ points: row.points.map(p => ({ ...p, y: p.y - 0.46 })) })
      if (!buried) samples.push(row)
      gap = buried
      if (samples.length > rows) samples.splice(0, samples.length - rows)
    }
    last = station
    if (carve) updateCuts(scene.uniforms, index, samples)
    const { position, normal, pigment, uv } = scene.model.geometry.attributes
    const attributes = carve ? [position, normal, pigment, uv] : [position, normal, pigment]
    // Scenery can bake dozens of samples into one strip in a single frame.
    // Plain tracks advance one row at a time. Gaps and carved tracks also
    // change the end caps, so rebuild those from the samples as usual.
    plainStrip = !carve && position.array && !samples.some(row => row.cut) ? scene.model.geometry : null
    if (slide) {
      for (const { array, itemSize } of attributes) {
        array.copyWithin(offset * itemSize, (offset + cross.length) * itemSize, (offset + stripVertices) * itemSize)
      }
    }
    for (let i = slide ? rows - 1 : 0; i < rows; i++) {
      const k = Math.max(0, samples.length - rows + i)
      const row = samples[k]
      // Close both ends, including the tail as old sections scroll away.
      const cap = row?.cut && (!samples[k - 1]?.cut || !samples[k + 1]?.cut)
      for (let j = 0; j < cross.length; j++) {
        const n = offset + i * cross.length + j
        if (!row) {
          position.setXYZ(n, 0, -400, 0)
          continue
        }
        const { x, y, s, light, nx, nz, groomed, loose = 0 } = row.points[j]
        position.setXYZ(n, x, cap ? y + row.points[j].cap : y, -s)
        normal.setXYZ(n, nx, 1, nz)
        // Negative U distinguishes a fresh scrape from ordinary patch UVs
        // on the baked tracks in scenery and the strips used by crowds.
        if (carve) uv.setXY(n, groomed ? -loose : loose, row.cut ? -1 : 0)
        if (groomed) pigment.setXYZW(n, light, light * 1.08, light * 1.19, 20)
        else if (row.cut) pigment.setXYZW(n, light * 0.74, light * 0.82, light * 0.93, 25)
        else pigment.setXYZW(n, light * 0.74, light * 0.89, light * 1.08, 25)
      }
    }
    for (const a of attributes) {
      a.addUpdateRange(offset * a.itemSize, stripVertices * a.itemSize)
      a.needsUpdate = true
    }
  }
}

export function plume() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  for (let i = 0; i < 1050; i++) {
    const a = 6.28 * random(),
      d = random() ** 0.7 * 49
    const x = 64 + d * cos(a),
      y = 64 + d * sin(a),
      r = 1 + random() ** 4 * 13
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(255,255,255,' + 0.68 * (1 - d / 56) + ')')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  return c.toDataURL()
}

// A moving window into a fixed field of falling flakes. Wrap distant
// particles beyond the camera and fade them through the near plane.
function snowfall(sprites, r, t) {
  const wrap = (n, period) => n - period * Math.floor(n / period)
  const open = !!r.course.network
  for (let i = 0; i < 1150; i++) {
    const d = wrap(17.317 * i - r.s, 29) - (open ? 14.5 : 4)
    const u = wrap(7.927 * i - r.x + 1.65 * t + Math.sin(i + t), 30) - 15
    const fall = open ? 0 : d * 0.32
    const h = wrap(5.861 * i - r.y - (1.36 + 0.53 * sin(i * 3.1)) * t + fall, 15) - 4
    const fade = open ? clamp((14.5 - abs(d)) / 3) : clamp((d + 4) * 0.46) * clamp((25 - d) / 8)
    sprites.push({
      x: r.x + u,
      y: r.y + h - fall,
      z: -r.s - d,
      size: 0.022 + 0.039 * (0.5 + 0.5 * sin(i * 8.6)) ** 2,
      opacity: 0.87 * fade * clamp((15 - abs(u)) / 3),
      aspect: 0.78,
      rotation: 0.6,
      textured: false,
    })
  }
}

export function powder(random = Math.random, weather = 'sunny', night = false, density = 1, piste) {
  const wispCount = weather === 'sunny' ? 0 : 24
  let particles = [],
    leg,
    last = 0
  return (scene, r, t, delta, brake, spread = 0.202, extra) => {
    const { height } = r.course
    const dt = r.time - last
    if (dt < 0 || dt >= 0.2 || leg !== r.leg) particles = []
    leg = r.leg
    last = r.time
    const open = !!r.course.network
    const east = sin(r.heading),
      north = cos(r.heading)
    const speed = r.speed / 23
    // Open ridges catch low sunlight. In the lee of the gorge and trees
    // most of the light in the airborne snow comes from the blue sky.
    const depth = r.course.depth(r.x, r.s)
    const packed = r.ride === 'sled' ? 0 : clamp((0.55 - depth) / 0.47)
    const shade = r.course.spray?.shade(r.s) ?? 0.26 + depth * 0.45
    const twilight = night || r.course.spray?.twilight
    if (!r.air && !r.rail && dt > 0 && dt < 0.2) {
      const groomed = piste?.contains(r.x, r.s, r.course)
      const groomedBoard = groomed && r.ride === 'board' && !r.ice
      // On firm snow a rolling edge sheds only a few grains. A sideways
      // scrape or a landing breaks enough snow loose to form a cloud.
      const scrape = groomedBoard ? clamp(boardSkid(r) + r.impact) : 1
      const force = groomedBoard ? clamp(0.055 + 0.065 * r.pressure + 0.94 * scrape) : clamp(
        (r.ride === 'sled' ? 0.23 + 0.21 * r.tuck : 0.14) +
          r.pressure * 0.6 +
          abs(r.lean) * 0.77 +
          abs(r.slip) * 0.048 +
          r.impact +
          Number(brake) * 0.58,
      )
      const loose = groomedBoard ? 0.1 + 0.61 * force : groomed ? 0.3 + 0.29 * force : 1
      const count = Math.floor(
        (r.ice ? 0.12 : 1 + depth * 0.32) * dt * (385 + 2570 * force) * speed * density * loose + random(),
      )
      const edge = Math.sign(abs(r.slip) > 1.4 ? r.slip : r.lean)
      const board = r.board - r.braking * 0.67
      for (let i = 0; i < count; i++) {
        // Dense grains roll along the surface. The loose plume peels
        // away from this low fan and disperses more slowly.
        const kind = random()
        const cloud = kind < (r.ice ? 0.05 : 0.24 + depth * 0.18 - packed * 0.087) * scrape
        const curl = cloud && kind < 0.14 - 0.057 * packed
        const side = random() < 0.5 ? 1 : -1
        const spray = r.pressure > 0.11 && !brake && random() < 0.956 ? -edge : side
        const fan = 0.44 + speed * 0.56 + 0.3 * r.drift
        const lateral = spray * (0.58 + random() * 2.2 + force * (1.55 + random() * 6.7)) * fan
        const tail = r.ride === 'sled' ? 1.09 + random() * 0.23 : random() * 0.98 - 0.32
        const drift = random() * r.speed * dt
        const trackOffset = r.ride === 'skis' ? side * spread : spray * 0.127
        const x = r.x - tail * sin(board) + trackOffset * cos(board) - drift * east
        const s = r.s - tail * cos(board) - trackOffset * sin(board) - drift * north
        const forward = r.speed * ((curl ? 0.44 : 0.14) + random() * 0.46)
        const lift = curl ? 0.8 + random() * 2.2 : cloud ? 1.7 + random() * 4.7 : random() ** 2 * 8.5
        // Each particle inherits board momentum, then flies independently
        // through a fan normal to the loaded edge. Mist loses speed faster.
        particles.push({
          x,
          y: height(x, s) + 0.085,
          z: -s,
          vx: lateral * cos(board) + forward * east,
          vz: lateral * sin(board) - forward * north,
          vy: (0.53 + random() * 0.91 + force * lift * (1 - 0.32 * packed)) * loose + r.vy * (forward / r.speed),
          life: curl ? 0.16 + 0.13 * random() : 0.26 + random() * 0.41,
          rotation: spray * (0.25 + 0.49 * random()),
          aspect: curl ? 1.88 : cloud ? 1.22 : 0.29 + random() * 0.57,
          size: cloud ? 0.21 + random() * 0.33 : 0.011 + random() ** 3 * 0.042,
          curl,
          textured: cloud,
          color: cloud
            ? random() < shade
              ? twilight
                ? [0.16, 0.19, 0.39]
                : [0.37, 0.51, 0.71]
              : [1.14, 1.09, 1.03]
            : random() < 0.32
              ? [2, 2.1, 2.3]
              : [0.57, 0.72, 1],
          age: 0,
          alpha:
            (curl ? 0.21 + 0.38 * force : cloud ? 0.115 + 0.275 * force : 0.83) *
            (1 - (cloud ? 0.4 : 0.13) * packed),
        })
      }
    }
    particles = particles.filter((p) => p.age < p.life && (open || p.z < 6 - r.s))
    for (const p of particles) {
      p.age += delta
      const decay = Math.exp(-(p.textured ? 3.5 : 1.75) * delta)
      p.x += p.vx * delta
      p.y += p.vy * delta
      p.z += p.vz * delta
      p.vx *= decay
      p.vz *= decay
      p.vy -= delta * (p.textured ? 5 : 9.81)
      if (p.textured) {
        p.size += delta * (p.curl ? 1.53 : 5.2)
        p.rotation += delta * (p.curl ? 0.4 : 2)
      }
      const trail = open ? (p.z + r.s) * north - (p.x - r.x) * east : p.z + r.s
      const lens = clamp((3.72 - trail) / 2.34)
      const spread = open
        ? abs((p.x - r.x) * north + (p.z + r.s) * east)
        : abs(p.x - r.x + trail * sin(r.heading * 0.57))
      const veil = p.textured
        ? (p.curl ? 0.82 : 0.09 + 0.91 * clamp(spread / 0.9)) * lens * lens
        : clamp((4.25 - trail) / 1.45)
      p.opacity = p.alpha * clamp(1 - p.age / p.life) * veil
    }
    // The second rider contributes only a plume. Project both trails and
    // submit the atmosphere once, from the local camera.
    if (!scene) return particles.slice(-560)
    // Faded mist near the lens can still cover most of the screen. Keep it
    // in the simulation for changes of heading, but skip its transparent quad.
    const sprites = []
    for (let i = Math.max(0, particles.length - 1550); i < particles.length; i++) {
      if (particles[i].opacity > 0) sprites.push(particles[i])
    }
    if (extra) for (const p of extra) if (p.opacity > 0) sprites.push(p)
    const station = r.travelled ?? r.s
    function drift(distance, offset, rise) {
      const s = r.s + (open ? north * distance - east * offset : distance)
      const x = open ? r.x + east * distance + north * offset : r.course.centre(s) + offset
      return { x, y: height(x, s) + rise, z: -s }
    }
    // Broad wisps belong to fog and snowfall. Clear runs still catch individual crystals.
    for (let i = 0; i < wispCount; i++) {
      const s = ((i * 17.2 - (station % 120) + 120) % 120) + 10
      sprites.push({
        ...drift(s, sin(i * 4.37 + t * 0.15) * 23, 2 + sin(t + i) * 1.5),
        size: 5 + 4 * sin(i * 57),
        aspect: 4,
        opacity: (twilight ? 0.03 : 0.082) * clamp((s - 10) / 20) * clamp((130 - s) / 30),
      })
    }
    if (weather === 'snow') snowfall(sprites, r, t)
    else
      for (let i = 0; i < 115; i++) {
        const s = ((i * 3.71 - (station % 24) + 24) % 24) - 3
        sprites.push({
          ...drift(s, sin(i * 73 + t * 0.21) * 9, 3 + cos(t * 0.65 + i * 17) * 3),
          size: 0.016 + 0.008 * cos(i),
          opacity: 0.61 * clamp((s + 3) * 0.5),
          textured: false,
        })
      }
    if (r.course.world && !open) {
      // Particle simulation stays local to the piste. Project copies so the
      // next frame still integrates the same side and forward velocities.
      for (let i = 0; i < sprites.length; i++) {
        const p = sprites[i]
        const { e, n } = r.course.world(p.x, -p.z)
        sprites[i] = { ...p, x: e, z: -n }
      }
    }
    scene.setSprites(sprites)
  }
}
