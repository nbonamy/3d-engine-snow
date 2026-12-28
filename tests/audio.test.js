import test from 'node:test'
import assert from 'node:assert/strict'
import { createModelBuilder } from '@nbonamy/3d'
import { sound } from '@nbonamy/3d-engine-snow/audio.js'
import { grooming } from '@nbonamy/3d-engine-snow/grooming.js'
import { createRun } from '@nbonamy/3d-engine-snow/run.js'
import { track } from '@nbonamy/3d-engine-snow/spray.js'
import { advance, course, mountain, survey } from './fixtures.js'

// Capture the Web Audio graph and scheduled parameters without a browser or speakers.
function audioGraph(t) {
  const sources = [], oscillators = [], gains = []
  const param = () => ({
    value: 0,
    setTargetAtTime(v) { this.value = v },
    setValueAtTime(v) { this.value = v },
    linearRampToValueAtTime(v) { this.value = v },
    exponentialRampToValueAtTime(v) { this.value = v },
  })
  function node(props) {
    return {
      ...props,
      connect(next) { this.output = next; return next },
      start(time) { this.started = time },
      stop(time) { this.stopped = time },
    }
  }
  const graph = {
    sources, oscillators, gains,
    currentTime: 3,
    sampleRate: 16000,
    destination: {},
    createBuffer(channels, length, rate) {
      return { duration: length / rate, getChannelData: () => new Float32Array(length) }
    },
    createBufferSource() {
      const source = node({})
      sources.push(source)
      return source
    },
    createOscillator() {
      const oscillator = node({ frequency: param() })
      oscillators.push(oscillator)
      return oscillator
    },
    createGain() {
      const gain = node({ gain: param() })
      gains.push(gain)
      return gain
    },
    createBiquadFilter: () => node({ frequency: param() }),
    createStereoPanner: () => graph.panner = node({ pan: param() }),
  }
  const original = globalThis.AudioContext
  globalThis.AudioContext = class { constructor() { return graph } }
  t.after(() => {
    if (original) globalThis.AudioContext = original
    else delete globalThis.AudioContext
  })
  return graph
}

test('the seven continuous bands share a three-second buffer and pan the turn bus on either edge', (t) => {
  const graph = audioGraph(t)
  const mix = sound()
  const r = createRun('freeride', course(), 'skis')
  mix.update(r, false)
  assert.equal(graph.sources.length, 0)
  mix.wake()
  assert.equal(graph.sources.length, 7)
  const buffer = graph.sources[0].buffer
  assert.equal(buffer.duration, 3)
  assert.ok(graph.sources.every(s => s.loop && s.buffer === buffer))
  const turn = graph.sources.map(s => s.output.output).filter(g => g.output === graph.panner)
  assert.equal(turn.length, 4)
  assert.equal(graph.panner.output, graph.gains[0])
  assert.equal(graph.gains[0].output, graph.destination)
  // Hold each edge for 600 ms, releasing it for 200 ms between turns.
  for (const ride of ['skis', 'board']) {
    const rider = createRun('freeride', course(), ride)
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 72; i++) advance(rider, { turn: sign })
      mix.update(rider, false)
      assert.ok(graph.panner.pan.value * sign < -0.5)
      assert.ok(turn.every(g => g.gain.value > 0))
      for (let i = 0; i < 24; i++) advance(rider, {})
    }
  }
  mix.silence()
  assert.ok(graph.gains.slice(1).every(g => g.gain.value === 0))
  assert.equal(mix.mute(), true)
  assert.equal(graph.gains[0].gain.value, 0)
  assert.equal(mix.mute(), false)
  assert.equal(graph.gains[0].gain.value, 0.74)
})

test('board scrape follows the current groomed surface, even before the next track sample', (t) => {
  const graph = audioGraph(t)
  const mix = sound()
  mix.wake()
  t.mock.method(Math, 'random', () => 0.5)
  function levels(r, brake = false) {
    mix.update(r, brake)
    const [sweep, hiss, wind, edge, low, crust, rumble] = graph.sources.map(s => s.output.output.gain.value)
    return { sweep, hiss, wind, edge, low, crust, rumble, pan: graph.panner.pan.value }
  }
  function draw(r, weather) {
    const b = createModelBuilder(64)
    const trace = track(b, 0, grooming(r.course, weather))
    trace({ model: b.finish() }, r)
  }
  for (const c of [survey(), mountain()]) {
    const r = createRun('freeride', c)
    draw(r, 'sunny')
    for (let i = 0; i < 60; i++) advance(r, { turn: 1 })
    const clean = levels(r)
    const skid = levels(Object.assign(r, { drift: 1, slip: 0.75 * r.speed }))
    assert.ok(clean.sweep > 0 && clean.sweep < skid.sweep * 0.25)
    assert.ok(clean.hiss < skid.hiss * 0.25 && clean.rumble < skid.rumble * 0.25)
    assert.ok(clean.crust < skid.crust * 0.35 && clean.edge < skid.edge * 0.35)
    assert.equal(clean.wind, skid.wind)
    assert.equal(clean.low, skid.low)
    assert.ok(clean.pan < -0.5 && skid.pan < -0.5)

    // Audio leads drawing. Move across a shoulder or into an unmarked gap.
    Object.assign(r, { drift: 0, slip: 0, ...(c.network ? { x: 8 } : { s: 35 }) })
    assert.deepEqual(levels(r), levels({ ...r }))
    Object.assign(r, { x: 0, s: 12 })
    assert.ok(levels(r).sweep < levels({ ...r }).sweep * 0.25)
    for (const [field, value] of [['air', 0.2], ['ice', true], ['ride', 'skis']]) {
      const previous = r[field]
      r[field] = value
      assert.deepEqual(levels(r), levels({ ...r }))
      r[field] = previous
    }
    const speed = r.speed
    r.braking = 1
    assert.ok(levels(r, true).sweep > clean.sweep * 4)
    r.speed = 0
    assert.equal(levels(r, true).hiss, 0, 'braking at rest should be silent')
    Object.assign(r, { speed, braking: 0 })
    draw(r, 'snow')
    assert.deepEqual(levels(r), levels({ ...r }))
  }
})

test('serve is safe before wake and rail entry only triggers once per contact', (t) => {
  const graph = audioGraph(t)
  const mix = sound()
  mix.serve()
  assert.equal(graph.oscillators.length, 0)
  mix.wake()
  mix.serve()
  assert.deepEqual(graph.oscillators.map(o => [o.frequency.value, o.started]), [[1046.5, 3], [1568, 3.075]])
  const r = createRun('freestyle', course({ rails: [{ kind: 'rail' }] }))
  r.rail = 1
  mix.update(r, false)
  mix.update(r, false)
  assert.deepEqual(graph.oscillators.slice(2).map(o => o.frequency.value), [374, 1023])
})
