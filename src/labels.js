import { clamp } from './math.js'

// Labels and markers use CSS pixels. A leader joins the middle of the
// label's near edge (x, y) to the exact projected position of its pin.
const at = (line, y) => line.x + line.slope * (y - line.y)
const overlaps = (a, b, gap = 8) => a.left < b.right && a.right > b.left && a.top < b.bottom + gap && a.bottom > b.top - gap
const covers = (a, p) => p.x > a.left && p.x < a.right && p.y > a.top - 12 && p.y < a.bottom + 12

function cuts(box, line) {
  const top = Math.max(box.top - 4, line.start)
  const bottom = Math.min(box.bottom + 4, line.end)
  if (top > bottom) return false
  const a = at(line, top), b = at(line, bottom)
  return Math.min(a, b) < box.right && Math.max(a, b) > box.left
}

function crosses(a, b) {
  const top = Math.max(a.start, b.start)
  const bottom = Math.min(a.end, b.end)
  return top < bottom && (at(a, top) - at(b, top)) * (at(a, bottom) - at(b, bottom)) < 0
}

// Leave 7 px around other dots, except when the peaks themselves coincide.
function grazes(line, p) {
  if (p.y < line.start || p.y > line.end) return false
  const dx = p.x - line.pin.x, dy = p.y - line.pin.y
  if (dx * dx + dy * dy < 100) return false
  const gap = at(line, p.y) - p.x
  return gap * gap < 49 * (1 + line.slope * line.slope)
}

function labelBox(pin, offset, rise, half = pin.half) {
  const { height } = pin
  const x = pin.x + offset, y = pin.y - rise
  return {
    pin, x, y, left: x - half, right: x + half,
    top: rise > 0 ? y - height : y, bottom: rise > 0 ? y : y + height,
    start: Math.min(pin.y, y), end: Math.max(pin.y, y), slope: -offset / rise,
  }
}

function blocked(box, placed, screen, gap) {
  return screen.obstacles.some(q => overlaps(box, q) || cuts(q, box)) ||
    placed.some(q => overlaps(box, q, gap) || cuts(box, q) || cuts(q, box) || crosses(box, q))
}

function anchored(pin, placed, screen) {
  // Perspective can squeeze the space between neighbouring labels. Use
  // the spare padding before giving up a label, never change its offset.
  const { offset, rise } = pin.slot ?? pin.plan
  const box = labelBox(pin, offset, rise, pin.half - 6)
  if (box.left < 0 || box.right > screen.width || box.top < screen.top || box.bottom > screen.bottom) return
  if (blocked(box, placed, screen, 2)) return
  if (placed.some(q => covers(box, q.pin) || covers(q, pin))) return
  return box
}

function position(pin, pins, placed, screen, tight = false) {
  const { x, y, half, height, focused } = pin
  if (2 * half > screen.width || placed.some(box => covers(box, pin))) return
  // Try the usual stem first. A finer search can fit a crowded group
  // between the compass and toolbar without shrinking the tap targets.
  const stem = tight ? 18 : screen.stem
  const row = tight ? 18 : height + 10
  const step = tight || screen.vertical ? 12 : 24
  const lateralCost = focused ? 28 : screen.vertical ? 3 : 1.4
  const spread = tight ? 6 : screen.stem === 24 ? 4 : 2
  let best, cost = Infinity
  for (const above of [true, false]) {
    const room = (above ? y - screen.top : screen.bottom - y) - height
    if (room < 16) continue
    // Prefer sky to snow and keep the selected label over the compass axis.
    const penalty = above ? 0 : 180
    for (let d = Math.min(stem, room); d + penalty < cost; d = Math.min(room, d + row)) {
      const rise = above ? d : -d
      const reach = Math.min(d * spread, 380)
      // Search outwards from the summit, alternating right and left.
      for (let shift = 0; Math.abs(shift) <= reach; shift = shift > 0 ? -shift : step - shift) {
        const centre = pin.plan && !focused ? x + shift : clamp(x + shift, half, screen.width - half)
        const offset = centre - x
        let score = penalty + d + Math.abs(offset) * lateralCost
        if (score >= cost) continue
        const box = labelBox(pin, offset, rise)
        if (blocked(box, placed, screen)) continue
        if (pins.some(p => covers(box, p) || grazes(box, p))) {
          if (!focused) continue
          // The selected peak must remain reachable even on a short screen.
          score += 1000
          if (score >= cost) continue
        }
        best = box
        cost = score
      }
      if (d === room) break
    }
  }
  return best
}

