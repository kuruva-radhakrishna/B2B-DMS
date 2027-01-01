// Node module-resolution hook for the seed generator and the time-limit checks (services/limits). Maps the apps' "@/" alias to <srcRoot>/, resolves Vite-style
// extensionless imports, and swaps the Pinia store for scripts/seedgen/plain-db.mjs so the REAL service files run in Node.
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

let srcRoot = ''; let dbShim = ''
export async function initialize(data) { srcRoot = data.srcRoot; dbShim = data.dbShim }

function tryFile(p) {
  for (const cand of [p, p + '.js', p + '.mjs', path.join(p, 'index.js')]) if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand
  return null
}
export async function resolve(specifier, context, next) {
  if (/^@\/stores\/db(\.js)?$/.test(specifier)) return { url: pathToFileURL(dbShim).href, shortCircuit: true }
  // the meeting service (Zoom / Google Meet behind meet-sim) is answered in-process by the generator (fake-meet-client.mjs)
  if (/(^@\/services\/|^\.\/)meetingClient(\.js)?$/.test(specifier)) return { url: pathToFileURL(path.join(path.dirname(dbShim), 'fake-meet-client.mjs')).href, shortCircuit: true }
  if (specifier.startsWith('@/')) {
    const f = tryFile(path.join(srcRoot, specifier.slice(2)))
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true }
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL && context.parentURL.startsWith('file:') && !path.extname(specifier)) {
    const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    const f = tryFile(base); if (f) return { url: pathToFileURL(f).href, shortCircuit: true }
  }
  return next(specifier, context)
}
