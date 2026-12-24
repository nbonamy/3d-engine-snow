const { abs, sin, cos, floor, min, max } = Math
const bin = (x) => floor(x / 16)
const key = (x, y) => x * 65536 + y

// Each pair of surveyed cross-sections bounds one stretch of piste. Index
// those stretches once so the moving ground grids only search nearby bends.
export function grooming(course, weather) {
  if (weather === 'snow') return null
  const surface = { id: 21, texture: 'corduroy', roughness: 0.74, relief: weather === 'fog' ? 0.009 : 0.016 }
  if (course.stadium)
    return {
      surface,
      contains: (x, s) => abs(x - course.centre(s)) < course.width(s) - 2,
    }
  if (course.network) return networkGrooming(course.network, surface)
  if (!course.terrain) return null
  const { terrain, fork } = course
  const { unmarked: gap, groomedRuns } = course.settings
  const bins = new Map()
  function section(route, s) {
    const { e, n, axis } = route.world(route.centre(s), s)
    const w = route.width(s)
    const x = cos(axis),
      y = sin(axis)
    // Pad the UVs past the last visible rib for triangles crossing the edge.
    const dx = abs(x) * (w + 4),
      dy = abs(y) * (w + 4)
    return { s, e, n, x, y, w, left: bin(e - dx), right: bin(e + dx), low: bin(n - dy), high: bin(n + dy) }
  }
  function add(route, start, end) {
    const spacing = (route.finish + (route.terrain.runout ?? 0)) / (route.terrain.stations.length - 1)
    let a = section(route, start)
    for (let i = start < 0 ? 0 : floor(start / spacing) + 1; a.s < end; i++) {
      const b = section(route, min(end, i * spacing))
      const span = { a, b }
      for (let x = min(a.left, b.left); x <= max(a.right, b.right); x++)
        for (let y = min(a.low, b.low); y <= max(a.high, b.high); y++) {
          const k = key(x, y)
          if (!bins.has(k)) bins.set(k, [])
          bins.get(k).push(span)
        }
      a = b
    }
  }
  if (groomedRuns) {
    for (const [from, to] of groomedRuns) add(course, from, to)
  } else add(course, -32, course.finish + (terrain.runout ?? 0) + 4)
  // Both paths share the ground grid. Only add the loop's separate stretch.
  if (fork) add(fork.loop, fork.split, fork.merge + fork.loop.finish - course.finish)

  function map(e, n, mask, uv, index) {
    const spans = bins.get(key(bin(e), bin(n)))
    if (!spans) return false
    let u = 0,
      weight = 0,
      groomed = false
    for (let i = 0; i < spans.length; i++) {
      const { a, b } = spans[i]
      const from = (e - a.e) * a.y + (n - a.n) * a.x
      if (from < 0) continue
      const to = (b.e - e) * b.y + (b.n - n) * b.x
      // On an exact station boundary, count only the span starting here.
      if (to <= 0) continue
      const t = from / (from + to)
      const dx = e - a.e - t * (b.e - a.e)
      const dy = n - a.n - t * (b.n - a.n)
      const cross = dx * (a.x + t * (b.x - a.x)) - dy * (a.y + t * (b.y - a.y))
      const edge = abs(cross) - (a.w + t * (b.w - a.w))
      if (edge > 4) continue
      const s = a.s + (b.s - a.s) * t
      if (edge < 0 && mask < -0.1 && (!gap || s < gap[0] || s >= gap[1])) groomed = true
      if (fork && uv) {
        // Share the passes where the two lines overlap. Favour the nearer
        // piste outside an 8 m radius and taper to zero past its shoulder.
        const w = min(10, 4 - edge) ** 2 / (8 * 8 + cross * cross)
        u += w * cross
        weight += w
      } else {
        uv?.setXY(index, 0.5 + cross / 15.36, s / 38.4)
        if (groomed) return true
      }
    }
    // Both branches share a summit. Using their individual distances for
    // wear marks would stretch the texture by 844 m where they rejoin.
    if (weight) uv.setXY(index, 0.5 + u / weight / 15.36, Math.hypot(e, n) / 38.4)
    return groomed
  }
  // The cut and spray use the same boundary as the rendered snow.
  function contains(x, s, route = course) {
    const { e, n } = route.world(x, s)
    return map(e, n, terrain.sample(e, n, true))
  }
  return { map, surface, contains }
}

// The same centre lines grade the snow and determine where tracks cut into it.
function networkGrooming(network, surface) {
  function map(e, n, mask, uv, index) {
    const hit = network.locate(e, n)
    if (!hit) return false
    uv?.setXY(index, 0.5 + hit.offset / 15.36, Math.hypot(e, n) / 38.4)
    return hit.distance < hit.edge.width / 2
  }
  return { surface, map, contains: map }
}
