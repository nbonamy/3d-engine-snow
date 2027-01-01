import { Ray, Triangle, Vector3 } from 'three'

// Keep a small alpha mask of the loaded larch atlas for the panorama.
// One panel includes both the branches and the sky between them.
export function treeCover(image) {
  const mask = document.createElement('canvas')
  const width = mask.width = 384, height = mask.height = 256
  const context = mask.getContext('2d')
  context.drawImage(image, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  return (u, v) => {
    const x = Math.round(u * (width - 1)), y = Math.round((1 - v) * (height - 1))
    return data[(y * width + x) * 4 + 3] >= 0.45 * 255
  }
}

// Only run on opening or moving the lookout and taking a photo. Cast once
// through the nearby trees, villages, station roofs and signs.
// Relief is tested separately by visiblePeaks.
export function unobstructed(peaks, origin, tiles, covered) {
  if (!peaks.length || !tiles) return peaks
  const rays = peaks.map(p => {
    const dir = new Vector3(p.at[0], p.height, -p.at[1]).sub(origin)
    const limit = p.subjectRadius ? Math.max(0, dir.length() - p.subjectRadius) ** 2 : dir.lengthSq()
    return { peak:p, ray:new Ray(origin, dir.normalize()), limit, hidden:false }
  })
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3(), weights = new Vector3()
  for (const tile of tiles.values()) {
    if (!tile) continue
    const { position, pigment, uv } = tile.attributes
    const indices = tile.index.array
    for (let i = 0; i < indices.length; i += 3) {
      const first = indices[i]
      const tree = pigment.getW(first) === 22
      if (tree && !covered) continue
      a.fromBufferAttribute(position, first)
      if (a.distanceToSquared(origin) > 180 ** 2) continue
      b.fromBufferAttribute(position, indices[i+1])
      c.fromBufferAttribute(position, indices[i+2])
      for (const sight of rays) {
        if (sight.hidden || !sight.ray.intersectTriangle(a, b, c, false, hit)) continue
        const d = hit.distanceToSquared(origin)
        if (d <= 0.04 || d >= sight.limit) continue
        if (tree) {
          const { x, y, z } = Triangle.getBarycoord(hit, a, b, c, weights)
          const u = x * uv.getX(first) + y * uv.getX(indices[i+1]) + z * uv.getX(indices[i+2])
          const v = x * uv.getY(first) + y * uv.getY(indices[i+1]) + z * uv.getY(indices[i+2])
          if (!covered(u, v)) continue
        }
        sight.hidden = true
      }
    }
  }
  return rays.filter(r => !r.hidden).map(r => r.peak)
}
