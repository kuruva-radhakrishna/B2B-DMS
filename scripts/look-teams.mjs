// node scripts/look-teams.mjs [base] - Users list (team column, team filter) and Hierarchy legend, into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
const info = await page.evaluate(async () => {
  const db = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db')
  const r = await import('/@fs/never') .catch(() => null)
  return db.users.map((u) => `${u.name} | ${u.role} | teamOf=${u.teamOf} | active=${u.active} | disabled=${u.disableLogin}`)
})
console.log(info.join('\n'))
await page.goto(BASE + '/#/users'); await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(OUT, 'users-list.png') })
const opts = await page.locator('select').evaluateAll((ss) => ss.map((s) => [...s.options].map((o) => o.text).join(' / ')).filter((t) => t.includes('All teams')))
console.log('team filter:', opts.join(''))
await page.goto(BASE + '/#/users?tab=hierarchy'); await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(OUT, 'users-tree.png') })
console.log('page errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
