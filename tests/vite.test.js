import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { snowEngine } from '@nbonamy/3d-engine-snow/vite.js'

function fingerprint(plugin) {
  plugin.configResolved({ command: 'build', isProduction: true })
  const tags = plugin.transformIndexHtml()
  assert.equal(tags.length, 1)
  assert.equal(tags[0].tag, 'meta')
  assert.equal(tags[0].attrs.name, 'snow-engine')
  assert.match(tags[0].attrs.content, /^[0-9a-f]{16}$/)
  return tags[0].attrs.content
}

test('Vite deduplicates both peers and only identifies the engine on production builds', () => {
  const plugin = snowEngine()
  assert.deepEqual(plugin.config().resolve.dedupe, ['three', '@nbonamy/3d'])
  for (const [command, isProduction] of [['serve', false], ['serve', true], ['build', false]]) {
    plugin.configResolved({ command, isProduction })
    assert.equal(plugin.transformIndexHtml(), undefined)
  }
  assert.equal(fingerprint(plugin), fingerprint(snowEngine()))
})

test('the build fingerprint follows runtime bytes independently of location and documentation', async (t) => {
  mkdirSync('.check', { recursive: true })
  const dir = mkdtempSync('.check/vite-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync('src', dir + '/src', { recursive: true })
  cpSync('vite.js', dir + '/vite.js')
  const { snowEngine: installed } = await import(pathToFileURL(dir + '/vite.js'))
  const reference = fingerprint(snowEngine())
  assert.equal(fingerprint(installed()), reference)
  writeFileSync(dir + '/README.md', 'local notes')
  assert.equal(fingerprint(installed()), reference)
  appendFileSync(dir + '/src/lookout.css', '\n/* updated controls */\n')
  const styled = fingerprint(installed())
  assert.notEqual(styled, reference)
  appendFileSync(dir + '/src/math.js', '\n// changed runtime\n')
  assert.notEqual(fingerprint(installed()), styled)
})
