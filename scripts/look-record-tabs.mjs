// node scripts/look-record-tabs.mjs - screenshots of the record's Meeting Activity and History tabs (both websites, Admin
// and the owning RM) into .tmp/look, and checks that History is Admin only. Reads the running demo stack; changes nothing.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const read = (f) => { const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'services', f), 'utf8')); return d.state || d.data || d }

/** Records to look at, picked from the website's current data. */
function pick(file) {
  const d = read(file)
  const n = {}
  for (const i of d.meetInvites) if (i.state === 'active') n[i.clientId] = (n[i.clientId] || 0) + 1
  for (const e of d.events) if (/^(Video Conference|1-1 Intro|Portal Training|In-Person Meeting)$/.test(e.type)) n[e.clientId] = (n[e.clientId] || 0) + 1
  const user = (id) => d.users.find((u) => u.id === id)
  const best = (f) => d.clients.filter(f).sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0))[0]
  const moved = (c) => d.activities.filter((a) => a.clientId === c.id && (a.type === 'stage' || a.type === 'owner')).length
  const most = (f) => d.clients.filter(f).sort((a, b) => moved(b) - moved(a))[0]
  return { d, n, user, best, most }
}

const P = pick('u-api/data/pdms-db.json')
const R = pick('r-api/data/idms-db.json')
const rmOwned = (X) => (c) => X.user(c.assignedTo)?.role === 'IS' && X.user(c.assignedTo)?.active !== false
const sites = [
  { name: 'prospect', base: 'http://127.0.0.1:5175', X: P, main: P.best((c) => c.stage === 'Lead' && rmOwned(P)(c)),
    extra: { released: P.most((c) => c.stage === 'Pool' && c.counters.releases >= 2), junk: P.most((c) => c.stage === 'Junk'), pool: P.best((c) => c.stage === 'Pool'), registered: P.best((c) => c.stage === 'Registered') } },
  { name: 'registered', base: 'http://127.0.0.1:5176', X: R, main: R.best((c) => c.stage === 'Investor' && rmOwned(R)(c)),
    extra: { transferred: R.most((c) => c.stage === 'Investor' && c.ownershipHistory.length > 2), queue: R.best((c) => c.stage === 'Unassigned'), junk: R.most((c) => c.stage === 'Junk') } },
]

const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const problems = []
async function session(site, who) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('console', (m) => m.type() === 'error' && problems.push(`${site.name} ${who}: ${m.text()}`))
  page.on('pageerror', (e) => problems.push(`${site.name} ${who}: ${e}`))
  await page.goto(site.base + '/#/login', { timeout: 180000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 180000 })
  await page.fill('input[autocomplete=username]', who); await page.click('button[type=submit]')
  await page.waitForSelector('nav a', { timeout: 180000 })
  return page
}
async function open(site, page, id, tab) {
  await page.goto(`${site.base}/#/record/${id}?tab=${tab}`, { timeout: 180000 })
  await page.waitForSelector('nav.dms-toolbar-scroll button', { timeout: 60000 }); await page.waitForTimeout(1500)
  return (await page.locator('nav.dms-toolbar-scroll button').allInnerTexts()).map((s) => s.trim())
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `record-tabs-${name}.png`) })
const expect = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1 }

for (const site of sites) {
  const c = site.main; const owner = site.X.user(c.assignedTo)
  console.log(`\n== ${site.name}: ${c.id} (${c.stage}, ${site.X.n[c.id] || 0} meetings) owner ${owner.name} ${owner.mhf_id}`)
  for (const [role, who] of [['admin', 'MHF500001'], ['rm', owner.mhf_id]]) {
    const page = await session(site, who)
    const tabs = await open(site, page, c.id, 'meetings')
    console.log(role, 'tabs:', tabs.join(' | '))
    expect(tabs.includes('Meeting Activity'), `${role}: Meeting Activity tab`)
    expect(tabs.includes('History') === (role === 'admin'), `${role}: History tab ${role === 'admin' ? 'shown' : 'hidden'}`)
    console.log('     rows:', await page.locator('[data-testid=meeting-activity-row]').count(), '| figures:', (await page.locator('[data-testid^=meeting-figure-]').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ')).join(' / '))
    await shot(page, `${site.name}-${role}-meetings`)
    await open(site, page, c.id, 'history')
    expect((await page.locator('[data-testid=ownership-history]').count()) === (role === 'admin' ? 1 : 0), `${role}: ?tab=history ${role === 'admin' ? 'opens History' : 'does not open History'}`)
    await shot(page, `${site.name}-${role}-history`)
    if (role === 'rm') {
      await open(site, page, c.id, 'meetings')
      const link = page.locator('[data-testid=meeting-activity-row] a').first()
      if (await link.count()) { await link.click(); await page.waitForTimeout(1500); console.log('     date link ->', page.url().replace(site.base, '')); await shot(page, `${site.name}-rm-datelink`) }
    } else {
      for (const [key, x] of Object.entries(site.extra)) {
        if (!x) { console.log('     no record for', key); continue }
        const t = await open(site, page, x.id, 'history')
        expect(t.includes('Meeting Activity') === (x.stage !== 'Pool'), `${key} ${x.id} (${x.stage}): Meeting Activity ${x.stage === 'Pool' ? 'hidden' : 'shown'}`)
        console.log('     ' + (await page.locator('[data-testid=history-origin]').innerText()).replace(/\s+/g, ' '), '| entries', await page.locator('[data-testid=history-entry]').count())
        await shot(page, `${site.name}-admin-history-${key}`)
      }
    }
    await page.context().close()
  }
}
console.log('\nconsole errors:', problems.length ? '\n  ' + [...new Set(problems)].slice(0, 15).join('\n  ') : 'none')
await browser.close()
