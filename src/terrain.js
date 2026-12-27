import { BufferAttribute, BufferGeometry, DynamicDrawUsage, PlaneGeometry } from 'three'
import { stripIndices, stripVertices } from './spray.js'
import { clamp } from './math.js'

const { sin, cos, round, sqrt, min } = Math

// Nested grids follow the camera in the original east/north coordinate
// system. A level only refills after a multiple of eight grid intervals.
// Coarse cells under the finer patch are omitted. At its rim, interpolate
// the odd vertices along the coarser edges so there's no gap at a cliff.
const cells = 128,
  row = cells + 1,
  vertices = row * row
const faceCount = 6 * cells * cells
const rimCount = faceCount * 0.75
const maxGroomStep = 2
const street = [0.16, 0.19, 0.23], water = [0.023, 0.135, 0.17]

// Both the rolling grid and the scenery that follows it use this layout.
// The outer ring can lag the camera by four cells as the grid scrolls.
function layout(tracks, terrain) {
  const levels = []
  let vertex = tracks * stripVertices, first = tracks * stripIndices
  for (let step = 0.5; ; step *= 2) {
    const extra = terrain?.ridges?.capacity(step) ?? 0
    levels.push({ step, base: vertex, first, extra })
    vertex += vertices + extra
    first += (step === 0.5 ? faceCount : rimCount) + extra * 6
    if (step >= 256 && step * (cells / 2 - 4) >= (terrain?.sight ?? 0)) break
  }
  return { levels, vertex, first }
}

export function terrainEnd(tracks, terrain) {
  const { vertex, first } = layout(tracks, terrain)
  return { vertex, first }
}

// Invert the optional near-field sampling of the landscape texture.
// Explore supplies its own projection for the valley and distant peaks.
function landscapeUV({ map: [cx, cy, size, focus = 1], textureAxis }) {
  const centre = size * focus
  const edge = 2 * (1 - focus)
  const coord = textureAxis ?? ((d) => 0.5 + d / (centre + edge * Math.abs(d)))
  return (uv, i, e, n) => uv.setXY(i, coord(e - cx), coord(n - cy))
}

// Keep the skyline of a surveyed peak independent of the moving coarse
// grids. Submerge the rim in the outer terrain to hide the join.
function summit(b, terrain, project) {
  const {
    summit: [x, y],
    sample,
  } = terrain
  const g = new PlaneGeometry(2304, 2304, 144, 144).rotateX(-Math.PI / 2)
  const { position, uv } = g.attributes
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i),
      v = -position.getZ(i)
    const e = x + u,
      n = y + v
    const rim = clamp((Math.max(Math.abs(u), Math.abs(v)) - 960) / 192)
    position.setXYZ(i, e, sample(e, n) - 200 * rim ** 2, -n)
    project(uv, i, e, n)
  }
  g.computeVertexNormals()
  b.emit(g, [0.85, 0.89, 0.97, 28])
}

// A scroll moves whole rows of world samples within the same buffers.
// Leave out both rims and their immediate neighbours: the coarse-edge
// interpolation changes the heights at the rim and the normals beside it.
function scrollInterior(attributes, base, dx, dy) {
  const left = 2 + Math.max(0, -dx), right = row - 2 - Math.max(0, dx)
  const top = 2 + Math.max(0, -dy), bottom = row - 2 - Math.max(0, dy)
  if (left >= right || top >= bottom) return
  for (const { array, itemSize } of attributes) {
    const shift = (dy * row + dx) * itemSize
    const length = (right - left) * itemSize
    // copyWithin handles horizontal overlap. Visit the rows in the order
    // that leaves the next source intact when scrolling vertically.
    for (let j = top; j < bottom; j++) {
      const y = dy < 0 ? bottom - 1 - (j - top) : j
      const dest = (base + y * row + left) * itemSize
      array.copyWithin(dest, dest + shift, dest + shift + length)
    }
  }
  return (i, j) => i >= left && i < right && j >= top && j < bottom
}

