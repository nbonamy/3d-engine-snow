import { createEngine } from '@nbonamy/3d'
import { clamp } from './math.js'
import { cutShader } from './cuts.js'
import { defaultSurfaceWGSL, snowHooks, weatherSkyWGSL } from './snow-wgsl.js'

// Choose once for both games. Device availability and loss are handled by
// the shared renderer. A canvas can belong to a different browsing context.
export function createSnowEngine(canvas, options = {}) {
  const view = canvas.ownerDocument?.defaultView ?? globalThis
  const query = new URLSearchParams(view.location?.search)
  const mode = query.has('basic') ? 'basic' : options.mode ?? 'auto'
  const gpu = mode !== 'basic' && view.navigator?.gpu && !query.has('webgl2')
  const backend = gpu ? options.backend ?? 'webgpu' : 'webgl2'
  return createEngine(canvas, { ...options, mode, backend })
}

// Fresh objects per world so callers can add their own materials and textures.
export function snowRendering({ ride = 'board', texturedTracks = true } = {}) {
  return {
    // Both triangles in a terrain cell end on the same material corner.
    // Keep snow, ice and rock boundaries identical across backends.
    flatMaterial: 'last',
    sections: { nonCasters: [20, 25] },
    materials: {
      types: { metallicPaint: 19, led: 29, cutout: 22, snow: 23, ice: 24, cliff: 31 },
      surfaces: [
        { id: 26, texture: 'nylon', roughness: 0.72, relief: 0.0035 },
        // The track mesh carries its own relief on sampler-limited scenes.
        texturedTracks
          ? {
              id: 25, texture: 'snow', projection: 'xz', roughness: 0.79,
              tileSize: ride === 'sled' ? 1.55 : 0.27,
              relief: ride === 'sled' ? 0.019 : 0.00055,
            }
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
  configureSnow(world, weather, night, multiplayer)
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
    if (world.skyWGSL) world.skyWGSL = weatherSkyWGSL(world.skyWGSL, night, world.rendering.haze.color, veil)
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

// The renderer calls shadeSurface before its material and lighting passes.
// Preserve the game's shader and its uniforms, including any landscape override.
const defaultSurface = `
bool shadeSurface(float id, vec3 p, vec3 n, vec3 v, vec3 tint, vec2 uv, out vec3 rgb) {
  return false;
}`

// Use the light falling on a horizontal patch of snow. Preserve the course's
// sun direction (also used in baked mountain shadows) and low winter light.
function pisteDaylight({ lighting, rendering }) {
  const { sun, sunlight, skyTint } = lighting ?? {}
  if (!sun || !sunlight || !skyTint) return
  const height = sun.isVector3 ? sun.y / sun.length() : sun[1] / Math.hypot(...sun)
  const [red, green, blue] = sunlight
  const strength = clamp((height * green - 0.4) / 0.45)
  if (!strength) return

  // Keep the sun slightly warm. Reduce sky fill on the snow, while letting
  // reflected light reach the underside of equipment and shaded clothing.
  lighting.sunlight = [
    red * (1 - 0.16 * strength),
    green * (1 - 0.02 * strength),
    blue * (1 + 0.12 * strength),
  ]
  lighting.skyTint = skyTint.map(v => v * (1 - 0.19 * strength))
  lighting.exposure = (lighting.exposure ?? 1) * (1 + 0.04 * strength)
  // Custom landscapes may match a specific hemisphere falloff at their edges.
  if (!rendering.materials.shader && rendering.hemisphere != null)
    rendering.hemisphere *= 1 - 0.31 * strength

  const nylon = rendering.materials.surfaces.some(s => s.id === 26 && s.texture === 'nylon') ? 1.1 * strength : 0
  const cloth = nylon ? `
  // Limit bloom from bright nylon channels without muting shaded clothing.
  if (kind==26.) {
    float sunward=max(0.,dot(n,sun));
    diffuse/=1.+float(${nylon})*sunward*max(vec3(0.),diffuse-.6);
  }` : ''

  // Basic lights even sun-facing slopes with skyTint. Precompute the missing
  // warm component here, then fade it before the distant landscape begins.
  const gain = lighting.sunlight.map((v, i) => (0.52 * strength * v / (0.18 + lighting.skyTint[i])).toFixed(5))
  const fragment = `
  #ifdef SURFACE_HDR${cloth}
  #else
  float nearby=1.-smoothstep(70.,215.,distance(cameraPosition,P));
  diffuse*=1.+vec3(${gain.join(',')})*nearby*max(0.,dot(n,sun));
  #endif`
  return { fragment, nylon }
}

function configureSnow(world, weather, night, multiplayer) {
  const materials = world.rendering?.materials
  if (materials?.types?.snow == null) return
  const surfaces = materials.surfaces ?? []
  const groom = weather !== 'snow' && surfaces.find((s) => s.id === 21 && s.texture === 'corduroy')
  if (!groom && !world.textures?.snow) return

  const clear = weather === 'sunny' && !night
  const daylight = groom && clear ? pisteDaylight(world) : null
  const bias = shadowBias(world)
  const cuts = world.textures?.snow && surfaces.some(s => s.id === 25) ? cutShader(multiplayer) : null

  // The snow preset already binds this image. Reuse its sampler for the track
  // so ice, signs and landscape still fit in 16 units. A custom shader can
  // refer to surfaceMap slots by number, so leave its binding order intact.
  const shader = materials.shader
  const track = surfaces.find((s) => s.id === 25 && s.texture === 'snow' && s.projection === 'xz')
  let trackDetail = ''
  const reuseMap = track && !shader
  if (reuseMap) {
    const { tileSize = 1, relief = 0 } = track
    delete track.texture
    trackDetail = `
  if (kind==25.) {
    vec3 texel=texture(snowMap,P.xz/float(${tileSize})).rgb;
    diffuse*=texel;
    n=bump(n,float(${relief})*dot(texel,vec3(.2126,.7152,.0722)));
  }`
  }

  if (cuts) trackDetail += `
  // Skids store loose grains in negative U. Only recessed powder
  // cuts set V to -1 and need the track texture correction.
  bool scraped=${groom ? 'kind==20. && coord.x<0.' : 'false'};
  if (kind==25. || scraped) {
    bool fresh=abs(coord.y+1.)<.001;
    float loose=scraped?-coord.x:(fresh?coord.x:0.);
    float lump=noise(P.xz*15.)-.5;
    float chip=noise(P.xz*37.)-.5;
    n=bump(n,loose*(.018*lump+.005*chip));${track ? `
    if (fresh) diffuse/=vec3(.681,.717,.784);` : ''}
    diffuse*=1.+loose*(.47*lump+.25*chip);
  }`

  // Mirror the existing sky probe in the visor. The interference coating
  // shifts from blue to silver as the lens turns away from the viewer.
  const visor = materials.types.metallicPaint === 19
  const lens = visor ? `
  if (kind==MAT_METALLICPAINT) {
    vec3 eye=normalize(cameraPosition-P);
    float glancing=1.-clamp(dot(n,eye),0.,1.);
    f0=mix(vec3(.007,.15,.87),vec3(.42,.64,.97),glancing*glancing);
    diffuse*=.095;
    rough=.09;
    #if !defined(SURFACE_HDR) || defined(NO_ENVIRONMENT_REFLECTIONS)
      // Without a reflection map, match the sky and snow hemispheres.
      float elevation=reflect(-eye,n).y;
      float ground=1.-smoothstep(-.06,.08,elevation);
      emitted+=skyTint*f0*(.18+.8*ground+.38*glancing);
    #endif
  }` : ''

  // A GLSL-only game shader must still trigger the renderer's WebGL fallback.
  const hooks = world.textures?.snow && snowHooks({
    id: materials.types.snow, weather, clear, cuts, track, reuseMap, groom, nylon: daylight?.nylon, bias, visor,
    probe: world.rendering.environmentReflections !== false,
  })
  materials.shader = {
    ...shader,
    ...hooks,
    wgsl: shader?.wgsl ?? (shader?.fragment ? undefined : defaultSurfaceWGSL),
    uniforms: { ...shader?.uniforms, ...cuts?.uniforms },
    fragment: `${shader?.fragment ?? defaultSurface}
#ifdef SNOW_MAP
${cuts?.fragment ?? ''}
${groom ? groomSurface(groom) : ''}
${powderShadow(bias)}
void powderSnow(inout vec3 n, inout vec3 diffuse, inout vec3 f0, inout float rough) {
  vec3 base=normalize(N)*(gl_FrontFacing?1.:-1.);
  vec2 p=mat2(.8,.6,-.6,.8)*P.xz;
  f0=vec3(.037);
  ${powderSurface(weather, clear)}
  n=bump(base,snowParams.y*height);
  ${cuts ? 'if (cutSnow()) discard;' : ''}
}
void snowFinish(vec2 uv, float kind, inout vec3 n, inout vec3 diffuse, inout vec3 f0,
                inout float rough, inout float reflection, inout bool coated, inout vec3 emitted) {
  if (kind==MAT_SNOW) powderSnow(n,diffuse,f0,rough);
  else finishMaterial(uv,kind,n,diffuse,f0,rough,reflection,coated,emitted);${lens}${trackDetail}
  ${groom ? 'if (kind==21.) groomSnow(n,diffuse,rough);' : ''}${daylight?.fragment ?? ''}
}
#define finishMaterial snowFinish
#endif`,
  }
}

// On grazing slopes neighbouring shadow samples can fall under the snow,
// printing the filter pattern into the powder. Move the depth comparison
// towards the sun without shifting the shadow in the plane of the light.
function shadowBias({ lighting, rendering }) {
  const radius = lighting?.shadowRadius, size = rendering.shadow?.size
  if (!radius || !size) return 0
  const texel = 2 * radius / size
  return Math.min(0.05, 1.2 * texel)
}

function powderShadow(bias) {
  if (!bias) return ''
  return `
#if defined(SURFACE_HDR) && !defined(NO_SHADOWS)
float powderVisibility(vec3 p,vec3 n) {
  if (materialOf(materialCode)==MAT_SNOW) {
    float cosine=clamp(dot(n,sun),0.,1.);
    p+=sun*(float(${bias})*(1.-cosine*cosine)/max(cosine,.33));
  }
  return visible(p,n);
}
#define visible powderVisibility
#endif`
}

// Choose the texture once per world. Both patterns use one filtered sample
// of the course's snow map, with the details fixed in mountain coordinates.
function powderSurface(weather, clear) {
  if (weather === 'snow') return `
  // New snowfall fills in small hollows and buries the wind crust.
  float drift=noise(p*vec2(.18,.31))-.5;
  float settling=noise(p*.92+drift)-.5;
  vec3 flakes=texture(snowMap,p/(snowParams.x*.42),1.25).rgb;
  float height=.014*drift+.0018*settling+.00011*(flakes.g-.72);
  diffuse=mat.rgb*mix(vec3(.7,.735,.8),flakes,.065)*(1.+.035*drift+.014*settling);
  rough=.87;`

  return `
  // Soft drifts in the lee give way to rippled snow on windward faces.
  float wind=smoothstep(.22,.78,noise(p*.047)+.8*dot(base.xz,vec2(.6,-.8)));
  float drift=noise(p*vec2(.29,.64))-.5;
  float ripple=noise(p*vec2(.77,4.3)+drift*2.7)-.5;
  vec3 texel=texture(snowMap,p/(snowParams.x*.68),.85).rgb;
  float grain=texel.g-.72;
  float broken=.10+.19*wind;
  float height=.015*drift+.005*ripple*(.11+.89*wind)+.0015*grain*broken;
  diffuse=mat.rgb*mix(vec3(.681,.717,.784),texel,broken)*(1.+.054*drift+.039*wind*ripple);
  rough=.75-.07*wind;${clear ? `
  // Let nearby crystals catch the sun without glitter in the distance.
  float crystal=smoothstep(.11,.24,grain)*(1.-smoothstep(.012,.05,length(fwidth(p))));
  rough-=.37*crystal;
  f0+=.08*crystal;` : ''}`
}

function groomSurface(groom) {
  return `
void groomSnow(inout vec3 n, inout vec3 diffuse, inout float rough) {
  // A tile spans 256 ribs. Fade the detail below pixel size. Keep bump
  // derivatives outside per-pixel branches, even at the edge of the fade.
  vec3 base=normalize(N)*(gl_FrontFacing?1.:-1.);
  vec3 packedSnow=mat.rgb*vec3(.676,.72,.79);
  float ribs=smoothstep(.46,1.28,256.*fwidth(coord.x));
  float detail=1.-smoothstep(.043,.16,length(fwidth(P.xz)));

  // Keep old turns in world metres. The groomer's UVs can change abruptly
  // at a junction where the nearest centreline switches to another piste.
  mat2 paths=mat2(.959,.284,-.284,.959);
  vec2 p=paths*P.xz;
  vec2 bend=sin(p.yx*vec2(.24,.31)+sin(p*vec2(.38,.28)))*.32;
  vec2 lane=p+4.9*bend;
  vec2 downhill=paths*base.xz/max(.13,length(base.xz));
  vec2 traffic=smoothstep(vec2(.31),vec2(.91),abs(downhill.yx));

  // Broken ridges leave clumps of displaced snow in the busier patches.
  float powder=texture(snowMap,p*.053).g-.72;
  float chips=texture(snowMap,p*.17).g-.72;
  float churn=noise(lane*2.5)-.5;
  float patches=noise(lane*.48)+churn*.31+powder*.66;
  float wear=smoothstep(.23,.71,patches);
  float clumps=smoothstep(.04,.43,powder+chips*.38+.29*churn);

  // Weight two families of paired ski cuts by the fall line, then add a
  // wider board carve. Each cut pushes up a lip that catches the side light.
  vec2 line=lane+powder*.058+chips*.026;
  vec2 spacing=vec2(2.85,3.27);
  vec2 pair=abs(fract(line/spacing)-.5)*spacing;
  vec2 d=abs(pair-.18-.071*bend.yx);
  vec2 edge=(.08+.92*traffic)*smoothstep(-.04,.71,patches);
  float cut=dot(edge,1.-smoothstep(.015,.074,d));
  float lip=dot(edge,1.-smoothstep(.01,.093,abs(d-.109)))*(.73+chips);
  float carve=dot(p,vec2(.74,-.67))+5.3*bend.y+chips*.063;
  float board=abs(fract(carve/4.18)-.5)*4.18;
  float across=abs(dot(downhill,vec2(.67,.74)));
  float slash=smoothstep(.04,.72,.56-bend.x+chips)*(.26+.68*across);
  cut=max(cut,slash*(1.-smoothstep(.012,.115,board)));
  lip=max(lip,slash*(1.-smoothstep(.0,.125,abs(board-.164)))*(.67+powder));

  float worn=detail*max(.96*wear,max(cut,.81*lip));
  float flatten=mix(ribs,1.,min(1.,worn));
  float h=(1.1*powder+.38*chips+churn+1.5*clumps)*wear+1.31*lip-.75*cut;
  n=normalize(mix(n,base,flatten));
  n=normalize(mix(n,bump(n,h*float(${groom.relief ?? 0})),detail));
  diffuse=mix(diffuse,packedSnow,flatten);
  float loose=wear*(.33*powder+.12*chips+.14*churn+.11*clumps);
  diffuse*=1.+detail*(loose+.145*lip-vec3(.275,.208,.135)*cut);
  rough+=detail*(.08*wear-.15*cut);
}`
}
