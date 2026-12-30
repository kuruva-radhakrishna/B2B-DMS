// Content Hub: the ONE place for company content shown in every DMS website - the Document Repository (a folder tree
// of files), Circulars and Quizzes. Admin publishes from any website and it shows in all of them (product owner, 17 Nov 2026).
//
// It holds company content only, never client data, so it is outside the Prospect / Investor separation: each website
// reaches it through its own Vite proxy with its own key, and the key tells the hub which website and which team
// (B2C / B2B) is asking. Every item has an audience: All, B2C or B2B; a website sees only what is meant for its team.
// Admin sees everything (to manage it). Every change is written to an append-only log.
//
// Demo limits (as for the other services): the user and role come from the website (header x-dms-user) and are
// trusted; files are kept on this server's disk.
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { loadEnv, dataDirOf, serve, send, readBody, readJson, writeJson, appendJsonl, rmRetry } from '../lib/common.mjs'
import { FOLDERS, DOCS, CIRCULARS, CIRCULAR_TYPES, QUIZZES, QUIZ_ATTEMPTS, marketSeed, ago, lndRecords, LND_DOCS, LND_QUIZZES } from './seed.mjs'
import { parseMarketXlsx, upgradeMarket, fillLayout, COLUMN_TYPES, SESSIONS } from '../../packages/core-ui/src/content/market.js'

const env = loadEnv()
const HERE = path.dirname(fileURLToPath(import.meta.url))
const DATA = dataDirOf('content'); const FILES = path.join(DATA, 'files'); const DB = path.join(DATA, 'content-db.json')
const LOG = path.join(DATA, 'content-log.jsonl')
const MAX_FILE = 10 * 1024 * 1024 // 10 MB a file (WhatsApp sends documents up to 100 MB; 10 MB keeps the demo light)
const MAX_MEDIA = 100 * 1024 * 1024 // audio and video (meeting recordings): 100 MB

// Which website a key belongs to, its team and (B2B) its server. The two websites of this repository are Prospect B2B
// and Registered B2B (28 Dec 2026: they were still marked B2C from the copy). B2C websites sharing this hub get their
// own keys (B2C_P_API_KEY / B2C_I_API_KEY) and are served exactly as before: team audience only, Admin only.
const SITES = {
  [env.P_API_KEY]: { site: 'Prospect DMS', team: 'B2B', server: 'Unregistered' },
  [env.I_API_KEY]: { site: 'Investor DMS', team: 'B2B', server: 'Registered' },
  ...(env.B2C_P_API_KEY ? { [env.B2C_P_API_KEY]: { site: 'B2C Prospect DMS', team: 'B2C' } } : {}),
  ...(env.B2C_I_API_KEY ? { [env.B2C_I_API_KEY]: { site: 'B2C Investor DMS', team: 'B2C' } } : {}),
}
const AUDIENCES = ['All', 'B2C', 'B2B']
const B2B_TAGS = ['Unregistered', 'Registered', 'Internal'] // the B2B audience of an item (only when the team audience includes B2B)
const LINK_MIME = 'text/uri-list' // a link item: an address instead of a file
const LINK_CHECK_DAYS = 7
const linkOpens = (url) => !/broken|invalid|expired/i.test(String(url || '')) // simulated check: an address with these words does not open
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', csv: 'text/csv', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8' }
const extOf = (name) => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()
const id = (p) => `${p}-${crypto.randomBytes(4).toString('hex')}`
// The market automation publishes Market Updates with this key (not a website key): POST /content/market/feed
const FEED_KEY = env.MARKET_FEED_KEY || 'market-feed-demo-key'
const FEED_USER = { mhfId: 'AUTO-MARKET', name: 'Market feed (automatic)' }
const MARKET_BASE = await parseMarketXlsx(fs.readFileSync(path.join(HERE, 'seed-files', 'market-update.xlsx')))

