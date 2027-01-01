// The outer rings of a summit survey sample the same ground each time
// the inner grid moves. Keep one ring of half-step samples, in blocks
// aligned to the eight-cell scroll. Displaced peak edges bypass the cache.
function ridgeSampler(sample, step, cells) {
  const size = 16, side = Math.ceil(2 * cells / size)
  const blocks = new Array(side * side)
  return (e, n) => {
    const x = e * 2 / step, y = n * 2 / step
    if (!Number.isInteger(x) || !Number.isInteger(y)) return sample(e, n)
    const u = Math.floor(x / size), v = Math.floor(y / size)
    // Wrap into the same slots as the power-of-two grid scrolls.
    const slot = (u & (side - 1)) + side * (v & (side - 1))
    const block = blocks[slot] ??= { heights: new Float64Array(size * size) }
    if (block.u !== u || block.v !== v) {
      block.u = u
      block.v = v
      block.heights.fill(NaN)
    }
    const i = x - size * u + size * (y - size * v)
    if (Number.isNaN(block.heights[i])) block.heights[i] = sample(e, n)
    return block.heights[i]
  }
}

// Subdivide a distant triangle only where the measured ridge rises above
// its edge. Both faces use the same vertex. The snow engine stitches the
// two grid rims at 2:1. Called only when a coarse grid scrolls.
export function ridgeDetails(sample, { summit, ridgeFloor = 2260 } = {}) {
  const samplers = summit && new Map()
  let edges
  function refine({ attributes, index }, project, cells, { base, first, step, extra }, u, v) {
    let elevation = sample
    if (samplers) {
      if (!samplers.has(step)) samplers.set(step, ridgeSampler(sample, step, cells))
      elevation = samplers.get(step)
    }
    const { position, normal, pigment, uv } = attributes
    const row = cells + 1, start = base + row * row
    const half = cells / 2
    const ids = index.array
    const end = first + 6 * (cells * cells - half * half)
    let cursor = end, next = start
    // Each grid vertex can begin four undirected edges (E, NW, N, NE).
    edges ??= new Int32Array(4 * row * row)
    edges.fill(0)
    function midpoint(a, b) {
      const height = (position.getY(a) + position.getY(b)) / 2
      if (height < ridgeFloor) return 0
      const k = Math.min(a, b) - base, d = Math.abs(b - a)
      const key = 4 * k + (d === 1 ? 0 : d - row + 2)
      if (edges[key]) return Math.max(0, edges[key])
      edges[key] = -1
      if (next === start + extra) return 0
      const i = k % row, j = Math.floor(k / row)
      if (d === 1 && (!j || j === cells || ((j === v || j === v + half) && i >= u && i < u + half))) return 0
      if (d === row && (!i || i === cells || ((i === u || i === u + half) && j >= v && j < v + half))) return 0
      const e = (position.getX(a) + position.getX(b)) / 2
      const n = -(position.getZ(a) + position.getZ(b)) / 2
      if (summit && summitInset(summit, e, n) >= 0) return 0
      const h = elevation(e, n)
      if (h - height < 0.1 * step) return 0
      position.setXYZ(next, e, h, -n)
      for (let i = 0; i < 3; i++) {
        normal.array[3 * next + i] = (normal.array[3 * a + i] + normal.array[3 * b + i]) / 2
        pigment.array[4 * next + i] = (pigment.array[4 * a + i] + pigment.array[4 * b + i]) / 2
      }
      pigment.setW(next, 28)
      project(uv, next, e, n)
      edges[key] = next
      return next++
    }
    function append(a, b, c) {
      ids[cursor++] = a
      ids[cursor++] = b
      ids[cursor++] = c
    }
    // Rotate ABC so P always splits AB. Q and R are optional midpoints
    // on BC and CA. Reuse the original triangle's slot for the first face.
    function split(i, a, b, c, p, q, r) {
      ids[i] = p
      ids[i + 1] = b
      ids[i + 2] = q || c
      if (q) append(p, q, c)
      if (r) append(r, p, c)
      append(a, p, r || c)
    }
    for (let i = first; i < end; i += 3) {
      const a = ids[i], b = ids[i + 1], c = ids[i + 2]
      const p = midpoint(a, b), q = midpoint(b, c), r = midpoint(c, a)
      if (p) split(i, a, b, c, p, q, r)
      else if (q) split(i, b, c, a, q, r, p)
      else if (r) split(i, c, a, b, r, p, q)
    }
    return next - start
  }
  return { capacity: step => step >= 64 ? 3840 : 0, refine }
}

// Signed distance inside the square, full-height part of the summit patch.
export function summitInset([x, y], e, n) {
  return 960 - Math.max(Math.abs(e - x), Math.abs(n - y))
}
