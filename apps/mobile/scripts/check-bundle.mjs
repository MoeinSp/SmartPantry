// Fails the build when the entry chunk grows past its budget (gzip size).
// Run after `vite build`: node scripts/check-bundle.mjs
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const ENTRY_BUDGET_KB = 120
const CHUNK_BUDGET_KB = 60
const dir = join(import.meta.dirname, '..', 'dist', 'assets')

const failures = []
for (const name of readdirSync(dir).filter((file) => file.endsWith('.js'))) {
  const kb = gzipSync(readFileSync(join(dir, name))).length / 1024
  const budget = name.startsWith('index-') ? ENTRY_BUDGET_KB : CHUNK_BUDGET_KB
  const line = `${name.padEnd(44)} ${kb.toFixed(1).padStart(7)} kB gzip  (budget ${budget} kB)`
  if (kb > budget) failures.push(line)
  else if (name.startsWith('index-')) console.log(line)
}

if (failures.length) {
  console.error('Bundle over budget:\n' + failures.join('\n'))
  process.exit(1)
}
console.log('Bundle within budget.')
