import { ridgeDetails, summitInset } from './ridges.js'

const { atan2, hypot, min, max, round } = Math

export function skyline(sample, points = [], { summit, ridgeFloor } = {}) {
  const peaks = points.map(p => ({ ...p, height: sample(...p.at) }))
  // The permanent high-resolution cap owns its silhouette at every distance.
  const moving = summit ? peaks.filter(p => summitInset(summit, ...p.at) < 0) : peaks
  const rings = new Map()
  function crests(level, cells) {
    if (level.step < 4) return
    const pins = new Map()
    rings.set(level.step, pins)
    return crestVertices(moving, level, cells, pins)
  }
  // The finest ring covering this peak determines its rendered position.
  // Use that point for the pin and zoom, keeping the survey for distances.
  function pinAt(peak) {
    let at = peak.at, finest = Infinity
    for (const [step, pins] of rings) if (step < finest && pins.has(peak)) {
      at = pins.get(peak)
      finest = step
    }
    return at
  }
  return { peaks, crests, pinAt, ridges: ridgeDetails(sample, { summit, ridgeFloor }) }
}

// Anchor the coarser terrain rings to measured crest samples.
// At an outer seam we share even vertices with the next ring and split
// its edge for each odd vertex. The skier's ground grid is unchanged.
export function crestVertices(peaks, { x, y, step }, cells, pins) {
  if (step < 4) return
  const row = cells + 1
  const vertices = new Map()
  for (const peak of peaks) {
    const { at: [e, n], height } = peak
    const u = (e - x) / step, v = (n - y) / step
    if (u < -1 || v < -1 || u >= cells + 1 || v >= cells + 1) continue
    const a = round(u / 2) * 2, b = round(v / 2) * 2
    const rim = !a || !b || a === cells || b === cells
    if (!rim && step === 4) {
      pins?.set(peak, peak.at)
      continue
    }
    const i = rim ? a : round(u), j = rim ? b : round(v)
    // Keep triangles upright even when a peak sits right between cells.
    const limit = (rim ? 0.62 : 0.31) * step
    const east = x + i * step, north = y + j * step
    const pt = {
      e: max(east - limit, min(east + limit, e)),
      n: max(north - limit, min(north + limit, n)),
      height,
    }
    vertices.set(j * row + i, pt)
    pins?.set(peak, [pt.e, pt.n])
  }
  if (!vertices.size) return
  // At the rim either endpoint may be a measured summit.
  function join(first, stride) {
    for (let i = 1; i < cells; i += 2) {
      const k = first + i * stride
      const a = vertices.get(k - stride), b = vertices.get(k + stride)
      if (!a && !b) continue
      const e = x + (k % row) * step, n = y + Math.floor(k / row) * step
      const de = stride === 1 ? step : 0, dn = stride === 1 ? 0 : step
      vertices.set(k, {
        e: ((a?.e ?? e - de) + (b?.e ?? e + de)) / 2,
        n: ((a?.n ?? n - dn) + (b?.n ?? n + dn)) / 2,
      })
    }
  }
  join(0, 1)
  join(cells * row, 1)
  join(0, row)
  join(cells, row)
  return vertices
}

// Trace the sightline through the same relief as the ski simulation.
// Ignore the final cap of a crest, where neighbouring samples can win
// by a few centimetres or the apparent summit is slightly foreshortened.
export function visiblePeaks({ sample, peaks = [], sight = Infinity, pinAt }, e, n, height, far = Infinity) {
  const visible = []
  const range = min(sight, far)
  for (const peak of peaks) {
    // A landmark can stand above its surveyed rock. Only raise the ray
    // and label, keeping the sampled ground for terrain refinement.
    const target = peak.height + (peak.offset ?? 0)
    const x = peak.at[0] - e, y = peak.at[1] - n, z = target - height
    const distance = hypot(x, y)
    if (distance < 45 || hypot(distance, z) > range) continue
    // At a pass, the crest can project just in front of its own high
    // point. Allow up to 0.34° or 3 m on the final shoulder.
    const shoulder = distance - min(100, 0.2 * distance)
    let blocked = false
    for (let d = 2; d < distance - min(24, distance * 0.04); d += d < 550 ? 3 : 12) {
      const t = d / distance
      const clearance = height + t * z - sample(e + t * x, n + t * y)
      const tolerance = d > shoulder ? min(3, d * 0.006) : min(2, 0.12 + d * 0.002)
      if (clearance < -tolerance) {
        blocked = true
        break
      }
    }
    if (blocked) continue
    const at = pinAt?.(peak) ?? peak.at
    const dx = at[0] - e, dy = at[1] - n
    visible.push({ ...peak, at, height: target, distance, heading: atan2(dx, dy), tilt: atan2(z, hypot(dx, dy)) })
  }
  return visible.sort((a, b) => a.heading - b.heading)
}