function arrange(pins, screen) {
  const placed = [], fresh = [], missing = []
  // An existing label travels with its peak, even after leaving the view.
  // When the edge or a control gets in the way, wait for that spot to clear.
  for (const pin of pins) {
    let box = (pin.slot || pin.plan) && anchored(pin, placed, screen)
    if (!box && pin.focused) box = position(pin, pins, placed, screen)
    if (box) placed.push(box)
    else if (!pin.slot) fresh.push(pin)
  }
  const reserved = placed.length
  for (const pin of fresh) {
    const box = position(pin, pins, placed, screen) ?? position(pin, pins, placed, screen, true)
    if (box) placed.push(box)
    else missing.push(pin)
  }
  // An early choice can block the only way out for a neighbouring peak.
  // Try moving just one label, retaining every summit already on screen.
  for (const pin of missing) {
    for (let i = placed.length - 1; i >= reserved; i--) {
      const other = placed[i]
      if (Math.abs(other.x - pin.x) > 360) continue
      const rest = placed.filter(b => b !== other)
      const added = position(pin, pins, rest, screen)
      if (!added) continue
      rest.push(added)
      const moved = position(other.pin, pins, rest, screen, true)
      if (!moved) continue
      placed[i] = moved
      placed.push(added)
      break
    }
  }
  // Let a new label enter in its natural position instead of sticking
  // to the edge of the screen and carrying that shift across the view.
  return placed.filter(box => box.left >= 0 && box.right <= screen.width)
}

export function placeLabels(pins, screen) {
  const boxes = arrange(pins, screen)
  if (pins.some(p => p.slot || p.plan)) return boxes
  // Long diagonals make a label leave the frame well before its summit.
  // On entry try placing the outer peaks first, favouring taller stems.
  if (boxes.length === pins.length && boxes.every(b => Math.abs(b.x - b.pin.x) <= b.pin.half)) return boxes
  const distance = pin => Math.abs(pin.x - screen.width / 2)
  const outer = pins.slice().sort((a, b) => distance(b) - distance(a))
  const compact = arrange(outer, { ...screen, vertical: true })
  if (compact.length !== boxes.length) return compact.length > boxes.length ? compact : boxes
  const cost = group => group.reduce((sum, b) => sum + Math.hypot(2 * (b.x - b.pin.x), b.y - b.pin.y), 0)
  return cost(compact) < cost(boxes) ? compact : boxes
}

// Perspective spreads peaks apart at the edges of the lens. Plan new
// labels once at the centre's pixels per radian so they will still fit
// when panned into the middle. Unroll the panorama at its largest gap.
export function planLabels(peaks, screen, fov) {
  if (peaks.every(p => p.label.slot)) return
  const turn = 2 * Math.PI
  const scale = screen.height / (2 * Math.tan(fov * Math.PI / 360))
  const bearings = peaks.map(p => p.heading).sort((a, b) => a - b)
  let start = bearings[0], gap = start + turn - bearings.at(-1)
  for (let i = 1; i < bearings.length; i++) {
    const d = bearings[i] - bearings[i - 1]
    if (d > gap) {
      start = bearings[i]
      gap = d
    }
  }
  const pins = peaks.map(({ label, heading, tilt }) => ({
    label, tilt, half: label.half, height: label.height, slot: label.slot,
    x: screen.width + scale * ((heading - start + turn) % turn),
    y: -scale * tilt,
  })).sort((a, b) => b.tilt - a.tilt)
  const limit = screen.height + scale * Math.PI / 2
  const strip = { width: turn * scale + 2 * screen.width, top: -limit, bottom: limit, stem: screen.stem, obstacles: [] }
  for (const { pin, x, y } of arrange(pins, strip)) {
    if (!pin.slot) pin.label.plan = { offset: x - pin.x, rise: pin.y - y }
  }
}
