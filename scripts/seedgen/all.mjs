// npm run seed:all - regenerates both seeds and the platform feed, links them, and runs every checker.
// Order matters: unregistered (the Leads) -> registered (BAs, platform feed) -> link (counterparts) -> checks.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const steps = [
  ['scripts/seedgen/sim-unregistered.mjs'], ['scripts/seedgen/sim-registered.mjs'], ['scripts/seedgen/link.mjs'],
  ['qa/seed-integrity.mjs'], ['qa/seed-integrity-registered.mjs'], ['qa/seed-cross.mjs'],
]
for (const [s, ...a] of steps) {
  console.log(`\n=== ${s}`)
  const r = spawnSync(process.execPath, [path.join(ROOT, s), ...a], { stdio: 'inherit', cwd: ROOT })
  if (r.status !== 0) { console.error(`\nstopped: ${s} failed (exit ${r.status})`); process.exit(r.status || 1) }
}
console.log('\nAll seeds generated, linked and verified. Restart the servers (or run npm run reset:all) to load them.')
