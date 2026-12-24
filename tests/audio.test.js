import test from 'node:test'
import assert from 'node:assert/strict'
import { sound } from '@nbonamy/3d-engine-snow/audio.js'
import { createRun } from '@nbonamy/3d-engine-snow/run.js'
import { advance, course } from './fixtures.js'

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
