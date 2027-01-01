import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { snowEngine } from '@nbonamy/3d-engine-snow/vite.js'

function productionTags(plugin) {
  plugin.configResolved({ command: 'build', isProduction: true })
  return plugin.transformIndexHtml()
}

test('the tarball exposes only the documented modules and resolves both peers from the game', async (t) => {
  mkdirSync('.check', { recursive: true })
  const dir = mkdtempSync('.check/pack-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', dir]))
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const files = Object.values(manifest.exports).map(file => file.slice(2))
  const internal = ['alpine', 'board-contact', 'boots', 'cuts', 'helmet', 'labels', 'peaks', 'ridges', 'sightlines', 'snow-wgsl', 'suit']
  assert.deepEqual(pack.files.map(f => f.path).sort(),
    [...files, ...internal.map(name => 'src/' + name + '.js'), 'API.md', 'README.md', 'package.json'].sort())

  // Install the actual tarball offline. The test game supplies the same two
  // peers as this checkout and has its own package scope for ESM resolution.
  const peers = ['three', '@nbonamy/3d']
  const dependencies = { [manifest.name]: 'file:./' + pack.filename }
  for (const peer of peers) dependencies[peer] = 'file:' + resolve('node_modules', peer)
  const app = resolve(dir, 'package.json')
  writeFileSync(app, JSON.stringify({ private: true, type: 'module', dependencies }))
  execFileSync('npm', ['install', '--install-links', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir })

  const game = createRequire(app)
  const snow = createRequire(game.resolve(manifest.name + '/run.js'))
  for (const peer of peers) {
    assert.ok(game.resolve(peer).startsWith(resolve(dir, 'node_modules', peer) + sep))
    assert.equal(snow.resolve(peer), game.resolve(peer))
  }
  for (const path of Object.keys(manifest.exports)) {
    const id = manifest.name + path.slice(1)
    const installed = game.resolve(id)
    assert.equal(installed, resolve(dir, 'node_modules', manifest.name, manifest.exports[path]))
    if (path === './lookout.css') {
      assert.deepEqual(readFileSync(installed), readFileSync(manifest.exports[path]))
      continue
    }
    const module = await import(pathToFileURL(installed))
    assert.deepEqual(Object.keys(module), Object.keys(await import(id)))
    if (path === './vite.js') {
      assert.deepEqual(productionTags(module.snowEngine()), productionTags(snowEngine()))
    }
  }
  assert.throws(() => game.resolve(manifest.name + '/src/run.js'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  for (const name of internal) {
    assert.throws(() => game.resolve(manifest.name + '/' + name + '.js'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  }
})
