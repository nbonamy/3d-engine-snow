import { clamp } from './math.js'

const { abs, max, min } = Math

export const railX = (rail, s) => rail.x + rail.slope * (s - rail.s)
export function railTop(rail, s) {
  const t = clamp((s - rail.s) / rail.length)
  const rise =
    rail.kind === 'rainbow'
      ? 8 * t * (1 - t)
      : rail.kind === 'kink'
        ? min(5 * t, 1.54, 6 * (1 - t))
        : t * (rail.kind === 'box' ? 0.45 : 0.78)
  return -rail.grade * s + 0.64 + rise
}

// Zero means off the rail, otherwise this is the one-based rider/room index.
export function railAt(course, x, s) {
  for (let i = 0; i < course.rails.length; i++) {
    const rail = course.rails[i]
    if (s < rail.s) break
    if (s < rail.end && abs(x - railX(rail, s)) <= rail.width / 2 + 0.27) return i + 1
  }
  return 0
}

// A straight run-on needs the snow lip. A hop can put the feet onto the
// steel farther down, but only when crossing its top from above.
export function railContact(r, prev, nextY) {
  const index = railAt(r.course, r.x, r.s)
  if (!index) return
  const rail = r.course.rails[index - 1]
  const yaw = Math.atan(rail.slope)
  const top = railTop(rail, r.s)
  const crossing = r.air
    ? r.y >= railTop(rail, prev) - 0.04 && nextY <= top
    : prev < rail.s && abs(top - r.y) < 0.26
  if (crossing && abs(r.heading - yaw) <= 0.38 && !r.pivot && r.stumble < 0.3) {
    return { index, top }
  }
  // Clip the actual side of a feature. A near miss outside the coping
  // doesn't snap the rider onto the rail or change their line.
  const x = railX(rail, r.s)
  const margin = rail.width / 2 + 0.14
  if (nextY < top && abs(r.x - x) < margin - 1e-6) {
    return { edge: x + (r.x >= x ? margin : -margin), yaw }
  }
}

export const slideYaw = (r) => (r.backwards ? -1 : 1) * (r.slide || 0) * (Math.PI / 2)

export function railName(r) {
  if (r.slideMeters > 2 || r.slide > 0.6) return r.ride === 'skis' ? 'Ski slide' : 'Boardslide'
  return '50-50'
}

export function railPoints(r) {
  return Math.round(18 * (r.railMeters + r.slideMeters))
}

// On a feature the contact patch constrains travel. Steering loads one
// side, so a pop carries that momentum and a long lean slips off the edge.
export function grind(r, input, dt) {
  const rail = r.course.rails[r.rail - 1]
  const turn = input.turn ?? 0
  const side = Math.atan(rail.slope)
  const target = input.grab || (r.ride === 'skis' && rail.kind !== 'box')
  r.slide = clamp(r.slide + (target ? 1 : -1) * dt * 5.2)
  r.lean = clamp(r.lean + dt * (2.1 * turn - 0.38 * r.lean), -1, 1)
  r.speed = max(4, r.speed + (input.brake ? -10 : 0.45 - 0.83 * r.slide) * dt)
  const start = r.s
  const step = min(rail.end - start, r.speed * dt * Math.cos(side))
  r.s += step
  // Keep the rider's chosen lane on a wide deck, including a rival
  // riding alongside. On a tube the contact is a single line.
  const margin = max(0, rail.width / 2 - 0.62)
  const offset = r.x - railX(rail, start)
  const lane = clamp(offset, -margin, margin)
  r.x = railX(rail, r.s) + lane + (offset - lane) * Math.exp(-dt * 17)
  const y = railTop(rail, r.s)
  r.vy = (y - r.y) / dt
  r.y = y
  r.board += (side - r.board) * (1 - Math.exp(-dt * 18))
  r.heading = side
  r.impact *= Math.exp(-dt * 7)
  r.railMeters += step / Math.cos(side)
  r.slideMeters += (step * r.slide) / Math.cos(side)
  if (r.s >= rail.end || input.jump || abs(r.lean) >= 1) {
    // A lean-off needs just enough lift to clear the edge of a wide deck.
    const hop = input.jump ? 5.7 + 1.65 * r.tuck : r.s >= rail.end ? 0.45 : 0.65 + rail.width * 0.72
    r.vy = r.speed * (railTop(rail, r.s) - railTop(rail, r.s - 0.25)) * 4 * Math.cos(side) + hop
    r.heading += turn * 0.15 + r.lean * 0.19
    r.rail = 0
    r.air = dt
  }
}
