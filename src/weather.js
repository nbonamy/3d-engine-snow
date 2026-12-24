// Fresh objects per world so callers can add their own materials and textures.
export function snowRendering({ ride = 'board', texturedTracks = true } = {}) {
  return {
    sections: { nonCasters: [20, 25] },
    materials: {
      types: { led: 29, cutout: 22, snow: 23, ice: 24, cliff: 31 },
      surfaces: [
        { id: 26, texture: 'nylon', roughness: 0.72, relief: 0.0035 },
        // The track mesh carries its own relief on sampler-limited scenes.
        texturedTracks
          ? { id: 25, texture: 'snow', projection: 'xz', tileSize: 1.55, roughness: 0.79, relief: 0.019 }
          : { id: 25, roughness: 0.79 },
      ],
    },
    snow: { tileSize: 6.8, relief: 2.65 },
    ice: { tileSize: 9, relief: 2.1 },
    groundShadow: { size: ride === 'sled' ? [1.24, 2.88] : [0.57, 1.95], opacity: 0.78 },
    sprites: { sharp: true, capacity: 1800, color: [1.28, 1.44, 1.65] },
  }
}

// Configure a new world once, after its course lighting and before engine.load.
export function applyWeather(
  world,
  { weather = 'sunny', night = false, masts, tint: daylightTint, multiplayer = false } = {},
) {
  if (night) {
    Object.assign(world.lighting, {
      sunlight: [0.18, 0.25, 0.54],
      skyTint: [0.13, 0.25, 0.58],
      ambient: 0.22,
      sun: [-0.31, 0.35, -0.88],
      lamps: [[0, 1.6, 0]],
      lampColor: [1, 1, 1],
    })
    world.rendering.lighting = {
      fixtures: {
        lights: [
          {
            color: [260, 240, 208],
            spot: { direction: [0, -0.46, -1], inner: 9, outer: 26, range: [20, 40] },
          },
        ],
      },
    }
    world.rendering.haze = { color: [0.025, 0.049, 0.127], density: 0.006, sunGlow: 0.06 }
    if (masts) masts.configure(world)
  }
  if (weather !== 'sunny') {
    const fog = weather === 'fog'
    const tint = night ? [0.048, 0.075, 0.152] : daylightTint ?? [0.49, 0.607, 0.75]
    world.lighting.sunlight = world.lighting.sunlight.map((v) => v * (fog ? 0.32 : 0.22))
    world.lighting.ambient *= 1.33
    world.rendering.haze = { color: tint, density: fog ? 0.058 : 0.012, sunGlow: fog ? 0.12 : 0.04 }
    if (!fog) world.rendering.sprites.capacity = 2900
  }
  if (night || weather !== 'sunny') {
    const twilight = night
      ? `
      float moon=length(d-normalize(vec3(-.31,.16,-.88)));
      float star=pow(max(0.,noise(vec2(atan(d.z,d.x),asin(clamp(d.y,-1.,1.)))*342.)),42.)*smoothstep(.06,.24,d.y);
      c=vec3(.008,.015,.045)+dot(c,vec3(.25,.62,.13))*vec3(.034,.074,.18);
      c+=vec3(.56,.71,1.)*(star+0.38*exp(-moon*8.)+2.6*(1.-smoothstep(.024,.026,moon)));
    `
      : ''
    const veil = weather === 'fog' ? '0.01+0.09*h' : weather === 'snow' ? '0.18+0.24*h' : '1.'
    world.sky =
      world.sky.replace('vec3 atmosphere(', 'vec3 landscapeSky(') +
      `
    vec3 atmosphere(vec3 d) {
      vec3 c=landscapeSky(d);
      ${twilight}
      float h = smoothstep(-0.15,0.42,d.y+0.18*noise(d.xz*9.));
      return mix(vec3(${world.rendering.haze.color.join(',')}),c,${veil});
    }`
  }
  if (multiplayer) world.rendering.sprites.capacity += 560
}
