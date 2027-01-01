# Snow engine API

Import the ESM entry points by their explicit `.js` paths. All runtime entry
points can be imported in Node. Browser resources are created on demand.

```js
import { createRun, move, dodge, dt } from '@nbonamy/3d-engine-snow/run.js'
import { sound } from '@nbonamy/3d-engine-snow/audio.js'
import { cameraModes, followCamera, nextCameraMode } from '@nbonamy/3d-engine-snow/camera.js'
```

## Run one simulation tick

`createRun(mode, course, ride = 'board')` returns a new mutable rider for an
already resolved course. Use `'board'`, `'skis'` or `'sled'`. The game selects
the course and mode, validates allowed combinations and schedules ticks at
`dt = 1 / 120` seconds. Positions and speeds use metres and seconds. Positive
`x` points right, `s` increases downhill on a course and `y` is elevation.

```js
function tick(r, input) {
  if (r.finished) return
  const { x, s, course } = r
  move(r, input)
  if (course.network) {
    r.travelled += Math.hypot(r.x - x, r.s - s)
    course.follow(r)
  }
  // Apply any route switch here, using the previous and current positions.
  r.time += dt
  dodge(r)
  r.peak = Math.max(r.peak, r.speed)
  r.finished = r.s === r.course.finish
  // Check gates, splits and final scores in the game.
}
```

`move` integrates one motion tick. Inputs are signed `turn`, `spin` and `flip`
in `[-1, 1]`, plus `brake`, `tuck`, `drift`, `grab`, `jump` and `switchStance`.
Use a single tick for a jump or switch press. Handle lifts, travel, recovery
and any game-specific stops before motion. Keep ticking `coast(r)` after
finishing until both `r.air` and `r.speed` reach zero. The clock stays frozen.

| Entry point | Public exports |
| --- | --- |
| `math.js` | `dt`, `clamp`, `mix`, `approach`, `zone`, also exported from `run.js` |
| `controls.js` | `rideControls({ rider, active })` |
| `run.js` | `createRun`, `move`, `coast`, `dodge`, `reward`, `breakChain`, `stumble` |
| `run.js` stance and flight | `canPop`, `canTrick`, `landingSoon`, `coasting`, `ridingYaw`, `ridingPitch`, `hasRotation`, `alignment`, `releasePose`, `airLabel` |
| `run.js` trick values | `trickName`, `trickScore`, `multiplier`, `landingPoints`, `perfectBonus` |
| `powder.js` | `snowSurface(r)` returns bank, steering, drag and plough resistance |
| `rails.js` | `railX`, `railTop`, `railAt`, `railContact`, `slideYaw`, `railName`, `railPoints`, `grind` |

`reward(r, name, gain)` queues a boost. The game decides gate credit, penalties,
progress and ranking. The engine resolves stance, trick values and landings.
Clean empty jumps up to and including one second preserve a freestyle combo.

## Read riding controls

Create one controller per local player. Pass functions so it follows the
current rider through restarts. The game handles menus, shortcuts and focus.

```js
import { rideControls } from '@nbonamy/3d-engine-snow/controls.js'

const controls = rideControls({ rider: () => r, active: () => state === 'riding' })
const onCanvasChange = controls.bindTouch({ canvas, jump, grab, spin, start })

function step() {
  const input = controls.read()
  tick(r, input)
  controls.afterTick()
}
```

Forward accepted keyboard events to `keyDown(event.code)` and
`keyUp(event.code)`. If a key resumes play, pass `{ resume: true }` to
`keyDown` so its release cannot launch a jump. Call `cancelSwitch()` on
pointer presses and non-repeating key presses before handling shortcuts.
Call `clear()` on pause, loss of focus or rider replacement.

For touch, supply the canvas, three buttons and a `start` callback for taps on
the inactive canvas. Pass the returned callback to `createSnowEngine`. It
moves steering to a replacement canvas and ends the old drag. Held keys,
button touches and jump preload survive. Omit `bindTouch` for keyboard-only
play. Read once per simulation tick, including each tick in a multiplayer
batch. `afterTick()` consumes jump and stance taps.

