import { boardPistes, boardSkid } from './board-contact.js'

// Filtered noise for air, edges and the low thump of a landing.
export function sound() {
  let lastMove = -1,
    lastRail = 0,
    ctx,
    master,
    wind,
    edge,
    low,
    crust,
    rumble,
    sweep,
    hiss,
    motor,
    pan,
    muted = false
  function wake() {
    if (ctx) {
      ctx.resume()
      return
    }
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.74
    master.connect(ctx.destination)
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    function band(type, hz, output = master) {
      const src = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter(),
        gain = ctx.createGain()
      src.buffer = noise
      src.loop = true
      filter.type = type
      filter.frequency.value = hz
      gain.gain.value = 0
      src.connect(filter).connect(gain).connect(output)
      src.start(0, Math.random() * 2)
      return (level, hz) => {
        gain.gain.setTargetAtTime(level, ctx.currentTime, 0.046)
        filter.frequency.setTargetAtTime(hz, ctx.currentTime, 0.08)
      }
    }
    pan = ctx.createStereoPanner()
    pan.connect(master)
    sweep = band('bandpass', 400, pan)
    hiss = band('highpass', 2200, pan)
    wind = band('lowpass', 300)
    edge = band('bandpass', 980)
    low = band('lowpass', 125)
    crust = band('bandpass', 2200, pan)
    rumble = band('lowpass', 110, pan)
  }
  function tone(freq, delay, level = 0.09, decay = 0.55) {
    const src = ctx.createOscillator(),
      gain = ctx.createGain(),
      t = ctx.currentTime + delay
    src.frequency.value = freq
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(level, t + 0.009)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay)
    src.connect(gain).connect(master)
    src.start(t)
    src.stop(t + 0.6)
  }
  function update(r, brake, gate) {
    if (!ctx) return
    if (r.ride === 'sled' && !motor) {
      const oscillator = ctx.createOscillator(),
        gain = ctx.createGain(),
        filter = ctx.createBiquadFilter()
      oscillator.type = 'sawtooth'
      filter.type = 'lowpass'
      gain.gain.value = 0
      oscillator.connect(filter).connect(gain).connect(master)
      oscillator.start()
      motor = (drive, speed, air) => {
        const revs = drive * (air ? 1 : 0.72) + 0.29 * speed
        oscillator.frequency.setTargetAtTime(47 + 108 * revs, ctx.currentTime, 0.11)
        filter.frequency.setTargetAtTime(175 + 590 * revs, ctx.currentTime, 0.08)
        gain.gain.setTargetAtTime(speed ? 0.087 + drive * 0.093 : 0, ctx.currentTime, 0.062)
      }
    }
    const speed = r.speed / 24,
      pressure = r.pressure + (brake ? 0.8 : 0) + r.impact
    if (r.ride === 'sled') motor(brake ? 0 : r.tuck, speed, r.air)
    // Slip peaks just as the tail breaks loose. Sweep down to a soft
    // low-frequency rush as the edge catches and the plume settles.
    const groomed = r.ride === 'board' && !r.air && !r.rail && !r.ice &&
      boardPistes.get(r)?.contains(r.x, r.s, r.course)
    const skid = groomed ? boardSkid(r) : Math.min(1, Math.abs(r.slip) / 7)
    // Keep a soft running edge between skids. Wind and the landing thump
    // stay independent of the scrape, including across the piste boundary.
    const contact = groomed ? Math.min(1, r.speed / 4, 0.12 + 0.88 * skid + r.impact) : 1
    const sliding = speed * contact
    const throwSnow =
      r.air || r.rail ? 0 : Math.min(1, pressure * 0.55 + skid * 0.63 + Math.abs(r.lean) * 0.38)
    const box = r.rail && r.course.rails[r.rail - 1].kind === 'box'
    if (r.rail && r.rail !== lastRail) {
      // Short attack on the deck, longer metallic ring on a hollow rail.
      tone(box ? 106 : 374, 0, 0.16, box ? 0.09 : 0.21)
      if (!box) tone(1023, 0, 0.055, 0.34)
    }
    lastRail = r.rail
    const panTo = -Math.tanh(r.slip * 0.21 + r.lean)
    pan.pan.setTargetAtTime(0.68 * panTo, ctx.currentTime, 0.087)
    // Fine chatter over compressed patches breaks up the steady hiss.
    const texture = 0.76 + 0.13 * Math.sin(r.s * 1.22) + 0.12 * Math.sin(r.s * 2.83) + 0.19 * Math.random()
    crust(
      r.air ? 0 : (r.rail ? 0.3 + r.slide * 0.16 : r.ice ? 0.4 : 0.105 + 0.27 * throwSnow) * texture * sliding,
      r.rail ? (box ? 450 : 1510) + speed * 780 : r.ice ? 4300 : 2450 + texture * 720,
    )
    rumble(r.air ? 0 : (0.41 + throwSnow * 0.76) * sliding * texture, 115 + skid * 93)

    sweep(contact * throwSnow * (r.ice ? 0.26 : 1.03) * Math.sqrt(speed), 270 + skid * 590 + speed * 130)
    hiss(contact * throwSnow * (r.ice ? 0.075 : 0.034), 3600 - skid * 2000)

    // Let the snow carry the sharp edge change. Wind builds with the glide.
    const airflow = (speed + Math.sqrt(speed)) * 0.5
    wind(
      airflow * 0.64 + r.boost * 0.055,
      220 + airflow * 235 + r.boost * 100 + Math.sin(r.time * 5) * 25,
    )
    edge(
      r.air ? 0 : (r.rail ? 0.47 * texture : 0.22 + 0.19 * pressure) * sliding,
      r.rail
        ? (box ? 270 : 650) * (1 + r.slide * 0.25)
        : r.ice
          ? 3400
          : 750 + pressure * 517 + Math.random() * 270,
    )
    low(r.air ? 0 : r.impact * 2.7 + 0.3 * speed, 135 + r.impact * 80)
    if (gate) {
      tone(880, 0)
      tone(1320, 0.075)
    }
    if (
      r.mode === 'freestyle' &&
      !gate &&
      r.time - r.eventTime < 0.1 &&
      r.eventTime !== lastMove &&
      r.chain > 0
    ) {
      const pitch = 440 * 2 ** (Math.min(8, r.chain) / 8)
      tone(pitch, 0)
      if (r.award?.perfect) {
        tone(pitch * 1.5, 0.07)
        tone(pitch * 2, 0.14)
      }
    }
    // A restart can put the first landing on the exact same tick as the previous run.
    lastMove = r.eventTime
    if (r.finished) [440, 659, 880, 1320].forEach((n, i) => tone(n, i * 0.13))
  }
  return {
    wake,
    update,
    silence() {
      if (ctx) {
        motor?.(0, 0, false)
        sweep(0, 300)
        hiss(0, 2400)
        wind(0, 240)
        edge(0, 980)
        low(0, 125)
        crust(0, 2200)
        rumble(0, 110)
      }
    },
    // Serre Che uses this chime for the passport and restaurant.
    serve() {
      if (!ctx) return
      tone(1046.5, 0)
      tone(1568, 0.075)
    },
    mute() {
      muted = !muted
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.74, ctx.currentTime, 0.02)
      return muted
    },
  }
}