// ---------------------------------------------------------------- data
let db = readJson(DB, null)
const save = () => writeJson(DB, db)
const LND_FILE = Object.fromEntries([...LND_DOCS.map((d) => [d[0], d[1]]), ...LND_QUIZZES.map((q) => [q[0].replace('QZ-', 'DOC-Q'), q[1]])])
function seed() {
  rmRetry(FILES); fs.mkdirSync(FILES, { recursive: true })
  const admin = { mhfId: 'MHF500001', name: 'James Wilson' }
  const folders = []; const byName = {}
  FOLDERS.forEach(([name, parent, audience], i) => {
    const f = { id: `FO-${String(i + 1).padStart(3, '0')}`, name, parentId: parent ? byName[parent].id : null, audience, createdAt: ago(1300 - i * 40), createdBy: admin, site: 'Prospect DMS' }
    folders.push(f); byName[name] = f
  })
  const docs = DOCS.map(([file, folder, title, description, audience, days], i) => {
    const docId = `DOC-${String(i + 1).padStart(3, '0')}`
    fs.copyFileSync(path.join(HERE, 'seed-files', file), path.join(FILES, docId))
    const ext = extOf(file)
    return { id: docId, folderId: byName[folder].id, name: `${title}.${ext}`, description, audience, mime: MIME[ext], size: fs.statSync(path.join(FILES, docId)).size,
      uploadedAt: ago(days), uploadedBy: admin, site: i % 3 ? 'Prospect DMS' : 'Investor DMS', deletedAt: null }
  })
  const circulars = CIRCULARS.map(([type, title, days, audience, html, file], i) => {
    const doc = file && docs.find((d) => DOCS[docs.indexOf(d)][0] === file)
    return { id: `CIR-${String(i + 1).padStart(3, '0')}`, type, title, html, audience, publishedAt: ago(days), by: admin, site: i % 2 ? 'Investor DMS' : 'Prospect DMS',
      attachment: doc ? { docId: doc.id, name: doc.name, mime: doc.mime, size: doc.size } : null, updatedAt: null, deletedAt: null }
  })
  seedMarkets(circulars, admin)
  // the demo IS has read the older circulars; the four newest are unread (Market Updates are never counted as unread)
  const reads = { MHF500007: circulars.slice(4).map((c) => c.id), MHF500011: circulars.slice(2).map((c) => c.id) }
  // quizzes: the file sits in the file store (no folder); attempts[quizId][mhfId] = one person, however many times
  const quizzes = QUIZZES.map(([file, title, topic, days, audience], i) => {
    const docId = `DOC-Q${i + 1}`; fs.copyFileSync(path.join(HERE, 'seed-files', file), path.join(FILES, docId))
    const ext = extOf(file)
    docs.push({ id: docId, folderId: null, name: `${title}.${ext}`, description: `Quiz: ${title}`, audience, mime: MIME[ext], size: fs.statSync(path.join(FILES, docId)).size, uploadedAt: ago(days), uploadedBy: admin, site: 'Prospect DMS', deletedAt: null, quizOnly: true })
    return { id: `QZ-${String(i + 1).padStart(3, '0')}`, title, topic, audience, docId, format: ext === 'pdf' ? 'PDF' : 'HTML', publishedAt: ago(days), by: admin, site: 'Prospect DMS', deletedAt: null }
  })
  // the former L&D Library (28 Dec 2026): documents and links in the "L&D" folder, tests in Quiz
  const lnd = lndRecords(Date.now(), (file) => fs.statSync(path.join(HERE, 'seed-files', file)).size, admin)
  folders.push(lnd.folder)
  for (const d of lnd.docs) { docs.push(d); if (!d.url) fs.copyFileSync(path.join(HERE, 'seed-files', LND_FILE[d.id]), path.join(FILES, d.id)) }
  for (const d of lnd.quizDocs) { docs.push(d); fs.copyFileSync(path.join(HERE, 'seed-files', LND_FILE[d.id]), path.join(FILES, d.id)) }
  quizzes.push(...lnd.quizzes)
  const PEOPLE = { MHF500007: ['John Smith', 'IS'], MHF500011: ['Emily Davis', 'IS'], MHF500004: ['David Miller', 'TL'], MHF500031: ['Tom Harris', 'IS'], MHF500051: ['Anna White', 'IS'], MHF500005: ['Sarah Lee', 'TL'] }
  const attempts = {}
  for (const [mhfId, list] of Object.entries(QUIZ_ATTEMPTS)) for (const [qi, times, days] of list) {
    attempts[quizzes[qi].id] ||= {}
    attempts[quizzes[qi].id][mhfId] = { name: PEOPLE[mhfId][0], role: PEOPLE[mhfId][1], site: days % 2 ? 'Investor DMS' : 'Prospect DMS', first: ago(days), last: ago(Math.max(0.2, days - times + 1)), times }
  }
  db = { folders, docs, circulars, reads, quizzes, attempts, marketV: 2 }
  save()
}
function seedMarkets(circulars, admin) {
  marketSeed(MARKET_BASE).forEach((u, i) => circulars.push({ id: `CIR-M${String(i + 1).padStart(2, '0')}`, type: 'Market Update', title: u.title, html: u.html, audience: 'All', publishedAt: u.at,
    by: u.market.source === 'auto' ? FEED_USER : admin, site: 'Prospect DMS', attachment: null, market: u.market, updatedAt: null, deletedAt: null }))
}
if (!db || !db.quizzes) seed()
// Market Update in tables (19 Nov 2026): the demo updates are made again from the Excel; any other is converted.
if (db.marketV !== 2) {
  db.circulars = db.circulars.filter((c) => !String(c.id).startsWith('CIR-M'))
  db.circulars.forEach((c) => { if (c.market) c.market = upgradeMarket(c.market) })
  seedMarkets(db.circulars, { mhfId: 'MHF500001', name: 'James Wilson' }); db.marketV = 2; save()
}

// ---------------------------------------------------------------- who is asking
function who(req, url) {
  const site = SITES[req.headers['x-api-key']]
  let user = null
  // a file opened by the browser itself (frame, viewer, download link) carries the user in ?u= instead of the header
  try { user = JSON.parse(Buffer.from(String(req.headers['x-dms-user'] || url?.searchParams.get('u') || ''), 'base64').toString('utf8')) } catch {}
  return { ...site, user: user && user.mhfId ? { mhfId: String(user.mhfId), name: String(user.name || ''), role: String(user.role || ''), lndManage: user.lndManage === true } : null }
}
const isAdmin = (w) => w.user?.role === 'Admin'
const fail = (status, msg) => Object.assign(new Error(msg), { status })
const needAdmin = (w) => { if (!isAdmin(w)) throw fail(403, 'Only Admin can change documents and circulars.') }
// B2B users with the "Manage L&D content & Tracks" switch add, edit and archive B2B-only content, on the B2B websites
// (28 Dec 2026). They never touch anything a B2C website shows (team audience All or B2C): that stays with Admin.
const isManager = (w) => w.team === 'B2B' && !!w.user?.lndManage
const canEdit = (w, item) => isAdmin(w) || (isManager(w) && item.audience === 'B2B')
const needAdd = (w) => { if (!isAdmin(w) && !isManager(w)) throw fail(403, 'Only Admin can change documents and circulars.') }
const needEdit = (w, item) => { if (!canEdit(w, item)) throw fail(403, isManager(w) ? 'You can change B2B-only content. Ask Admin for items other teams see.' : 'Only Admin can change documents and circulars.') }
const log = (w, action, what) => appendJsonl(LOG, { at: new Date().toISOString(), site: w.site, by: w.user?.mhfId || null, action, ...what })