- Space or the touch jump button tucks through a landing. Up or W can start
  a flip in the air. When `landingSoon(r)` predicts contact within 0.32 s,
  a fresh forward hold cushions the landing and stays tucked on the snow.
  An ongoing flip still needs to be released.
- Shift drifts while turning, slides on a rail and grabs as soon as a
  freestyle jump clears the trick threshold. Release the grab before
  touchdown. Tapping Shift alone on snow switches stance.

`status()` returns `tucking`, `ready` to pop, and the touch button states
`spinHeld` and `grabHeld`. `braking()` reports the raw brake hold for the
camera and audio, even while the rider is airborne.

## Supply terrain

- A course supplies numeric `launch`, `limit`, `finish` and `drag` (or
  `drag(elevation)`), functions `height(x, s)`, `depth(x, s)`, `icy(x, s)`,
  `centre(s)`, `width(s, side?)`, and sorted `jumps` and `hazards` arrays.
  Use empty arrays for absent features. Width without a side is the groomed
  half-width. A side of −1 or 1 gives the travel limit on that side.
- A surveyed route adds `world(x, s)` returning `{ e, n, bearing, axis, scale? }`,
  `ground(e, n)`, `yaw(s)` and optionally `project(e, n, previousS, previousX)`.
  Compass bearings are radians. East is world +X and north is −Z.
- Open mountains set `network`, use east and north directly for `x` and `s`,
  and return `Infinity` for width and finish. `createRun` initializes `leg` and
  `travelled` and calls `course.place(r)`. Full turns, southbound
  travel and braking to rest are enabled. The adapter owns leg changes, distance
  accumulation and `follow(r)`. Optional `canPop(r)`, `crossesLip(r, x, s)`
  and `approachStation(r, input)` hooks supply local terrain behavior.
- Optional `rails` are ordered by `s`. Provide `s`, `end`, `length`, `x`, `width`,
  `kind` (box, rail, kink or rainbow), lateral `slope` and positive downhill
  `grade`. The base elevation is `-rail.grade * s`. Rider rail indices start at
  one, with zero for snow or air. `move` handles rail contact and grinding.

In a source checkout, `tests/fixtures.js` provides small bounded, surveyed
and open examples.

## Render a frame

Build each view once with a model builder from `@nbonamy/3d`. Reserve the track
strips **before** the terrain, one per rider, and pass their count to `relief`.
Keep the same grooming object for terrain, tracks and spray.

| Entry point | Public exports |
| --- | --- |
| `grooming.js` | `grooming(course, weather)` returns the corduroy surface and coverage queries, or null in fresh snow or on ungroomed courses |
| `terrain.js` | `relief(builder, course, tracks, piste)`, `terrainEnd(tracks, terrain)`, `staticScenery(model, tracks, terrain)`, `alpineSky(sun, clear)`, `alpineSkyWGSL(sun, clear)`, `panoramaSky(plate)`, `mountainFaces(materials, options)` |
| `spray.js` | `track(builder, index, piste)`, `stripVertices`, `stripIndices`, `plume()`, `powder(random, weather, night, density, piste)` |
| `rider.js` | `rider(builder, ride, rival)` returns `animate` and `ghostParts` |
| `skier.js`, `snowboard.js` | `skier`, `snowboarder` |
| `equipment.js` | `ski`, `pole`, `snowmobile`, `sledSki`, `sledDrive`, `beltLength`, `beltPose` |
| `rig.js` | `v`, `pose`, `segment`, `hinge`, `edgeMotion`, `fitLegs`, `rigidJoints`, `upperArm`, `forearm`, `legSegment` |
| `skeleton.js` | `riderSkeleton`, `bindSuit`, `replaySuit` |
| `camera.js` | `followCamera({ course, ride, multiplayer, gradeFactor, clearValley })`, `cameraModes`, `nextCameraMode(mode)`, `worldPose(r)` |
| `lookout.js` | `panorama`, `skyline`, `visiblePeaks`, `unobstructed`, `treeCover`, `staticScenery`, `crestVertices`, `ridgeDetails` |
| `weather.js` | `createSnowEngine(canvas, options)`, `snowRendering({ ride, texturedTracks })`, `applyWeather(world, options)` |

