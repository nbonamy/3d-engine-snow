import { Vector3 } from 'three'
import { worldPose } from './camera.js'
import { clamp } from './math.js'
import { placeLabels, planLabels } from './labels.js'
import { visiblePeaks } from './peaks.js'
import { treeCover, unobstructed } from './sightlines.js'

export { skyline, crestVertices } from './peaks.js'
export { ridgeDetails } from './ridges.js'
export { staticScenery } from './terrain.js'
export { visiblePeaks, treeCover, unobstructed }

const controls = `
      <div id="compass" tabindex="-1"></div>
      <div id="skyline"></div>
      <div id="peak-tools">
        <div>
          <button id="peak-left" aria-label="Previous summit">‹</button>
          <button id="peak-right" aria-label="Next summit">›</button>
        </div>
        <div>
          <button id="peak-minus" aria-label="Zoom out">−</button>
          <button id="peak-plus" aria-label="Zoom in">+</button>
        </div>
        <button id="peak-photo" title="Photograph this view (F)" aria-label="Photograph this view">
          <svg viewBox="0 0 24 24"><path d="M2 7h5l2-3h6l2 3h5v13H2z"/><circle cx="12" cy="13" r="4"/></svg>
        </button>
        <button id="back-to-snow"><kbd>V</kbd> Back to snow</button>
      </div>
`

const deg = Math.PI / 180
const difference = a => Math.atan2(Math.sin(a), Math.cos(a))
const eye = 2.5
const cardinals = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const arrows = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

function bearing(heading) {
  const degrees = (Math.round(heading / deg) % 360 + 360) % 360
  return cardinals[Math.round(degrees / 45) % 8] + '  ' + String(degrees).padStart(3, '0') + '°'
}

function setStem(button, { offset, rise }) {
  button.style.setProperty('--base', rise > 0 ? '100%' : '0%')
  button.style.setProperty('--stem', rise + 'px')
  button.style.setProperty('--offset', -offset + 'px')
}