// ---------------------------------------------------------------- visibility
const fits = (aud, team) => aud === 'All' || aud === team
const folderOk = (folderId, team) => {
  for (let f = db.folders.find((x) => x.id === folderId); f; f = db.folders.find((x) => x.id === f.parentId)) if (!fits(f.audience, team)) return false
  return true
}
// B2B audience: Prospect B2B shows Unregistered + Internal, Registered B2B shows Registered + Internal; no tag = both
const forServer = (x, w) => w.team !== 'B2B' || !x.tags?.length || x.tags.includes('Internal') || x.tags.includes(w.server)
const inView = (d, w) => !d.deletedAt && (isAdmin(w) || (fits(d.audience, w.team) && folderOk(d.folderId, w.team) && (isManager(w) || forServer(d, w))))
const docOk = (d, w) => !d.archivedAt && inView(d, w)
const visibleFolders = (w) => db.folders.filter((f) => !f.deletedAt && (isAdmin(w) || folderOk(f.id, w.team)))
// a circular for named people (e.g. a bulk meet's "Who can invite") is seen only by them, and by Admin
const forMe = (c, w) => !c.people?.length || c.people.includes(w.user?.mhfId)
const circularOk = (c, w) => !c.deletedAt && (isAdmin(w) || (fits(c.audience, w.team) && forMe(c, w)))
const quizInView = (q, w) => !q.deletedAt && (isAdmin(w) || (fits(q.audience, w.team) && (isManager(w) || forServer(q, w))))
const quizOk = (q, w) => !q.archivedAt && quizInView(q, w)

/** Each team's quiz takers (from the websites' rosters), for the participation %. */
const SITE_TEAM = Object.fromEntries(Object.values(SITES).map((x) => [x.site, x.team]))
function teamLists() {
  return ['B2C', 'B2B'].map((team) => {
    const rs = Object.entries(db.rosters || {}).filter(([, r]) => r.team === team)
    const people = new Map(); for (const [, r] of rs) for (const p of r.people) people.set(p.mhfId, p)
    return { team, takerRole: rs[0]?.[1].takerRole || (team === 'B2B' ? 'RM' : 'IS'), sites: rs.map(([site]) => site), people: [...people.values()] }
  })
}
const teamOfAttempt = (a) => a.team || SITE_TEAM[a.site] || 'B2C'
function checkAudience(a) { if (!AUDIENCES.includes(a)) throw fail(400, 'Audience must be All, B2C or B2B.') }
/** The B2B fields of a document or quiz (28 Dec 2026). Ignored for B2C websites; `required`: a manager must tag the audience. */
function b2bFields(b, w, audience, { required = false } = {}) {
  if (w.team !== 'B2B') return {}
  const out = {}
  if (audience === 'B2C') out.tags = []
  else if (b.tags !== undefined) out.tags = B2B_TAGS.filter((t) => (Array.isArray(b.tags) ? b.tags : []).includes(t))
  if (required && audience !== 'B2C' && out.tags !== undefined && !out.tags.length) throw fail(400, 'Choose at least one B2B audience.')
  if (b.category !== undefined) out.category = String(b.category || '').slice(0, 60)
  if (b.products !== undefined) out.products = (Array.isArray(b.products) ? b.products : []).map((x) => String(x).slice(0, 40)).slice(0, 20)
  if (b.language !== undefined) out.language = String(b.language || '').slice(0, 30)
  if (b.validTill !== undefined) out.validTill = Number(b.validTill) || null
  return out
}
const history = (item, w, what) => { (item.history ||= []).push({ at: Date.now(), by: w.user?.name || '', what }) }
/** Keep what an item was before a new version of its file or address. */
function keepVersion(item, extra = {}) {
  item.version ||= 1
  item.versions ||= [{ v: 1, at: item.uploadedAt || item.publishedAt, by: (item.uploadedBy || item.by)?.name || '', name: item.name || item.title, ...(item.url ? { url: item.url } : {}), ...extra }]
}
function addVersion(item, w, extra) {
  item.version++
  item.versions.push({ v: item.version, at: Date.now(), by: w.user?.name || '', ...extra })
}
function checkLink(d, at = Date.now()) {
  d.lastChecked = at; d.linkOk = linkOpens(d.url)
  if (d.linkOk) d.notOpeningSince = null
  else d.notOpeningSince ||= at
}
const checkUrl = (u) => { const url = String(u || '').trim(); if (!/^https?:\/\/\S+$/i.test(url)) throw fail(400, 'Enter the web address, starting with https://'); return url }
function storeFile({ name, data }, docId = id('DOC')) {
  if (!name || !data) throw fail(400, 'File missing.')
  const buf = Buffer.from(String(data), 'base64')
  if (!buf.length) throw fail(400, 'The file is empty.')
  const media = ['audio/', 'video/'].some((p) => (MIME[extOf(name)] || '').startsWith(p)) // meeting recordings (9 Dec 2026)
  if (buf.length > (media ? MAX_MEDIA : MAX_FILE)) throw fail(413, media ? 'The file is larger than 100 MB.' : 'The file is larger than 10 MB.')
  fs.writeFileSync(path.join(FILES, docId), buf)
  return { id: docId, mime: MIME[extOf(name)] || 'application/octet-stream', size: buf.length }
}