## Load a snow world

```js
import { createSnowEngine, snowRendering, applyWeather } from '@nbonamy/3d-engine-snow/weather.js'
import { alpineSky, alpineSkyWGSL } from '@nbonamy/3d-engine-snow/terrain.js'

const engine = createSnowEngine(canvas, { resolutionKey, onCanvasChange })
const world = {
  build, lighting, textures,
  sky: alpineSky(terrain.sun, clearValley),
  skyWGSL: alpineSkyWGSL(terrain.sun, clearValley),
  rendering: { ...snowRendering({ ride }), ...viewSettings },
}
applyWeather(world, { weather, night, multiplayer })
const scene = await engine.load(world)
scene.resize(innerWidth, innerHeight)
```

`createSnowEngine` returns the shared `@nbonamy/3d` engine. HDR requests
WebGPU when available. Use `?webgl2` for a comparison or `?basic` for
Basic mode on WebGL2. `scene.backend` reports the active renderer, while
`scene.mode` reports quality. After a device loss the engine can replace
the canvas and continue on WebGL2. For photos, call `scene.renderCapture(t)`
and read `engine.canvas` in the same frame.

For a photographic backdrop, set `world.textures.sky` and spread the
`{ sky, skyWGSL }` returned by `panoramaSky()` into the world. The wide
projection uses `panoramaSky({ haze, zenith })` with two RGB triples.
For a rocky snow line, call `mountainFaces(world.rendering.materials,
{ id, texture, altitude, distance })` before `applyWeather`. Supply a
landscape texture key, a `cliff` texture and two `[start, end]` ranges
in metres. The helper reserves the first surface map for the landscape.
Both shaders use the same course parameters.

Keep the last corner of both triangles in a terrain cell on the same
material. `snowRendering` sets `flatMaterial: 'last'` so the renderer keeps
these boundaries on both backends. For custom scenery, provide the
matching `shader.fragment` and `shader.wgsl` hooks before `applyWeather`.
GLSL-only scenery uses WebGL2.

## Terrain and snow

For rolling grids, supply `terrain.map` as `[centreE, centreN, size, focus = 1]`,
`terrain.treeline` and
`terrain.sample(e, n, true)` for the cover mask. The function returned by
`relief` takes the finished model and returns an update function for east and
north. Provide `terrain.sight` for a longer view, `textureAxis` for a custom
texture projection, `floor` for roads and water, and `crests` or `ridges` for
extra relief. Games provide their own textures, signs, sky and scenery.

Survey grooming uses `terrain.stations` and `course.settings`. Use
`settings.groomedRuns` for a list of `[start, end]` intervals in metres, or
`settings.unmarked` for a single gap. Each interval includes its start and
excludes its end. Open grooming uses `network.locate(e, n)` for offset,
distance and edge width.

Spread `snowRendering({ ride })` into `world.rendering`. Set `texturedTracks`
to false to skip the track texture on sampler-limited scenes. For a groomed
run, add `piste.surface` to `world.rendering.materials.surfaces` and supply the
`corduroy` and `snow` textures. After configuring materials and lighting,
call `applyWeather(world, { weather, night, masts, tint, multiplayer })` once
before loading the world. Weather is `sunny`, `snow` or `fog`. The optional
daylight tint leaves the night palette intact. Reserve extra sprite capacity
for crowds after weather is applied.