// Attach to an existing photo dialog or create a standalone panorama.
// The host owns the ride clock, the shortcut to open V and any photo album.
export function panorama(rider, reset, { preferAhead = false, capture, hasTargets, selfie, title, openAlbum } = {}) {
  const view = document.querySelector('#lookout') ?? document.createElement('dialog')
  if (!view.isConnected) {
    view.id = 'lookout'
    document.body.append(view)
  }
  view.insertAdjacentHTML('beforeend', controls)
  const $ = s => view.querySelector(s)
  const skyline = $('#skyline'), compass = $('#compass')
  const tools = $('#peak-tools')
  const point = new Vector3()
  const touches = new Map()
  const held = new Set()
  let sweep, dx = 0, dy = 0
  let peaks = [], heading, tilt, fov, x, n, clear, last, screen, photo = false, self, covered, atlas
  function stopPan() {
    held.clear()
    sweep = null
    dx = dy = 0
  }
  function centre(p) {
    heading = p.heading
    tilt = p.tilt
  }
  function glide(p) {
    stopPan()
    const yaw = difference(p.heading - heading), pitch = p.tilt - tilt
    const duration = Math.min(0.65, 0.18 + Math.hypot(yaw, pitch) / 5)
    sweep = { heading, tilt, yaw, pitch, duration, time: 0, target: p }
  }
  // Follow the game clock instead of the operating system's key repeat.
  // Smooth the last few pixels of a drag without introducing free spin.
  function pan(delta) {
    if (sweep) {
      sweep.time += delta
      if (sweep.time >= sweep.duration) {
        centre(sweep.target)
        sweep = null
        return
      }
      const t = sweep.time / sweep.duration
      const eased = t * t * (3 - 2 * t)
      heading = sweep.heading + sweep.yaw * eased
      tilt = sweep.tilt + sweep.pitch * eased
      return
    }
    if (held.size) {
      const step = fov * deg * 1.2 * delta / Math.sqrt(held.size)
      for (const [x, y] of held) {
        dx += x * step
        dy += y * step
      }
    }
    if (!dx && !dy) return
    const fraction = Math.max(Math.abs(dx), Math.abs(dy)) < 0.00001 ? 1 : 1 - Math.exp(-32 * delta)
    heading += dx * fraction
    tilt = clamp(tilt + dy * fraction, -1.3, 1.3)
    dx *= 1 - fraction
    dy *= 1 - fraction
  }
  function survey(r, camera, tiles) {
    x = r.x
    n = r.s
    const previous = peaks
    const visible = clear ? visiblePeaks(r.course.terrain, x, n, r.y + eye, camera.far) : []
    peaks = unobstructed(visible, camera.position, tiles, covered)
    skyline.replaceChildren()
    for (const p of peaks) {
      const pin = document.createElement('button')
      const title = document.createElement('strong')
      title.textContent = p.name
      const info = document.createElement('span')
      const far = p.distance >= 1000
      const distance = far ? (p.distance / 1000).toFixed(1) + ' km' : Math.round(p.distance) + ' m'
      info.textContent = p.altitude.toLocaleString('en-US') + ' m  ·  ' + distance + ' away'
      pin.append(title, info)
      pin.onclick = () => glide(p)
      p.pin = pin
      skyline.append(pin)
    }
    $('#peak-left').parentNode.hidden = !peaks.length
    measure(previous)
  }
  function measure(previous) {
    // In multiplayer the observer can move during a drag. A fresh sightline
    // survey changes distances, but the same summits keep their positions.
    const keep = previous && last?.fov === fov && screen.width === innerWidth && screen.height === innerHeight
    // Measure together on entry, survey and resize, outside the pan loop.
    last = null
    for (const p of peaks) p.pin.hidden = false
    for (const p of peaks) {
      const old = keep ? previous.find(q => q.name === p.name && q.altitude === p.altitude) : null
      p.label = { half: p.pin.offsetWidth / 2 + 8, height: p.pin.offsetHeight, slot: old?.label.slot }
    }
    const dial = compass.getBoundingClientRect()
    const toolbar = tools.getBoundingClientRect()
    for (const p of peaks) if (p.label.slot) setStem(p.pin, p.label.slot)
    screen = {
      width: innerWidth, height: innerHeight, stem: innerHeight <= 460 ? 24 : 42,
      top: Math.max(8, dial.top - 12), bottom: Math.min(innerHeight - 8, toolbar.bottom + 10),
      obstacles: [
        { left: innerWidth / 2 - 52, right: innerWidth / 2 + 52, top: dial.top, bottom: dial.bottom },
        toolbar,
      ],
    }
  }
  function lens(portrait, keep = false) {
    stopPan()
    const r = worldPose(rider())
    self = portrait
    if (!keep) {
      fov = self ? 46 : 54
      heading = self ? r.board + Math.PI + 0.26 : r.heading
      tilt = self ? -0.15 : -0.1
    }
    $('#selfie').setAttribute('aria-pressed', self)
    $('#scenery').setAttribute('aria-pressed', !self)
  }
  function photograph(portrait, keep = false) {
    photo = true
    view.classList.add('photograph')
    view.ariaLabel = 'Photo mode'
    lens(portrait, keep)
    $('#camera-title').textContent = title(rider())
    $('#shutter').focus({ preventScroll: true })
  }
  function open(settings, camera = false) {
    if (view.open) return
    stopPan()
    touches.clear()
    reset()
    capture?.reset()
    const r = worldPose(rider())
    photo = false
    view.classList.remove('photograph')
    view.ariaLabel = 'Mountain panorama'
    fov = 48
    heading = r.heading
    compass.textContent = bearing(heading)
    tilt = 0.02
    clear = settings.weather === 'sunny' && !settings.night
    peaks = []
    x = null
    if (camera && capture) photograph(true)
    view.showModal()
    if (photo) $('#shutter').focus()
    else compass.focus()
  }
  function cycle(sign) {
    const from = sweep?.target.heading ?? heading
    let best = Infinity, pick
    for (const p of peaks) {
      let d = sign * difference(p.heading - from)
      if (d < 0.0001) d += Math.PI * 2
      if (d < best) {
        best = d
        pick = p
      }
    }
    glide(pick ?? { heading: from + sign * Math.PI / 6, tilt })
  }
  function zoom(factor) {
    fov = clamp(fov * factor, 13, 75)
  }
  function project(p, camera) {
    point.set(p.at[0], p.height, -p.at[1]).project(camera)
    point.x = (1 + point.x) * innerWidth / 2
    point.y = (1 - point.y) * innerHeight / 2
    return Math.abs(point.z) <= 1 && point.x >= 6 && point.x <= innerWidth - 6 &&
      point.y >= 6 && point.y <= innerHeight - 6
  }
  const byAngle = p => Math.abs(difference(p.heading - heading))
  function framePeaks(camera) {
    if (!preferAhead) {
      const nearest = peaks.reduce((a, b) => a.distance <= b.distance ? a : b)
      if (nearest.distance < 850) return centre(nearest)
    }
    // Keep the rider's bearing if a label fits. A steep descent can
    // put every summit below the controls, even when facing a peak.
    const ahead = peaks.filter(p => byAngle(p) < fov * deg * camera.aspect * 0.34)
    if (ahead.length) {
      const top = Math.max(...ahead.map(p => p.tilt))
      // From a summit, bring the valley into frame below the highest
      // visible ridge. At valley level keep headroom for the labels.
      tilt = preferAhead && top < tilt ? top : Math.max(tilt, top - fov * deg * 0.15)
      camera.rotation.set(tilt, -heading, 0, 'YXZ')
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      if (peaks.some(p => project(p, camera) && point.x >= p.label.half && point.x <= innerWidth - p.label.half &&
        point.y >= 110 + screen.stem && point.y <= innerHeight - 90)) return
    }
    centre(peaks.reduce((a, b) => byAngle(a) < byAngle(b) ? a : b))
  }
  function aim(camera, tiles, trees) {
    const r = worldPose(rider())
    if (atlas !== trees) {
      atlas = trees
      covered = null
    }
    if (photo && capture.pending && hasTargets && trees) covered ??= treeCover(trees)
    if (photo && self) return selfie(camera, r, heading, tilt, fov)
    camera.position.set(r.x, r.y + eye, -r.s)
    camera.fov = fov
    // At full zoom the riding near plane quantises distant slopes into
    // visible bands. The panorama eye sits 2.5 m above the snow.
    camera.near = Math.min(1.65, 38 / fov)
    if (!photo && (x == null || Math.hypot(r.x - x, r.s - n) > 5)) {
      const first = x == null
      if (clear && trees) covered ??= treeCover(trees)
      survey(r, camera, tiles)
      if (first && peaks.length) framePeaks(camera)
    }
    camera.rotation.set(tilt, -heading, 0, 'YXZ')
  }
  function label(camera, guest, tiles, canvas, actor) {
    if (photo) return capture.frame(rider(), self, camera, canvas, { guest, tiles, actor, covered: hasTargets && covered })
    if (screen.width !== innerWidth || screen.height !== innerHeight) measure()
    const zoomed = last && last.fov !== fov
    const replan = !last || zoomed
    if (!replan && last.heading === heading && last.tilt === tilt && camera.position.equals(last.position)) return
    last = { heading, tilt, fov, position: camera.position.clone() }
    const direction = bearing(heading)
    if (compass.textContent !== direction) compass.textContent = direction
    // Keep a label's offset for the whole pan, including time out of frame.
    const pins = []
    for (const p of peaks) {
      const label = p.label
      if (zoomed) {
        label.slot = null
        label.plan = null
      }
      if (!project(p, camera)) continue
      label.x = point.x
      label.y = point.y
      label.focused = p.heading === heading && p.tilt === tilt
      label.tilt = p.tilt
      pins.push(label)
    }
    // Honour the peak under the compass, then existing labels, then the
    // higher silhouette over its shoulders.
    pins.sort((a, b) => b.focused - a.focused || Boolean(b.slot) - Boolean(a.slot) || b.tilt - a.tilt)
    const placed = placeLabels(pins, screen)
    for (const { pin, label } of peaks) {
      // Move visible pins with the projected summit, keeping focus intact.
      const box = placed.find(b => b.pin === label)
      if (pin.hidden !== !box) pin.hidden = !box
      if (!box) continue
      pin.style.translate = box.x + 'px ' + box.bottom + 'px'
      if (label.slot && !label.focused) continue
      label.slot = { offset: box.x - label.x, rise: label.y - box.y }
      setStem(pin, label.slot)
    }
    if (replan) planLabels(peaks, screen, fov)
  }

  if (capture) {
    $('#peak-photo').onclick = () => photograph(false, true)
    $('#photo-out').onclick = () => zoom(1.24)
    $('#photo-in').onclick = () => zoom(1 / 1.24)
    $('#photo-home').onclick = () => lens(self)
    $('#selfie').onclick = () => lens(true)
    $('#scenery').onclick = () => lens(false)
    $('#close-camera').onclick = () => view.close()
  } else $('#peak-photo').remove()
  $('#peak-left').onclick = () => cycle(-1)
  $('#peak-right').onclick = () => cycle(1)
  $('#peak-minus').onclick = () => zoom(1.3)
  $('#peak-plus').onclick = () => zoom(1 / 1.3)
  $('#back-to-snow').onclick = () => view.close()
  view.onclose = () => {
    if (view.open) return
    stopPan()
    touches.clear()
    skyline.replaceChildren()
  }
  view.onkeydown = e => {
    // WebKit can leave the last modal focused for the next key press.
    if (!view.open || e.altKey || e.ctrlKey || e.metaKey) return
    e.stopPropagation()
    if (capture && e.code === 'KeyF' && !e.repeat && !e.shiftKey) return photo ? view.close() : photograph(false, true)
    if (photo) {
      if (e.code === 'KeyB' && !e.repeat) return openAlbum()
      if (e.code === 'KeyX' && !e.repeat && !e.shiftKey) return lens(!self)
      if (e.code === 'KeyR' && !e.repeat) return lens(self)
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) capture.press()
        return
      }
    }
    if (e.code === 'KeyV' && !e.repeat) return view.close()
    if (e.key === '+' || e.key === '=') zoom(0.9)
    if (e.key === '-') zoom(1.1)
    const arrow = arrows[e.key]
    if (!arrow) return
    e.preventDefault()
    if (e.repeat || held.has(arrow)) return
    sweep = null
    held.add(arrow)
    // A quick tap can start and end between two rendered frames.
    dx += arrow[0] * fov * deg / 48
    dy += arrow[1] * fov * deg / 48
  }
  view.onkeyup = e => { held.delete(arrows[e.key]) }
  addEventListener('blur', stopPan)
  view.onpointerdown = e => {
    if (e.target.closest('button,a') || e.button !== 0 || touches.size >= 2) return
    if (sweep || held.size) stopPan()
    view.setPointerCapture(e.pointerId)
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  view.onpointermove = e => {
    const p = touches.get(e.pointerId)
    if (!p) return
    if (touches.size > 1) {
      const other = [...touches.values()].find(q => q !== p)
      const before = Math.hypot(p.x - other.x, p.y - other.y)
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y)
      if (before && after) zoom(before / after)
    } else {
      const scale = fov * deg / innerHeight
      dx -= (e.clientX - p.x) * scale
      dy += (e.clientY - p.y) * scale
    }
    p.x = e.clientX
    p.y = e.clientY
  }
  view.onlostpointercapture = e => touches.delete(e.pointerId)
  view.onwheel = e => zoom(Math.exp(e.deltaY * 0.001))
  return {
    open, close: () => view.close(), isOpen: () => view.open, isPhoto: () => photo, pan, aim, label,
    get capturing() { return photo && capture.pending },
  }
}
