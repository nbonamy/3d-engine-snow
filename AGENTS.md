# Ownership

3D Snow Engine owns `@nbonamy/3d-engine-snow` and its shared riding controls,
simulation, sound, rider rigs, camera, mountain panorama, tracks, weather
and snow rendering. Keep these systems and their regression tests here.
Alpenglow (`../3d-snow`) and Snow Sim (`../3d-snow-sim`, used by Serre Che)
consume the package. Coordinate public interface changes with 3D Snow and
any affected consumer owner before changing a contract.

- Keep course construction, maps, assets, game flow, scoring policy, HUD and
  multiplayer in the games. Pass differences through course data and options.
- Keep panorama controls and styles, sightlines, crest placement and ridge
  refinement here. Games supply peak surveys and launchers. Snow Sim owns
  photo capture, albums and Passport.
- Keep keyboard and touch interpretation in `controls.js`. Games route events
  and handle menus, shortcuts and game-specific actions.
- Keep snow renderer selection, paired GLSL and WGSL skies, mountain faces,
  weather and track cuts here. Games supply images and course parameters.
  The shared `@nbonamy/3d` renderer owns GPU devices and canvas replacement.
- Use the single shared `@nbonamy/3d` engine and matching `three` peer. Keep
  development pins aligned with the consumers. No game imports in this package.
- Exercise changes with `npm test` and verify public exports with `npm pack`.
  Check gameplay changes on both a bounded course and an open mountain.
  Run the panorama browser tests in `README.md` for lookout changes.
  For shader changes, run the WebGL2 and native HDR checks in `README.md`.
- Work on main. Leave changes local for review unless Nicolas explicitly asks
  for a commit or publication.