// ---------------------------------------------------------------- routes
const routes = [
  ['GET', /^\/health$/, (req, res) => send(res, 200, { ok: true, service: 'content' })],

  // Document Repository: folders + documents this website may see
  ['GET', /^\/content\/library$/, (req, res) => {
    const w = who(req)
    const all = db.docs.filter((d) => !d.circularOnly && !d.quizOnly && inView(d, w))
    send(res, 200, { site: w.site, team: w.team, server: w.server || null, admin: isAdmin(w), manager: isManager(w), folders: visibleFolders(w), docs: all.filter((d) => !d.archivedAt), archived: all.filter((d) => d.archivedAt) })
  }],
  ['POST', /^\/content\/folders$/, async (req, res) => {
    const w = who(req); needAdmin(w); const b = await readBody(req)
    const name = String(b.name || '').trim(); if (!name) throw fail(400, 'Folder name is required.')
    checkAudience(b.audience || 'All')
    if (b.parentId && !db.folders.some((f) => f.id === b.parentId && !f.deletedAt)) throw fail(400, 'Parent folder not found.')
    if (db.folders.some((f) => !f.deletedAt && f.parentId === (b.parentId || null) && f.name.toLowerCase() === name.toLowerCase())) throw fail(409, 'A folder with this name is already here.')
    const f = { id: id('FO'), name, parentId: b.parentId || null, audience: b.audience || 'All', createdAt: Date.now(), createdBy: w.user, site: w.site }
    db.folders.push(f); save(); log(w, 'folder created', { id: f.id, name }); send(res, 200, f)
  }],
  ['PATCH', /^\/content\/folders\/([\w-]+)$/, async (req, res, m) => {
    const w = who(req); needAdmin(w); const b = await readBody(req)
    const f = db.folders.find((x) => x.id === m[1] && !x.deletedAt); if (!f) throw fail(404, 'Folder not found.')
    if (b.name != null) { const n = String(b.name).trim(); if (!n) throw fail(400, 'Folder name is required.'); f.name = n }
    if (b.audience != null) { checkAudience(b.audience); f.audience = b.audience }
    if (b.parentId !== undefined) {
      for (let p = db.folders.find((x) => x.id === b.parentId); p; p = db.folders.find((x) => x.id === p.parentId)) if (p.id === f.id) throw fail(400, 'A folder cannot go inside itself.')
      f.parentId = b.parentId || null
    }
    save(); log(w, 'folder changed', { id: f.id, name: f.name, audience: f.audience }); send(res, 200, f)
  }],
  ['DELETE', /^\/content\/folders\/([\w-]+)$/, (req, res, m) => {
    const w = who(req); needAdmin(w)
    const f = db.folders.find((x) => x.id === m[1] && !x.deletedAt); if (!f) throw fail(404, 'Folder not found.')
    if (db.folders.some((x) => !x.deletedAt && x.parentId === f.id) || db.docs.some((d) => !d.deletedAt && d.folderId === f.id)) throw fail(409, 'Only an empty folder can be deleted. Move or delete what is inside first.')
    f.deletedAt = Date.now(); save(); log(w, 'folder deleted', { id: f.id, name: f.name }); send(res, 200, { ok: true })
  }],
  ['POST', /^\/content\/docs$/, async (req, res) => {
    const w = who(req); needAdd(w); const b = await readBody(req)
    if (!db.folders.some((f) => f.id === b.folderId && !f.deletedAt)) throw fail(400, 'Choose a folder.')
    const audience = b.audience || 'All'; checkAudience(audience)
    needEdit(w, { audience })
    if (!isAdmin(w) && !folderOk(b.folderId, w.team)) throw fail(403, 'This folder is not shown to the B2B team.')
    if (!String(b.name || '').trim()) throw fail(400, 'Name is required.')
    const extra = b2bFields({ tags: [], ...b }, w, audience, { required: !isAdmin(w) })
    const url = w.team === 'B2B' && b.url ? checkUrl(b.url) : null
    const file = url ? { id: id('DOC'), mime: LINK_MIME, size: 0 } : storeFile(b)
    const d = { id: file.id, folderId: b.folderId, name: String(b.name).trim(), description: String(b.description || '').trim(), audience, mime: file.mime, size: file.size,
      uploadedAt: Date.now(), uploadedBy: w.user, site: w.site, deletedAt: null, ...extra }
    if (w.team === 'B2B') { d.owner = { mhfId: w.user.mhfId, name: w.user.name }; d.version = 1; history(d, w, 'Added (version 1)') }
    if (url) { d.url = url; checkLink(d) }
    db.docs.push(d); save(); log(w, url ? 'link added' : 'document uploaded', { id: d.id, name: d.name, audience: d.audience }); send(res, 200, d)
  }],
  ['PATCH', /^\/content\/docs\/([\w-]+)$/, async (req, res, m) => {
    const w = who(req); needAdd(w); const b = await readBody(req)
    const d = db.docs.find((x) => x.id === m[1] && !x.deletedAt); if (!d) throw fail(404, 'Document not found.')
    needEdit(w, d)
    if (!isAdmin(w)) {
      if (b.audience != null && b.audience !== 'B2B') throw fail(403, 'Only Admin can show an item to other teams.')
      if (b.folderId != null && !folderOk(b.folderId, w.team)) throw fail(403, 'This folder is not shown to the B2B team.')
    }
    const extra = b2bFields(b, w, b.audience ?? d.audience, { required: !isAdmin(w) })
    const url = w.team === 'B2B' && d.url && b.url != null ? checkUrl(b.url) : null
    if (b.name != null) { const n = String(b.name).trim(); if (!n) throw fail(400, 'Name is required.'); d.name = n }
    if (b.description != null) d.description = String(b.description).trim()
    if (b.audience != null) { checkAudience(b.audience); d.audience = b.audience }
    if (b.folderId != null) { if (!db.folders.some((f) => f.id === b.folderId && !f.deletedAt)) throw fail(400, 'Folder not found.'); d.folderId = b.folderId }
    // Replace file (14 Dec 2026): Admin uploads a new version (e.g. an edited meet recording). It keeps the document's id, so
    // every link to it (a meet, a notification, the dashboard) opens the new file; the name takes the new file's extension.
    if (b.data != null) {
      if (d.url) throw fail(400, 'A link has an address, not a file.')
      const fileName = String(b.fileName || d.name)
      // the file being replaced is kept as an earlier version (28 Dec 2026)
      keepVersion(d, { size: d.size, mime: d.mime })
      const kept = path.join(FILES, `${d.id}.v${d.version}`)
      if (fs.existsSync(path.join(FILES, d.id))) fs.copyFileSync(path.join(FILES, d.id), kept)
      const f = storeFile({ name: fileName, data: b.data }, d.id)
      const ext = extOf(fileName)
      if (ext && extOf(d.name) !== ext) d.name = `${d.name.replace(/\.[^.]+$/, '')}.${ext}`
      d.mime = f.mime; d.size = f.size; d.replacedAt = Date.now(); d.replacedBy = w.user
      addVersion(d, w, { name: d.name, size: d.size, mime: d.mime }); history(d, w, `New version ${d.version}: file replaced`)
      log(w, 'document file replaced', { id: d.id, name: d.name, size: d.size })
    }
    if (url && url !== d.url) {
      keepVersion(d); d.url = url; checkLink(d)
      addVersion(d, w, { name: d.name, url }); history(d, w, `New version ${d.version}: address changed`)
    } else if (w.team === 'B2B' && b.data == null) history(d, w, 'Changed the details (no new version)')
    Object.assign(d, extra)
    d.updatedAt = Date.now(); d.updatedBy = w.user
    save(); log(w, 'document changed', { id: d.id, name: d.name, audience: d.audience, folderId: d.folderId }); send(res, 200, d)
  }],
  // deleting hides the document everywhere; the file is kept (it may already have been sent to clients)
  ['DELETE', /^\/content\/docs\/([\w-]+)$/, (req, res, m) => {
    const w = who(req); needAdmin(w)
    const d = db.docs.find((x) => x.id === m[1] && !x.deletedAt); if (!d) throw fail(404, 'Document not found.')
    if (w.team === 'B2B' && d.tags?.length) throw fail(409, 'L&D content is archived, never deleted.')
    d.deletedAt = Date.now(); d.deletedBy = w.user; save(); log(w, 'document deleted', { id: d.id, name: d.name }); send(res, 200, { ok: true })
  }],
  // the file itself: shown in the browser (preview) or downloaded (?download=1)
  ['GET', /^\/content\/files\/([\w-]+)$/, (req, res, m, url) => {
    const w = who(req, url)
    const d = db.docs.find((x) => x.id === m[1])
    const viaCircular = db.circulars.some((c) => c.attachment?.docId === m[1] && circularOk(c, w)) || db.quizzes.some((q) => q.docId === m[1] && quizOk(q, w))
    const sent = url.searchParams.get('sent') === '1' // a copy already sent to a client stays readable in the chat
    if (!d || (!inView(d, w) && !viaCircular && !sent)) return send(res, 404, { error: 'Document not found.' })
    if (d.url) { res.writeHead(302, { location: d.url, 'cache-control': 'no-store' }); return res.end() } // a link item
    const v = Number(url.searchParams.get('v')) || 0 // an earlier version (the plain <a> / <iframe> carries no user)
    const file = path.join(FILES, v && v !== (d.version || 1) ? `${d.id}.v${v}` : d.id); if (!fs.existsSync(file)) return send(res, 404, { error: 'File missing.' })
    const disp = url.searchParams.get('download') === '1' ? 'attachment' : 'inline'
    // the file can be replaced under the same id: browsers check it again rather than keep an old copy
    const etag = `"${d.id}-${d.replacedAt || d.uploadedAt || 0}"`
    if (req.headers['if-none-match'] === etag && disp === 'inline') { res.writeHead(304, { etag }); return res.end() }
    if (disp === 'attachment') log(w, 'document downloaded', { id: d.id, name: d.name })
    res.writeHead(200, { 'content-type': d.mime, 'content-length': fs.statSync(file).size, 'cache-control': 'private, no-cache', etag,
      'content-disposition': `${disp}; filename*=UTF-8''${encodeURIComponent(d.name)}` })
    fs.createReadStream(file).pipe(res)
  }],
  // a document sent to a client on WhatsApp (logged here; the message itself is saved by the website)
  ['POST', /^\/content\/docs\/([\w-]+)\/sent$/, async (req, res, m) => {
    const w = who(req); const b = await readBody(req)
    const d = db.docs.find((x) => x.id === m[1]); if (!d || !docOk(d, w)) throw fail(404, 'Document not found.')
    d.sends = (d.sends || 0) + 1; save()
    log(w, 'document sent on WhatsApp', { id: d.id, name: d.name, clientRef: b.clientRef || null }); send(res, 200, { ok: true })
  }],
  // archive / restore: hidden from lists and send pickers, kept with its history (28 Dec 2026)
  ['POST', /^\/content\/docs\/([\w-]+)\/archive$/, async (req, res, m) => {
    const w = who(req); needAdd(w); const b = await readBody(req)
    const d = db.docs.find((x) => x.id === m[1] && !x.deletedAt); if (!d) throw fail(404, 'Document not found.')
    needEdit(w, d)
    d.archivedAt = b.restore ? null : Date.now(); history(d, w, b.restore ? 'Restored' : 'Archived'); save(); log(w, b.restore ? 'document restored' : 'document archived', { id: d.id, name: d.name }); send(res, 200, d)
  }],
  // the periodic link check: a B2B website's daily job asks for it (with its own clock) every 7 days
  ['POST', /^\/content\/docs\/([\w-]+)\/check$/, async (req, res, m) => {
    const w = who(req); const b = await readBody(req)
    const d = db.docs.find((x) => x.id === m[1]); if (!d || !d.url || !inView(d, w)) throw fail(404, 'Link not found.')
    const at = Number(b.at) || Date.now()
    if (!d.lastChecked || at - d.lastChecked >= LINK_CHECK_DAYS * 86400000) { checkLink(d, at); save() }
    send(res, 200, d)
  }],

  // Circulars
  ['GET', /^\/content\/circulars$/, (req, res) => {
    const w = who(req)
    const read = new Set(db.reads[w.user?.mhfId] || [])
    // Admin also sees who has read each circular (MHF IDs; the website knows the names and roles)
    const readers = (cid) => Object.entries(db.reads).filter(([, list]) => list.includes(cid)).map(([mhf]) => mhf)
    const items = db.circulars.filter((c) => circularOk(c, w)).sort((a, b) => b.publishedAt - a.publishedAt).map((c) => ({ ...c, read: read.has(c.id), ...(isAdmin(w) && !c.market ? { readBy: readers(c.id) } : {}) }))
    send(res, 200, { site: w.site, team: w.team, admin: isAdmin(w), types: CIRCULAR_TYPES, items })
  }],
  ['POST', /^\/content\/circulars$/, async (req, res) => {
    const w = who(req); needAdmin(w); const b = await readBody(req)
    const c = circularFrom(b, w); c.id = id('CIR'); c.publishedAt = Date.now(); c.by = w.user; c.site = w.site; c.deletedAt = null; c.updatedAt = null
    db.circulars.push(c); db.reads[w.user.mhfId] = [...(db.reads[w.user.mhfId] || []), c.id]
    save(); log(w, 'circular published', { id: c.id, title: c.title, audience: c.audience }); send(res, 200, c)
  }],
  ['PATCH', /^\/content\/circulars\/([\w-]+)$/, async (req, res, m) => {
    const w = who(req); needAdmin(w); const b = await readBody(req)
    const c = db.circulars.find((x) => x.id === m[1] && !x.deletedAt); if (!c) throw fail(404, 'Circular not found.')
    Object.assign(c, circularFrom({ ...c, ...b, attachment: b.attachment === undefined ? c.attachment : b.attachment }, w), { updatedAt: Date.now(), updatedBy: w.user })
    save(); log(w, 'circular changed', { id: c.id, title: c.title }); send(res, 200, c)
  }],
  ['DELETE', /^\/content\/circulars\/([\w-]+)$/, (req, res, m) => {
    const w = who(req); needAdmin(w)
    const c = db.circulars.find((x) => x.id === m[1] && !x.deletedAt); if (!c) throw fail(404, 'Circular not found.')
    c.deletedAt = Date.now(); c.deletedBy = w.user; save(); log(w, 'circular deleted', { id: c.id, title: c.title }); send(res, 200, { ok: true })
  }],
  ['POST', /^\/content\/circulars\/read$/, async (req, res) => {
    const w = who(req); if (!w.user) throw fail(400, 'No user.'); const b = await readBody(req)
    const ids = (b.all ? db.circulars.filter((c) => circularOk(c, w)).map((c) => c.id) : [b.id]).filter(Boolean)
    db.reads[w.user.mhfId] = [...new Set([...(db.reads[w.user.mhfId] || []), ...ids])]
    save(); send(res, 200, { ok: true })
  }],

  // The market automation: figures arrive and are published straight away (product owner, 19 Nov 2026).
  // Body: { market } (same shape as the website sends), { values: { "<row name>": { "<column>": "<value>" } } }, or
  // { xlsx: <base64 of the Market Update Excel> }; optional { html, session, asOf }.
  // 21 Nov 2026: the figures go into the LATEST update's layout (rows and columns Admin set in the form), matched by
  // name; what the automation does not bring keeps its last figure, marked old. The answer says what matched.
  ['POST', /^\/content\/market\/feed$/, async (req, res) => {
    const b = await readBody(req)
    let market = b.market
    if (b.xlsx) { try { market = await parseMarketXlsx(Buffer.from(String(b.xlsx), 'base64')) } catch (e) { throw fail(400, e.message) } }
    if (b.values) market = { values: b.values }
    if (!market || (!market.tables && !market.values)) throw fail(400, 'Send { market }, { values } or { xlsx }.')
    if (b.session) market = { ...market, session: b.session }
    if (b.asOf) market = { ...market, asOf: Number(b.asOf) || Date.parse(b.asOf) || Date.now() }
    if (!market.asOf) market = { ...market, asOf: Date.now() }
    const last = db.circulars.filter((x) => !x.deletedAt && x.type === 'Market Update' && x.market).sort((a, z) => (z.market.asOf || z.publishedAt) - (a.market.asOf || a.publishedAt))[0]
    const { market: filled, report } = fillLayout(last, market)
    const w = { site: 'Market feed', team: null, user: FEED_USER }
    const c = { ...circularFrom({ type: 'Market Update', title: `Market Update · ${filled.session}`, audience: 'All', html: b.html || '', market: filled }, w),
      id: id('CIR'), publishedAt: Date.now(), by: FEED_USER, site: 'Market feed', deletedAt: null, updatedAt: null }
    db.circulars.push(c); save(); log(w, 'market update published by the feed', { id: c.id, rows: c.market.tables.reduce((n, t) => n + t.sections.reduce((m, s) => m + s.rows.length, 0), 0) })
    send(res, 200, { ok: true, id: c.id, title: c.title, layoutFrom: last?.id || null, ...report })
  }],

  // Quizzes (team only). Everyone sees their own attempt; Admin also sees who attempted each quiz.
  ['GET', /^\/content\/quizzes$/, (req, res) => {
    const w = who(req); const me = w.user?.mhfId
    const all = db.quizzes.filter((q) => quizInView(q, w)).sort((a, b) => b.publishedAt - a.publishedAt).map((q) => {
      const doc = db.docs.find((d) => d.id === q.docId); const all = db.attempts[q.id] || {}
      return { ...q, attemptsAllowed: q.attempts || null, mime: doc?.mime, size: doc?.size, fileName: doc?.name, mine: (me && all[me]) || null, attemptCount: Object.keys(all).length,
        attempts: isAdmin(w) ? Object.entries(all).map(([mhfId, a]) => ({ mhfId, ...a, team: teamOfAttempt(a) })) : undefined }
    })
    send(res, 200, { site: w.site, team: w.team, server: w.server || null, admin: isAdmin(w), manager: isManager(w), items: all.filter((q) => !q.archivedAt), archived: all.filter((q) => q.archivedAt), ...(isAdmin(w) ? { teams: teamLists() } : {}) })
  }],
  // A website tells the hub who its quiz takers are (sent when Admin opens Quiz): the team list behind the % per team
  // (21 Nov 2026). The B2C list is every B2C website's takers together (the same person in two websites counts once).
  ['POST', /^\/content\/quizzes\/roster$/, async (req, res) => {
    const w = who(req); needAdmin(w); const b = await readBody(req)
    const takerRole = String(b.takerRole || '').slice(0, 20); if (!takerRole) throw fail(400, 'takerRole is required.')
    const people = (Array.isArray(b.people) ? b.people : []).filter((p) => p?.mhfId && p.role !== 'Admin').slice(0, 5000).map((p) => ({ mhfId: String(p.mhfId).slice(0, 20), name: String(p.name || '').slice(0, 80), role: String(p.role || '').slice(0, 20) }))
    db.rosters ||= {}; db.rosters[w.site] = { team: w.team, takerRole, people, at: Date.now() }
    save(); send(res, 200, { ok: true, people: people.length })
  }],
  ['POST', /^\/content\/quizzes$/, async (req, res) => {
    const w = who(req); needAdd(w); const b = await readBody(req)
    const title = String(b.title || '').trim(); if (!title) throw fail(400, 'Title is required.')
    const audience = b.audience || 'All'; checkAudience(audience); needEdit(w, { audience })
    const extra = { ...b2bFields({ tags: [], ...b }, w, audience, { required: !isAdmin(w) }), ...testFields(b, w) }
    const ext = extOf(b.file?.name); if (!['html', 'htm', 'pdf'].includes(ext)) throw fail(400, 'A quiz must be an HTML or PDF file.')
    const f = storeFile(b.file)
    db.docs.push({ id: f.id, folderId: null, name: String(b.file.name), description: `Quiz: ${title}`, audience, mime: f.mime, size: f.size, uploadedAt: Date.now(), uploadedBy: w.user, site: w.site, deletedAt: null, quizOnly: true, ...(extra.tags ? { tags: extra.tags } : {}) })
    const q = { id: id('QZ'), title, topic: String(b.topic || '').trim(), audience, docId: f.id, format: ext === 'pdf' ? 'PDF' : 'HTML', publishedAt: Date.now(), by: w.user, site: w.site, deletedAt: null, ...extra }
    if (w.team === 'B2B') { q.owner = { mhfId: w.user.mhfId, name: w.user.name }; q.version = 1; history(q, w, 'Added (version 1)') }
    db.quizzes.push(q); save(); log(w, 'quiz published', { id: q.id, title }); send(res, 200, q)
  }],
  ['PATCH', /^\/content\/quizzes\/([\w-]+)$/, async (req, res, m) => {
    const w = who(req); needAdd(w); const b = await readBody(req)
    const q = db.quizzes.find((x) => x.id === m[1] && !x.deletedAt); if (!q) throw fail(404, 'Quiz not found.')
    needEdit(w, q)
    if (!isAdmin(w) && b.audience != null && b.audience !== 'B2B') throw fail(403, 'Only Admin can show a quiz to other teams.')
    if (b.audience != null) checkAudience(b.audience)
    const extra = { ...b2bFields(b, w, b.audience ?? q.audience, { required: !isAdmin(w) }), ...testFields(b, w) }
    if (b.title != null) { const t = String(b.title).trim(); if (!t) throw fail(400, 'Title is required.'); q.title = t }
    if (b.topic != null) q.topic = String(b.topic).trim()
    if (b.audience != null) q.audience = b.audience
    // a new quiz file (B2B) is a new version; the old file stays in the store
    if (w.team === 'B2B' && b.file) {
      const ext = extOf(b.file.name); if (!['html', 'htm', 'pdf'].includes(ext)) throw fail(400, 'A quiz must be an HTML or PDF file.')
      const f = storeFile(b.file)
      keepVersion(q, { docId: q.docId })
      db.docs.push({ ...db.docs.find((d) => d.id === q.docId), id: f.id, name: String(b.file.name), mime: f.mime, size: f.size, uploadedAt: Date.now(), uploadedBy: w.user })
      q.docId = f.id; q.format = ext === 'pdf' ? 'PDF' : 'HTML'
      addVersion(q, w, { name: String(b.file.name), docId: f.id }); history(q, w, `New version ${q.version}: quiz file replaced`)
    } else if (w.team === 'B2B') history(q, w, 'Changed the details (no new version)')
    Object.assign(q, extra)
    const file = db.docs.find((d) => d.id === q.docId); if (file) Object.assign(file, { audience: q.audience, tags: q.tags })
    save(); log(w, 'quiz changed', { id: q.id, title: q.title }); send(res, 200, q)
  }],
  ['DELETE', /^\/content\/quizzes\/([\w-]+)$/, (req, res, m) => {
    const w = who(req); needAdmin(w)
    const q = db.quizzes.find((x) => x.id === m[1] && !x.deletedAt); if (!q) throw fail(404, 'Quiz not found.')
    if (w.team === 'B2B' && q.tags?.length) throw fail(409, 'L&D content is archived, never deleted.')
    q.deletedAt = Date.now(); save(); log(w, 'quiz deleted', { id: q.id, title: q.title }); send(res, 200, { ok: true })
  }],
  ['POST', /^\/content\/quizzes\/([\w-]+)\/archive$/, async (req, res, m) => {
    const w = who(req); needAdd(w); const b = await readBody(req)
    const q = db.quizzes.find((x) => x.id === m[1] && !x.deletedAt); if (!q) throw fail(404, 'Quiz not found.')
    needEdit(w, q)
    q.archivedAt = b.restore ? null : Date.now(); history(q, w, b.restore ? 'Restored' : 'Archived'); save(); log(w, b.restore ? 'quiz restored' : 'quiz archived', { id: q.id }); send(res, 200, q)
  }],
  // an attempt: a person counts once per quiz; taking it again only raises their own 'times'
  ['POST', /^\/content\/quizzes\/([\w-]+)\/attempt$/, (req, res, m) => {
    const w = who(req); if (!w.user) throw fail(400, 'No user.')
    const q = db.quizzes.find((x) => x.id === m[1]); if (!q || !quizOk(q, w)) throw fail(404, 'Quiz not found.')
    if (isAdmin(w)) return send(res, 200, { mine: null, attemptCount: Object.keys(db.attempts[q.id] || {}).length, preview: true }) // Admin checks quizzes, does not take them
    db.attempts[q.id] ||= {}
    const all = db.attempts[q.id]; const a = all[w.user.mhfId]
    if (w.team === 'B2B' && q.attempts && a && a.times >= q.attempts) throw fail(409, 'No attempts left for this quiz.')
    if (a) { a.times++; a.last = Date.now() } else all[w.user.mhfId] = { name: w.user.name, role: w.user.role, site: w.site, team: w.team, first: Date.now(), last: Date.now(), times: 1 }
    save(); log(w, 'quiz attempted', { id: q.id }); send(res, 200, { mine: all[w.user.mhfId], attemptCount: Object.keys(all).length })
  }],

  ['POST', /^\/content\/reset$/, (req, res) => { seed(); send(res, 200, { ok: true }) }],
]