export function relief(b, course, tracks = 1, piste) {
  const grid = new BufferGeometry()
  const { levels, vertex, first: end } = layout(tracks, course.terrain)
  const count = vertex - tracks * stripVertices
  for (const name of ['position', 'normal'])
    grid.setAttribute(name, new BufferAttribute(new Float32Array(count * 3), 3))
  grid.setIndex(new BufferAttribute(new Uint32Array(end - tracks * stripIndices), 1))
  // Three chooses the merged index width from the highest referenced vertex.
  // Reserve the full grid even without scenery after it. connect replaces this triangle.
  grid.index.array.fill(count - 1, 0, 3)
  b.emit(grid, [1, 1, 1, 23])
  const { terrain, ground } = course
  const { sample, treeline } = terrain
  const project = landscapeUV(terrain)
  if (terrain.summit) summit(b, terrain, project)
  const heights = new Float32Array(vertices)
  return (model) => {
    const {
      index,
      attributes: { position, normal, pigment, uv },
    } = model.geometry
    for (const a of [index, position, normal, pigment, uv]) a.setUsage(DynamicDrawUsage)
    // Piste UVs cover only surveyed strips. Cache the projection separately
    // so scrolling never copies an old texture coordinate onto an unmapped
    // vertex beside a groomed triangle. NaN marks a missing projection.
    const pisteEnd = levels.find(level => level.step > maxGroomStep).base
    const pisteUV = piste && new BufferAttribute(new Float32Array(2 * pisteEnd), 2)
    function upload(attr, first, n) {
      attr.addUpdateRange(first * attr.itemSize, n * attr.itemSize)
      attr.needsUpdate = true
    }
    function surface(level, base, x, y) {
      const { step } = level
      const shiftX = (x - level.x) / step, shiftY = (y - level.y) / step
      level.x = x
      level.y = y
      const crests = terrain.crests?.(level, cells)
      const groom = piste && step <= maxGroomStep
      // Pinned peaks may move independently of the grid as the rings shift.
      const regular = !crests?.size && !level.extra
      const kept = regular && level.regular &&
        scrollInterior([position, normal, pigment, groom ? pisteUV : uv], base, shiftX, shiftY)
      level.regular = regular
      for (let j = 0, k = 0; j < row; j++)
        for (let i = 0; i < row; i++, k++) {
          if (kept && kept(i, j)) {
            heights[k] = position.getY(base + k)
            continue
          }
          const e = x + i * step,
            n = y + j * step
          heights[k] = ground(e, n)
          if (step >= 16 && terrain.summit) {
            const r = Math.max(Math.abs(e - terrain.summit[0]), Math.abs(n - terrain.summit[1]))
            heights[k] -= 200 * clamp((960 - r) / 420)
          }
        }
      if (crests) for (const [k, pt] of crests) heights[k] = pt.height ?? heights[k]
      for (let i = 1; i < cells; i += 2) {
        for (const k of [i, vertices - 1 - i]) heights[k] = 0.5 * (heights[k - 1] + heights[k + 1])
        for (const k of [i * row, i * row + cells]) heights[k] = 0.5 * (heights[k - row] + heights[k + row])
      }
      for (let j = 0, k = 0; j < row; j++)
        for (let i = 0; i < row; i++, k++) {
          if (kept && kept(i, j)) continue
          const crest = crests?.get(k)
          const e = crest?.e ?? x + i * step,
            n = crest?.n ?? y + j * step,
            h = heights[k]
          const dx =
            (heights[k + (i < cells ? 1 : 0)] - heights[k - (i ? 1 : 0)]) / (i && i < cells ? step * 2 : step)
          const dn =
            (heights[k + (j < cells ? row : 0)] - heights[k - (j ? row : 0)]) /
            (j && j < cells ? step * 2 : step)
          const grade = sqrt(dx * dx + dn * dn)
          const unit = 1 / sqrt(1 + grade * grade)
          const d = base + k
          position.setXYZ(d, e, h, -n)
          normal.setXYZ(d, -dx * unit, unit, dn * unit)
          if (step >= 8) {
            project(uv, d, e, n)
            const crag = terrain.peaks ? clamp((grade - 0.49) * 2.4) : 0
            pigment.setXYZW(d, 0.85 - crag * 0.39, 0.89 - crag * 0.36, 0.97 - crag * 0.29, 28)
            continue
          }
          const mask = sample(e, n, true)
          const trail = clamp(-mask)
          if (groom) pisteUV.setX(d, NaN)
          if (groom && piste.map(e, n, mask, pisteUV, d)) {
            const c = 0.95 + 0.018 * sin(0.35 * e + 0.22 * n) + 0.01 * cos(0.8 * n - 0.41 * e)
            pigment.setXYZW(d, c * 1.02, c * 1.01, c, piste.surface.id)
            continue
          }
          if (terrain.floor && !trail && h < 1770) {
            const way = terrain.floor(e, n)
            if (way) {
              const weight = Math.abs(way) * clamp((1770 - h) / 90)
              const snow = 0.85 * (1 - weight)
              const colour = way > 0 ? street : water
              pigment.setXYZW(d, snow + colour[0]*weight, snow + colour[1]*weight, snow + colour[2]*weight, 23)
              continue
            }
          }
          const trees = clamp(mask) * clamp((treeline - h) / 60)
          const grain = sin(1.71 * e + n * 0.83) * cos(n * 0.67 - e * 0.78)
          const lee = sin(0.047 * e + 0.03 * n + 1.5 * sin(0.04 * e)) * 0.5 + sin(n * 0.19 - e * 0.11) * 0.19
          const stripe = sin(0.8 * e + 0.23 * n + 0.4 * sin(0.4 * n))
          // The piled bank beside a groomed run can be as steep as a cliff.
          // Keep the snow cover across its shoulder before exposing rock.
          const rock = clamp((grade - 0.56 + 0.18 * lee + 0.1 * grain) * 2.65) * clamp(1 - 25 * trail)
          let shade = (0.87 + 0.09 * lee + 0.055 * grain + 0.03 * stripe) * (1 - 0.68 * trees)
          shade += trail * (0.95 + 0.03 * grain + 0.021 * stripe - shade)
          if (rock > 0.64 && step < 2) {
            const c = (0.81 + 0.18 * grain + 0.19 * lee) * (1.44 - rock * 0.91)
            pigment.setXYZW(d, c * 0.93, c * 0.98, c, 31)
          } else {
            const c = shade * (1 - 0.76 * rock) * (1 - 0.18 * min(trail, 1 - trail))
            pigment.setXYZW(
              d,
              c * (0.94 + 0.08 * trail),
              c * (0.98 + 0.03 * trail),
              c * (1.07 - 0.08 * trail),
              23,
            )
          }
        }
      if (groom) {
        for (let d = base; d < base + vertices; d++) {
          const u = pisteUV.getX(d)
          if (!Number.isNaN(u)) uv.setXY(d, u, pisteUV.getY(d))
        }
      }
      if (groom || step >= 8) upload(uv, base, vertices)
      for (const attr of [position, normal, pigment]) upload(attr, base, vertices)
    }
    function connect(level, prev, base, first) {
      const dst = index.array
      let cursor = first
      const u = prev ? (prev.x - level.x) / level.step : -cells
      const v = prev ? (prev.y - level.y) / level.step : -cells
      for (let j = 0; j < cells; j++)
        for (let i = 0; i < cells; i++) {
          if (j >= v && j < v + cells / 2 && i >= u && i < u + cells / 2) continue
          const p = base + j * row + i
          const q = p + row
          // Keep diagonals along contours. Both triangles end on their
          // shared corner so a change of surface never splits a cell.
          if (
            Math.abs(position.getY(p) - position.getY(q + 1)) <
            Math.abs(position.getY(q) - position.getY(p + 1))
          ) {
            dst[cursor++] = p
            dst[cursor++] = p + 1
            dst[cursor++] = q + 1
            dst[cursor++] = q
            dst[cursor++] = p
            dst[cursor++] = q + 1
            continue
          }
          dst[cursor++] = p
          dst[cursor++] = p + 1
          dst[cursor++] = p + row
          dst[cursor++] = p + 1
          dst[cursor++] = p + row + 1
          dst[cursor++] = p + row
        }
      if (level.extra) {
        const used = terrain.ridges.refine(model.geometry, project, cells, level, u, v)
        for (const attr of [position, normal, pigment, uv]) upload(attr, base + vertices, used)
        dst.fill(base, cursor + used * 6, cursor + level.extra * 6)
        cursor += level.extra * 6
      }
      upload(index, first, cursor - first)
    }
    return (e, n) => {
      for (let i = 0; i < levels.length; i++) {
        const level = levels[i],
          step = level.step,
          prev = levels[i - 1]
        const x = (round(e / (8 * step)) * 8 - cells / 2) * step
        const y = (round(n / (8 * step)) * 8 - cells / 2) * step
        const { base, first } = level
        level.changed = x !== level.x || y !== level.y
        if (level.changed) surface(level, base, x, y)
        if (!level.ready || (prev && (level.changed || prev.changed))) connect(level, prev, base, first)
        level.ready = true
      }
    }
  }
}

export function alpineSky(sun, clear = false) {
  return `
vec3 atmosphere(vec3 d){
  vec3 ray=normalize(vec3(${sun.map((v) => v.toFixed(5)).join(',')}));
  float high=smoothstep(-.05,${clear ? '.46' : '.55'},d.y);
  vec3 c=mix(${clear ? 'vec3(.36,.51,.75),vec3(.024,.098,.252)' : 'vec3(.64,.77,.94),vec3(.09,.29,.62)'},sqrt(high));
  float a=length(ray-d);
  vec2 p=d.xz/max(.075,d.y+.03);
  p*=${clear ? 'vec2(1.52,3.35)' : 'vec2(1.6,4.)'};
  float clouds=.56*noise(p)+.28*noise(p*2.7)+.16*noise(p*6.6);
  float veil=smoothstep(${clear ? '.55' : '.43'},.88,clouds)*smoothstep(.0,.13,d.y);
  c=mix(c,vec3(1.,.945,.94),veil*${clear ? '.42' : '.64'});
  return c+vec3(1.,.78,.53)*(.58*exp(-a*3.2)+2.4*exp(-a*21.)+11.*(1.-smoothstep(.011,.013,a)));
}`
}