The visor uses material 19 and reflects the existing HDR environment. Basic
mode approximates the sky and snow on the lens. To use that cheaper finish
in HDR, set `world.rendering.environmentReflections = false` before
`applyWeather`. This disables the environment map for the whole scene.

Supply `world.textures.snow` for powder. The same map gives sunny slopes
wind ripples and glints, and falling snow a smoother, softer surface.
In HDR, set `lighting.shadowRadius` and `rendering.shadow.size` so powder
stays smooth under low sunlight while riders still cast shadows.
Boards cut a trough and skis leave two grooves that widen and can merge in
a skid. These cuts affect rendering only. Collision height and handling
still come from the course.

On groomed runs, `applyWeather` adds old ski cuts, wider board turns and
patches of loose snow to the ridges. They stay fixed in world space and
share the powder texture with the terrain. Set any custom landscape shader
before `applyWeather` so both finishes run together.

On corduroy, a snowboard carving on edge leaves a thin line and a soft hiss.
As the tail slides or the rider brakes, the mark widens, the edge scrapes
and snow sprays out. Tracks, spray and sound follow `piste.contains`.
Off piste and during snowfall, the board cuts through powder. These effects
leave handling unchanged.

For bright, sunny pistes, set `lighting.sun`, `sunlight` and `skyTint` before
calling `applyWeather`. It balances sunlight and sky fill, limits glare on
nylon in HDR and gives nearby snow a warmer sunlit side in basic mode. The
sun direction and shadow settings stay as configured. This uses the existing
material pass with no extra lights or textures.

```js
const follow = followCamera({ course, ride, multiplayer })
let mode = cameraModes[0]
function cycleCamera() {
  mode = nextCameraMode(mode)
}

function draw(scene, r, t, delta, brake, other, viewKey = false) {
  const pose = follow.begin(scene, r, viewKey, mode)
  const spread = player.animate(scene, pose, t)
  trace(scene, r, spread)
  spray(scene, r, t, delta, brake, spread)
  const tiles = follow.update(scene, r, pose, t, delta, other, windowCourse)
  // Apply any game-specific camera overrides here.
  scene.camera.updateProjectionMatrix()
  if (night && scene.uniforms.fixtureDirection) {
    if (masts) masts.follow(scene.uniforms, r.s)
    follow.aimLamp(scene.uniforms, r, pose)
  }
  return tiles
}
```

Here `player`, `trace` and `spray` come from `rider`, `track` and `powder`.
Use the same builder for the rider and track. Slot 0 follows the player.
With `multiplayer: true`, slot 1 follows the rival. Call `animate` before
`trace` so each groove starts at the trailing end of its ski, including
in switch. Pass the original run to tracks and spray. The optional
`windowCourse(s, x, eyeE, eyeN, t, course)`
callback streams scenery and can return visible tiles. `gradeFactor` defaults
to 0.91. Set `clearValley` to leave more sky above a sunny open descent.

### Riding cameras

`cameraModes` lists the views in cycling order. The game owns the selector,
shortcut and saved preference. Pass the selection to
`follow.begin(scene, r, viewKey = false, mode = 'follow')` on each frame.

- `follow` keeps the standard over-the-shoulder view. Missing and unknown
  selections use this view.
- `wide` pulls back and raises the camera slightly to show the line ahead.
- `first-person` follows the direction of travel at eye level. The horizon
  stays stable through tricks and the view drops as the rider tucks.

Use the returned pose for both `player.animate` and `follow.update`. This
keeps the local rider out of the first-person sightline. Project rivals and
ghosts with `follow.project(other)` so they stay visible. For a separate photo
or spectator view, pass `'follow'` temporarily to show the full rider and
keep a stable `viewKey` for the duration of that view. Changing the mode or
key resets camera smoothing, as do restarts, a new leg or decreasing progress.

### Mountain panorama

Import the stylesheet in the browser entry point. The JavaScript module can
also run terrain and sightline checks in Node.

