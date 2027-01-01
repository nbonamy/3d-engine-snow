# @nbonamy/3d-engine-snow

Shared skiing, snowboarding and snowmobile simulation for [Alpenglow](https://github.com/nbonamy/3d-snow)
and Serre Che. Both games use the same [riding controls](API.md#read-riding-controls),
handling, rider rigs, audio, [riding cameras](API.md#riding-cameras),
[mountain panorama](API.md#mountain-panorama), tracks, weather and snow
surfaces on top of [3D](https://github.com/nbonamy/3d).
The [snow renderer](API.md#load-a-snow-world) prefers WebGPU for HDR and
keeps WebGL2 for Basic mode and fallback. Games supply the terrain data,
assets, rules and interface.

## Develop the engine

Use Node.js 22.12 or newer and npm. The standalone tests use small analytic
courses and run without either game checkout.

```sh
npm ci
npm test
npm pack
```

The panorama tests exercise both terrain types, mouse and touch controls,
summit labels and the photo handoff. The rendering test checks daylight,
worn grooming, powder in sun and snowfall, recessed tracks and scenery.

```sh
npx playwright install chromium webkit
npm run test:lookout
npm run test:lookout -- --webkit
npm run test:render
```

To test native HDR with a WebGPU-capable renderer checkout, run these checks
on a machine with a WebGPU adapter. They also force device loss mid-drag,
compare captures and exercise the WebGL2 fallback. Use `--engine` to select
the renderer for these checks without changing the saved dependency.

```sh
npm run test:render -- --engine=../3d --webgpu
npm run test:render -- --engine=../3d --webgpu --webkit
```

The package uses the consuming game's `@nbonamy/3d` and `three@0.187.0` as peers. It is
private to npm and can be installed from a directory or tarball.

## Try a build in a game

From a sibling game with the renderer and Three.js installed, use the local
package without changing the saved dependency. This copies the package so Node
and Vite both resolve the game's peers.

```sh
npm install --no-save --install-links ../3d-engine-snow
npm ls @nbonamy/3d three
npm test
npm run build
npm run smoke
```

For a release check, replace the install command with
`npm install --no-save ../3d-engine-snow/nbonamy-3d-engine-snow-0.1.0.tgz`
after running `npm pack` here. Check the game's mute and pause controls with
`node tests/audio.js` against its local production build. The engine's
`tests/audio.test.js` checks turn panning. Alpenglow's `node tests/park.js` covers rail
slides and mobile controls. Serre Che's `npm run endurance` checks full days on
the mountain with all three rides.

For live edits, use the game's `npm run engine:local` with both engine checkouts
installed, then restart Vite. Run `npm ci` in the game to restore its saved
dependencies. Compare the `snow-engine` meta tag in production builds to verify
they contain the same snow runtime.

See the [public API and integration guide](API.md) for the course contract,
tick order, rendering, audio and build plugin.
