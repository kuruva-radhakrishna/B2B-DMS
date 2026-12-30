// Generic "one website = one database" state server, used by u-api and r-api (each with its own file and key).
// The website loads the whole state, edits it in the browser (business rules live in the app's src/services),
// and saves it back with an optimistic version number. A stale version gets 409 and the browser reloads.
import path from 'node:path'
import fs from 'node:fs'
import { serve, send, readBody, readRaw, readJson, writeJson, renameRetry, appendJsonl, serveFile } from './common.mjs'
import { fileURLToPath } from 'node:url'
// gzip for the large state (B2B generated seed). The GitHub Pages build swaps node:zlib for pages/shims/node-zlib.js
// (null): there the services run in the visitor's browser and the state is sent as it is. A plain import, not a
// top-level await, so the in-browser bundle (iife) builds.
import zlib from 'node:zlib'

const MEDIA_MIME = { m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', amr: 'audio/amr', '3gp': 'video/3gpp', webm: 'video/webm', mp4: 'video/mp4', mov: 'video/quicktime' }
const MEDIA_EXT = Object.fromEntries(Object.keys(MEDIA_MIME).map((e) => [e, true]))

// Small saves (28 Dec 2026, speed): a website sends only what changed since the version it holds (packages/core-ui/src/sync.js).
// ops = { key: { set: value } | { del: 1 } | { list: { len, rm: [ids], up: [records], ins: [[index, record]] } } }
// Applied to a copy: a patch that does not fit throws (status 422) and changes nothing.
const recId = (r) => (r && typeof r === 'object' && !Array.isArray(r) ? (r.id ?? r.key ?? r.userId ?? null) : null)
export function applyStateOps(base, ops) {
  const next = { ...base }
  for (const [k, op] of Object.entries(ops || {})) {
    if (op.del) { delete next[k]; continue }
    if ('set' in op) { next[k] = op.set; continue }
    const L = op.list; if (!L || !Array.isArray(next[k])) throw Object.assign(new Error(`cannot patch ${k}`), { status: 422 })
    let list = next[k]
    if (L.rm?.length) { const rm = new Set(L.rm); list = list.filter((r) => !rm.has(recId(r))) } else list = list.slice()
    if (L.up?.length) {
      const at = new Map(list.map((r, i) => [recId(r), i]))
      for (const r of L.up) { const i = at.get(recId(r)); if (i === undefined) throw Object.assign(new Error(`${k}: record ${recId(r)} not found`), { status: 422 }); list[i] = r }
    }
    for (const [i, r] of L.ins || []) list.splice(i, 0, r)
    if (list.length !== L.len) throw Object.assign(new Error(`${k}: ${list.length} records after the patch, the website has ${L.len}`), { status: 422 })
    next[k] = list
  }
  return next
}
export function startStateServer({ name, port, host, key, dataDir, dbFile, seedFile = null, extraRoutes = [], extraKeys = {} }) {
  const file = path.join(dataDir, dbFile)
  const metaFile = path.join(dataDir, dbFile.replace(/\.json$/, '.meta.json'))
  const accessLog = path.join(dataDir, 'access-denied.jsonl')
  let meta = readJson(metaFile, { version: 0 })
  let state = readJson(file, null)
  // A generated seed (npm run seed:all) is used instead of the website's built-in seed when the file exists: on first start and after
  // every reset. DMS_SEED=legacy turns it off (the B2C demo data, which the B2C regression suite expects).
  const generated = () => (seedFile && process.env.DMS_SEED !== 'legacy' && fs.existsSync(seedFile) ? readJson(seedFile, null) : null)
  if (!state) { const g = generated(); if (g) { state = g; meta = { version: meta.version + 1, savedAt: new Date().toISOString(), savedBy: 'generated seed' }; fs.mkdirSync(dataDir, { recursive: true }); writeJson(file, state); writeJson(metaFile, meta) } }
  let cache = null // { version, raw, gz }: the GET /api/state body for the current version

  const MAX_FILE = 10 * 1024 * 1024
  const filesDir = path.join(dataDir, 'files'); const filesIndex = path.join(dataDir, 'files.json')
  const files = readJson(filesIndex, {})
  // Writing tens of MB takes about a second and blocks every request meanwhile, so small saves (PATCH) are written to disk
  // once things are quiet (1 s after the last one, at most 5 s late). Full saves, resets and stopping write at once.
  let writeTimer = null; let firstPending = 0
  // The GET /api/state body is kept ready (built at start and with every write, gzip level 1: fast, a little larger),
  // so the next website that opens does not wait seconds for it.
  const buildCache = (text = state ? JSON.stringify(state) : 'null') => {
    const raw = Buffer.from(`{"version":${meta.version},"state":${text}}`)
    cache = { version: meta.version, raw, gz: zlib ? zlib.gzipSync(raw, { level: 1 }) : null }
  }
  const saveNow = () => {
    clearTimeout(writeTimer); writeTimer = null; firstPending = 0
    const text = JSON.stringify(state)
    fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file + '.tmp', text); renameRetry(file + '.tmp', file)
    writeJson(metaFile, meta)
    try { buildCache(text) } catch { cache = null }
  }
  const save = saveNow
  const saveSoon = () => {
    if (!firstPending) firstPending = Date.now()
    clearTimeout(writeTimer)
    writeTimer = setTimeout(saveNow, Date.now() - firstPending > 4000 ? 0 : 1000)
  }
  if (typeof process !== 'undefined' && process.on) {
    const flushOnExit = () => { if (writeTimer) try { saveNow() } catch {} }
    process.on('exit', flushOnExit)
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.prependListener?.(sig, flushOnExit)
  }

  // The last patches are kept (see applyStateOps), so another tab catches up with GET /api/state/changes instead of loading everything again.
  const LOG_MAX = 500
  let log = []; let logFloor = meta.version // log holds every patch after logFloor, in order
  const resetLog = () => { log = []; logFloor = meta.version }
  const applyOps = applyStateOps

  // meeting recordings (see the /api/media routes)
  const mediaDir = path.join(dataDir, 'media'); const mediaIndex = path.join(dataDir, 'media.json')
  const media = readJson(mediaIndex, {})
  const mediaTokens = new Map()
  // demo seed (28 Dec 2026: every past meeting has its recording): an uploaded in-person recording plays a sample clip
  const seeded = (id) => (String(id).startsWith('MEDIA-SEED-') ? { id, name: 'meeting-recording.wav', mime: 'audio/wav', complete: true, file: fileURLToPath(new URL('../meet-sim/samples/sample-audio.wav', import.meta.url)) } : null)
  const inBrowser = typeof globalThis.ServiceWorkerGlobalScope !== 'undefined' // the GitHub Pages demo
  const mediaLimits = () => {
    const s = state?.settings?.meetings || {}
    let maxBytes = (Number(s.uploadMaxGb) || 5) * 1024 ** 3 // DECISION-MEET-20 (default, confirm): 5 GB per file, no length limit, Admin setting
    let label = `${Number(s.uploadMaxGb) || 5} GB`
    if (inBrowser && maxBytes > 50 * 1024 ** 2) { maxBytes = 50 * 1024 ** 2; label = '50 MB (demo website limit)' } // DECISION-MEET-V1-26 (default, confirm)
    return { maxBytes, label }
  }

  const guard = (req, res, url) => {
    const k = req.headers['x-api-key']
    if (url.pathname === '/health') return true
    // extra keys may call only their own routes (e.g. the bridge's Yes/No lookup)
    for (const [extraKey, allowed] of Object.entries(extraKeys)) if (k === extraKey && allowed.some((r) => r.test(url.pathname))) return true
    if (k === key && url.pathname.startsWith('/api/')) return true
    appendJsonl(accessLog, { at: new Date().toISOString(), method: req.method, path: url.pathname, reason: k ? 'wrong key for this service' : 'no key' })
    send(res, 403, { error: 'Forbidden: this service accepts only its own website key.' })
    return false
  }

  const routes = [
    ['GET', /^\/health$/, (req, res) => send(res, 200, { ok: true, service: name })],
    // The whole state is tens of MB with the generated seed: it is turned into text once per version and sent gzipped.
    ['GET', /^\/api\/state$/, (req, res) => {
      if (!cache || cache.version !== meta.version) buildCache()
      const gz = cache.gz && /gzip/i.test(req.headers['accept-encoding'] || '')
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding', ...(gz ? { 'content-encoding': 'gzip' } : {}) })
      res.end(gz ? cache.gz : cache.raw)
    }],
    ['GET', /^\/api\/state\/version$/, (req, res) => send(res, 200, { version: meta.version })],
    // what changed after version `since`: { version, patches: [ops, ...] }; 410 when the log no longer reaches back that far
    ['GET', /^\/api\/state\/changes$/, (req, res, m, url) => {
      const since = Number(url.searchParams.get('since'))
      if (!Number.isFinite(since) || since < logFloor || since > meta.version) return send(res, 410, { error: 'load the whole state', version: meta.version })
      send(res, 200, { version: meta.version, patches: log.slice(since - logFloor).map((p) => p.ops) })
    }],
    ['PATCH', /^\/api\/state$/, async (req, res) => {
      const body = await readBody(req)
      if (Number(body.version) !== meta.version) return send(res, 409, { error: 'version conflict', version: meta.version })
      if (!state) return send(res, 422, { error: 'no state to patch' })
      state = applyOps(state, body.ops) // throws 422 (nothing changed) when the patch does not fit: the website then sends everything
      meta = { version: meta.version + 1, savedAt: new Date().toISOString(), savedBy: body.savedBy || null }
      log.push({ version: meta.version, ops: body.ops })
      if (log.length > LOG_MAX) { const cut = log.length - LOG_MAX; log = log.slice(cut); logFloor += cut }
      saveSoon()
      send(res, 200, { version: meta.version })
    }],
    ['PUT', /^\/api\/state$/, async (req, res) => {
      const body = await readBody(req)
      if (Number(body.version) !== meta.version) return send(res, 409, { error: 'version conflict', version: meta.version })
      state = body.state
      meta = { version: meta.version + 1, savedAt: new Date().toISOString(), savedBy: body.savedBy || null }
      save(); resetLog()
      send(res, 200, { version: meta.version })
    }],
    ['POST', /^\/api\/reset$/, (req, res) => {
      // The next browser that loads finds no state and writes the website's fresh seed (first writer wins on version).
      state = generated(); meta = { version: meta.version + 1, savedAt: new Date().toISOString(), savedBy: 'reset' }
      save(); resetLog(); send(res, 200, { version: meta.version })
    }],
    // A file the advisor attaches from their computer to a client's WhatsApp / email (product owner, 20 Nov 2026).
    // It is client data, so it stays in this website's own back end (data/files), never in the Content Hub.
    ['POST', /^\/api\/files$/, async (req, res) => {
      const b = await readBody(req)
      const buf = Buffer.from(String(b.data || ''), 'base64')
      if (!b.name || !buf.length) return send(res, 400, { error: 'The file is empty.' })
      if (buf.length > MAX_FILE) return send(res, 413, { error: 'The file is larger than 10 MB.' })
      const id = `FILE-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase()
      const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(b.mime || '')) ? String(b.mime) : 'application/octet-stream'
      fs.mkdirSync(filesDir, { recursive: true }); fs.writeFileSync(path.join(filesDir, id), buf)
      files[id] = { name: String(b.name).slice(0, 200), mime, size: buf.length, clientId: b.clientId || null, by: b.by || null, at: Date.now() }
      writeJson(filesIndex, files)
      send(res, 200, { id, ...files[id] })
    }],
    ['GET', /^\/api\/files\/([\w-]+)$/, (req, res, m, url) => {
      const f = files[m[1]]; const file = path.join(filesDir, m[1])
      if (!f || !fs.existsSync(file)) return send(res, 404, { error: 'File not found.' })
      // shown in the page only for types that cannot run code; everything else downloads
      const safe = /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)$/.test(f.mime)
      const disp = url.searchParams.get('download') === '1' || !safe ? 'attachment' : 'inline'
      res.writeHead(200, { 'content-type': f.mime, 'content-length': fs.statSync(file).size, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=300',
        'content-disposition': `${disp}; filename*=UTF-8''${encodeURIComponent(f.name)}` })
      fs.createReadStream(file).pipe(res)
    }],
    // Meeting recordings uploaded from a phone or a computer (docs/MEETINGS_V3_REPORT.md). Client data, so they stay in this
    // website's own back end, never in the meeting service (DECISION-MEET-V1-14 (default, confirm)). Chunked and resumable:
    // POST starts (or resumes) an upload, each PUT appends a chunk at the offset the server already holds.
    ['POST', /^\/api\/media$/, async (req, res) => {
      const b = await readBody(req)
      const name = String(b.name || '').slice(0, 200); const ext = name.split('.').pop().toLowerCase(); const kind = MEDIA_EXT[ext]
      const size = Number(b.size); const lim = mediaLimits()
      if (!kind) return send(res, 415, { ok: false, code: 'UNSUPPORTED_FILE', message: 'This file type is not supported. Use m4a, mp3, aac, wav, ogg, amr, 3gp, webm, mp4 or mov.' })
      if (!(size > 0)) return send(res, 400, { ok: false, code: 'BAD_REQUEST', message: 'The file is empty.' })
      if (size > lim.maxBytes) return send(res, 413, { ok: false, code: 'FILE_TOO_LARGE', message: `The file is larger than ${lim.label}.` })
      const mime = /^(audio|video)\/[\w.+-]+$/.test(String(b.mime || '')) ? String(b.mime) : MEDIA_MIME[ext]
      const fingerprint = String(b.fingerprint || '').slice(0, 300)
      const open = fingerprint && Object.values(media).find((x) => !x.complete && x.fingerprint === fingerprint && x.eventId === (b.eventId || null) && x.size === size)
      if (open) return send(res, 200, { ok: true, mediaId: open.id, received: open.received, resumed: true })
      const id = `MEDIA-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase()
      media[id] = { id, name, ext, mime, mediaType: mime.startsWith('video/') ? 'video' : 'audio', size, received: 0, complete: false, duration: Number(b.duration) || null,
        fingerprint, eventId: b.eventId || null, meetId: b.meetId || null, clientId: b.clientId || null, by: b.by || null, at: Date.now() }
      fs.mkdirSync(mediaDir, { recursive: true }); fs.writeFileSync(path.join(mediaDir, id), Buffer.alloc(0)); writeJson(mediaIndex, media)
      send(res, 200, { ok: true, mediaId: id, received: 0 })
    }],
    ['PUT', /^\/api\/media\/([\w-]+)$/, async (req, res, m) => {
      const x = media[m[1]]; if (!x) return send(res, 404, { ok: false, code: 'MEET_NOT_FOUND', message: 'Upload not found.' })
      if (x.complete) return send(res, 200, { ok: true, received: x.received, complete: true })
      const offset = Number(req.headers['x-offset'])
      if (offset !== x.received) return send(res, 409, { ok: false, code: 'OFFSET', message: 'Resume from the server offset.', received: x.received })
      const chunk = await readRaw(req, 16e6)
      if (x.received + chunk.length > x.size) return send(res, 400, { ok: false, code: 'BAD_REQUEST', message: 'More data than the file size.' })
      fs.appendFileSync(path.join(mediaDir, x.id), chunk)
      x.received += chunk.length
      if (x.received === x.size) { x.complete = true; x.completedAt = Date.now() }
      writeJson(mediaIndex, media)
      send(res, 200, { ok: true, received: x.received, complete: x.complete })
    }],
    ['GET', /^\/api\/media\/([\w-]+)\/status$/, (req, res, m) => {
      const x = media[m[1]]; if (!x) return send(res, 404, { ok: false, code: 'MEET_NOT_FOUND', message: 'Upload not found.' })
      const { fingerprint, ...rest } = x; send(res, 200, { ok: true, ...rest })
    }],
    // short-lived link for the player; the website checks who may play (docs/MEETINGS_V3_REPORT.md) before asking
    ['POST', /^\/api\/media\/([\w-]+)\/playback$/, async (req, res, m) => {
      const x = media[m[1]] || seeded(m[1]); if (!x || !x.complete) return send(res, 404, { ok: false, code: 'MEET_NOT_FOUND', message: 'Recording not found.' })
      const b = await readBody(req)
      const t = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); const expiresAt = Date.now() + 15 * 60000
      for (const [k, v] of mediaTokens) if (v.expiresAt < Date.now()) mediaTokens.delete(k)
      mediaTokens.set(t, { id: x.id, expiresAt })
      send(res, 200, { ok: true, url: `/api/media/${x.id}?t=${t}${b.download ? '&download=1' : ''}`, expiresAt })
    }],
    ['GET', /^\/api\/media\/([\w-]+)$/, (req, res, m, url) => {
      const t = mediaTokens.get(url.searchParams.get('t') || '')
      if (!t || t.id !== m[1] || t.expiresAt < Date.now()) return send(res, 403, { ok: false, code: 'NO_PERMISSION', message: 'This playback link has expired.' })
      const x = media[m[1]] || seeded(m[1]); const file = x?.file || path.join(mediaDir, m[1])
      if (!x || !fs.existsSync(file)) return send(res, 404, { ok: false, code: 'MEET_NOT_FOUND', message: 'Recording not found.' })
      const disp = url.searchParams.get('download') === '1' ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(x.name)}` } : {}
      serveFile(req, res, file, x.mime, disp)
    }],
    ...extraRoutes.map(([m, re, fn]) => [m, re, (req, res, match, url) => fn(req, res, match, url, { getState: () => state })]),
  ]
  fs.mkdirSync(dataDir, { recursive: true })
  setTimeout(() => { try { if (state && (!cache || cache.version !== meta.version)) buildCache() } catch {} }, 50) // ready before the first website asks
  return serve({ name, port, host, routes, onRequest: guard })
}