```js
import { panorama, skyline, staticScenery } from '@nbonamy/3d-engine-snow/lookout.js'
import '@nbonamy/3d-engine-snow/lookout.css'

const lookout = panorama(() => r, controls.clear)
const { terrain } = course
// Before relief() allocates the terrain rings
Object.assign(terrain, skyline(course.ground, terrain.peaks, { summit: terrain.summit }))
// After builder.finish() on a single-mesh course
const tiles = staticScenery(model, tracks, terrain)
```

Each survey point has `{ name, at: [east, north], altitude, offset? }` in metres.
`altitude` is the published elevation shown on the label. The pin and its
sightline use ground height plus the optional vertical `offset` for a structure
such as a viewing terrace. Put fixed summit points on the detail mesh vertices.
The rolling grids refine crests outside that patch. For a high start overlooking
lower ridges, pass `ridgeFloor` alongside `summit` to lower the minimum edge
elevation for refinement (default 2,260 m). This samples more edges during
coarse grid updates within the same vertex budget. Fixed summit surveys reuse
ground samples as the rings scroll. Create a fresh `skyline` for each survey.
For streamed scenery use the tiles from `follow.update` in place of
`staticScenery`.

Pass the raw rider. `worldPose(r)` uses `course.world(x, s)` to convert a mapped
run to east, north and world heading, preserving absolute height. Open mountain
coordinates pass through unchanged. The game opens the view with
`lookout.open({ weather, night })` on V or a tap and decides whether to pause
the ride. Labels appear on sunny days. By default, the view centres the nearest
summit within 850 m. Pass `{ preferAhead: true }` as the third argument to
`panorama` to favour the riding direction and frame the ridge below a high start.
The dialog handles panning, zoom, summit selection and closing with V or Escape.
Labels keep their offsets from the summit dots as you pan, even when you pan
away and come back. Labels that no longer fit temporarily hide. Zooming or
resizing the view recalculates the layout.

```js
// After follow.update, with the camera aspect and terrain up to date
if (lookout.isOpen()) {
  lookout.pan(delta)
  lookout.aim(scene.camera, tiles, scene.uniforms.cutoutMap?.value?.image)
} else scene.camera.near = ridingNear
scene.camera.updateProjectionMatrix()
scene.render(t)
if (lookout.isOpen()) lookout.label(scene.camera)
```

For sightlines alone, `visiblePeaks(terrain, east, north, eyeHeight, far)`
checks terrain up to the smaller of `terrain.sight` and the optional camera
range. `unobstructed(peaks, origin, tiles, treeCover(image))` checks nearby
scenery from a Three.js world position. A target's optional `subjectRadius`
allows for the visible front of an object that contains its anchor.

Snow Sim supplies an existing `#lookout` dialog with photo controls and a third
argument to `panorama` containing `{ capture, hasTargets, selfie, title, openAlbum }`.
Use `open(settings, true)` to start in selfie mode. F from the panorama keeps
the current framing. Use `isPhoto()` for the rider view and `capturing` to
render a capture frame before `label(camera, guest, tiles, canvas, actor)`.
The host handles the shutter, photo collection and album.

## Audio and builds

`audio.js` exports `sound()`. Call `wake()` from a user gesture, then
`update(r, brake, gate)` during play. Draw the player's track once at the
start and pass the same run object to `update`. This lets audio sample the
current piste surface even when it runs before the next draw. Use `silence()`
when pausing, `mute()` to toggle output and `serve()` for the service chime.

`vite.js` is an optional Node-only entry point. Register the plugin in the
game's Vite configuration to deduplicate both peers.

```js
import { snowEngine } from '@nbonamy/3d-engine-snow/vite.js'

export default { plugins: [snowEngine()] }
```

Production builds include a `snow-engine` HTML meta tag with the first 16 hex
digits of a SHA-256 digest of sorted runtime JS and CSS filenames and contents. Linked
and packaged installs with identical runtime sources produce the same ID.
