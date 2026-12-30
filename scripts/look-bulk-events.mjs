// node scripts/look-bulk-events.mjs [prospectBase] [registeredBase] - Events → Bulk Meet (product owner, 28 Dec 2026): the
// list, Defaults, the meet page tabs and the old links, as Admin and as an RM, into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const REG = process.argv[3] || 'http://127.0.0.1:5176'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const errors = []

async function session(base, user) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  page.on('pageerror', (e) => errors.push(`${user}: ${e}`))
  await page.goto(base + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
  await page.fill('input[autocomplete=username]', user); await page.click('button[type=submit]')
  await page.waitForSelector('nav a', { timeout: 300000 })
  return page
}
async function shot(page, base, hash, name) {
  if (hash) { await page.goto(`${base}/#${hash}`); await page.waitForTimeout(3500) }
  await page.screenshot({ path: path.join(OUT, `bulk-${name}.png`) })
  console.log(name, '->', page.url().split('#')[1])
}
const meetsOf = (page) => page.evaluate(() => {
  const db = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db')
  return db.meetCache.map((m) => ({ id: m.meetId, status: m.status, start: m.start, topic: m.topic, n: db.meetInvites.filter((i) => i.meetId === m.meetId && i.state !== 'cancelled').length }))
})

const admin = await session(BASE, 'MHF500001')
await shot(admin, BASE, '/events/bulk', 'admin-list')
const meets = await meetsOf(admin)
console.log(meets.map((m) => `${m.id} ${m.status} ${m.n} ${m.topic}`).join('\n'))
const past = meets.filter((m) => m.status === 'ended').sort((a, b) => b.n - a.n)[0]
const next = meets.filter((m) => m.status === 'scheduled' || m.status === 'live').sort((a, b) => a.start - b.start)[0]
await shot(admin, BASE, '/events/bulk?tab=past', 'admin-past')
await shot(admin, BASE, '/events/bulk?tab=defaults', 'admin-defaults')
if (past) {
  await shot(admin, BASE, `/events/bulk/${past.id}?tab=people`, 'admin-past-attendance')
  await shot(admin, BASE, `/events/bulk/${past.id}?tab=recording`, 'admin-past-recording')
  await shot(admin, BASE, `/events/bulk/${past.id}`, 'admin-past-overview')
}
if (next) {
  await shot(admin, BASE, `/events/bulk/${next.id}?tab=people`, 'admin-next-registrations')
  await shot(admin, BASE, `/events/bulk/${next.id}`, 'admin-next-overview')
  await shot(admin, BASE, `/bulk-meets/${next.id}`, 'old-meet-link')
  await shot(admin, BASE, `/events?view=bulk&meet=${next.id}&filter=not_registered`, 'old-view-link')
}
await shot(admin, BASE, '/bulk-meets?tab=defaults', 'old-list-link')
await shot(admin, BASE, '/settings/meetings', 'admin-settings')

const rm = await session(BASE, 'MHF500007')
await shot(rm, BASE, '/events/bulk', 'rm-list')
if (next) {
  if (await rm.locator('[data-testid=meet-pinned-call]').count()) { await rm.click('[data-testid=meet-pinned-call]'); await rm.waitForTimeout(2000); await shot(rm, BASE, '', 'rm-call-list') }
  await shot(rm, BASE, `/events/bulk/${next.id}?tab=people`, 'rm-next-registrations')
  await shot(rm, BASE, `/events/bulk/${next.id}`, 'rm-next-overview')
  await shot(rm, BASE, `/events/bulk/${next.id}/edit`, 'rm-edit-blocked')
}
if (past) await shot(rm, BASE, `/events/bulk/${past.id}?tab=recording`, 'rm-past-recording')

const reg = await session(REG, 'MHF500001')
await shot(reg, REG, '/events/bulk', 'registered-admin-list')

console.log('page errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
