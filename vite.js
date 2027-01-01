import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'

// Hash the installed runtime, independent of the checkout, package manager or Git.
function fingerprint() {
  const src = new URL('./src/', import.meta.url)
  const hash = createHash('sha256')
  for (const name of readdirSync(src).filter((name) => /\.(js|css)$/.test(name)).sort()) {
    hash.update(name).update('\0').update(readFileSync(new URL(name, src))).update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

export function snowEngine() {
  let production = false
  return {
    name: '@nbonamy/3d-engine-snow',
    config() {
      return { resolve: { dedupe: ['three', '@nbonamy/3d'] } }
    },
    configResolved(config) {
      production = config.command === 'build' && config.isProduction
    },
    transformIndexHtml() {
      if (production) return [{ tag: 'meta', attrs: { name: 'snow-engine', content: fingerprint() } }]
    },
  }
}
