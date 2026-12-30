// node scripts/look-users.mjs [base] - screenshots of the User Management screens (Admin) into .tmp/look, with console errors.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 180000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 180000 })
await page.fill('input[autocomplete=username]', process.argv[3] || 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 180000 })
const shot = async (name) => { await page.waitForTimeout(1200); await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: false }); console.log('saved', name) }
await page.goto(BASE + '/#/users'); await shot('1-users')
for (const tab of ['Hierarchy', 'Branches', 'Sub-type defaults']) {
  const t = page.getByRole('button', { name: tab, exact: true }).or(page.getByRole('tab', { name: tab, exact: true })).first()
  if (await t.count()) { await t.click(); await shot('2-' + tab.replace(/\W+/g, '-').toLowerCase()) } else console.log('no tab', tab)
}
await page.goto(BASE + '/#/users'); await page.waitForTimeout(1000)
const row = page.locator('tbody tr').nth(6); if (await row.count()) { await row.click(); await shot('3-user-page') }
const edit = page.getByRole('button', { name: 'Edit', exact: true }).first(); if (await edit.count()) { await edit.click(); await shot('4-edit-form') }
console.log('console errors:', errors.length ? '\n  ' + [...new Set(errors)].slice(0, 10).join('\n  ') : 'none')
await browser.close()