/** A test's pass score, attempts and time limit (what a Library test had; 28 Dec 2026). Blank = no limit. */
function testFields(b, w) {
  if (w.team !== 'B2B') return {}
  const out = {}
  const n = (v, max) => (v === '' || v == null ? null : Math.max(0, Math.min(max, Math.round(Number(v) || 0))) || null)
  for (const [k, max] of [['passScore', 100], ['attempts', 100], ['timeLimit', 600], ['questions', 1000]]) if (b[k] !== undefined) out[k] = n(b[k], max)
  return out
}
function circularFrom(b, w) {
  const title = String(b.title || '').trim(); if (!title) throw fail(400, 'Title is required.')
  if (!CIRCULAR_TYPES.includes(b.type)) throw fail(400, 'Choose a circular type.')
  checkAudience(b.audience || 'All')
  let attachment = b.attachment || null
  if (attachment?.data) { // a new file: kept in the hub's file store, not in any folder
    const f = storeFile(attachment)
    const d = { id: f.id, folderId: null, name: String(attachment.name).trim(), description: `Attachment of the circular "${title}"`, audience: b.audience || 'All', mime: f.mime, size: f.size,
      uploadedAt: Date.now(), uploadedBy: w.user, site: w.site, deletedAt: null, circularOnly: true }
    db.docs.push(d); attachment = { docId: d.id, name: d.name, mime: d.mime, size: d.size }
  }
  if (b.type === 'Market Update') return { type: b.type, title, html: String(b.html || ''), audience: b.audience || 'All', attachment: null, market: marketFrom(b.market) }
  const people = Array.isArray(b.people) ? [...new Set(b.people.map((x) => String(x).trim()).filter((x) => /^MHF\d+$/.test(x)))].slice(0, 2000) : []
  return { type: b.type, title, html: String(b.html || ''), audience: b.audience || 'All', attachment, market: null, page: pageFrom(b.page), people }
}
// An uploaded HTML page shown inside the circular (product owner, 23 Nov 2026). Kept with the circular; the websites
// show it in a frame where its scripts cannot run, so it cannot touch the DMS page around it.
function pageFrom(p) {
  if (!p?.html) return null
  const html = String(p.html)
  if (html.length > 8 * 1024 * 1024) throw fail(413, 'The HTML page is larger than 8 MB.')
  return { name: String(p.name || 'page.html').trim(), html, size: Buffer.byteLength(html) }
}

// Market Update: tables, columns, groups and rows as sent; values are short strings (numbers as typed, or n/a)
function marketFrom(m0) {
  const m = upgradeMarket(m0 || {})
  const txt = (v, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const TYPES = COLUMN_TYPES.map((t) => t.value)
  const tables = (Array.isArray(m?.tables) ? m.tables : []).slice(0, 8).map((t) => {
    const columns = (Array.isArray(t.columns) ? t.columns : []).slice(0, 24).filter((c) => /^\w{1,24}$/.test(c?.key || '')).map((c) => ({ key: c.key, label: txt(c.label, 40), group: txt(c.group, 30), type: TYPES.includes(c.type) ? c.type : 'num', ...(Array.isArray(c.of) ? { of: c.of.slice(0, 2).map(String) } : {}) }))
    const keys = new Set(columns.map((c) => c.key))
    const sections = (Array.isArray(t.sections) ? t.sections : []).slice(0, 40).map((sec) => ({ name: txt(sec.name), rows: (Array.isArray(sec.rows) ? sec.rows : []).slice(0, 300).filter((r) => txt(r.name)).map((r) => ({
      name: txt(r.name), v: Object.fromEntries(Object.entries(r.v || {}).filter(([k, x]) => keys.has(k) && String(x ?? '').trim() !== '').map(([k, x]) => [k, txt(x, 24)])),
      ...(r.unit === 'bps' ? { unit: 'bps' } : {}), ...(r.src ? { src: txt(r.src, 120) } : {}), ...(r.asOf ? { asOf: txt(r.asOf, 20) } : {}),
      ...(r.old && typeof r.old === 'object' && Object.keys(r.old).some((k) => keys.has(k)) ? { old: Object.fromEntries(Object.entries(r.old).filter(([k, d]) => keys.has(k) && /^\d{4}-\d{2}-\d{2}$/.test(d))) } : {}) })) })).filter((sec) => sec.rows.length || sec.name)
    return { title: txt(t.title, 200), note: txt(t.note, 500), firstLabel: txt(t.firstLabel, 30), columns, sections }
  }).filter((t) => t.columns.length && t.sections.some((sec) => sec.rows.length))
  if (!tables.some((t) => t.sections.some((sec) => sec.rows.some((r) => Object.keys(r.v).length)))) throw fail(400, 'The Market Update has no figures.')
  return { v: 2, session: SESSIONS.includes(m.session) ? m.session : 'Closing', asOf: Number(m.asOf) || Date.now(), source: ['manual', 'excel', 'auto'].includes(m.source) ? m.source : 'manual', tables }
}

// only the DMS websites (their keys) may call; /health is open
function guard(req, res, url) {
  if (url.pathname === '/health') return true
  if (SITES[req.headers['x-api-key']] && url.pathname.startsWith('/content/')) return true
  if (url.pathname === '/content/market/feed' && req.headers['x-feed-key'] === FEED_KEY) return true
  send(res, 403, { error: 'Forbidden: only a DMS website can use the Content Hub.' }); return false
}
serve({ name: 'content', port: env.CONTENT_PORT || 4105, host: env.HOST, routes, onRequest: guard })
