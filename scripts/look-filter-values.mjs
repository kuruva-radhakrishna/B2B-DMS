// 30 Dec 2026: the list Filter's value picker offers the values in that column; the Data tab follows B2C (groups,
// Professional by work type, Children rows, Money summary, product chips). node scripts/look-filter-values.mjs [base]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../services/lib/common.mjs'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errs = []; page.on('pageerror', (e) => errs.push(e.message.slice(0, 300)))
const BASE = process.argv[2] || 'http://127.0.0.1:5176'
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 300000 })

// ---- filter value picker
await page.goto(BASE + '/#/investors'); await page.waitForTimeout(2500)
await page.getByRole('button', { name: 'Filter', exact: true }).first().click()
for (const field of [process.env.FIELD || 'Product Interest']) {
  await page.getByRole('button', { name: 'Add Filter' }).click(); await page.waitForTimeout(300)
  await page.keyboard.type(field.slice(0, 5)); await page.waitForTimeout(300)
  const opt = page.getByRole('option').filter({ hasText: field }).first()
  if (!(await opt.count())) { console.log(`field "${field}": not in this list`); await page.keyboard.press('Escape'); continue }
  await opt.click(); await page.waitForTimeout(400)
}
const rows = page.locator('div.mb-3.flex.items-center.justify-between')
console.log('filter rows:', await rows.count())
for (let i = 0; i < await rows.count(); i++) {
  const r = rows.nth(i); const btns = r.locator('button')
  console.log(`row ${i}: ` + (await r.innerText()).replace(/\s+/g, ' ').slice(0, 120))
}
// open the last value control of the first row (Products: In by default) and list the offered values
const first = rows.nth(0)
await first.locator('button').nth(2).click(); await page.waitForTimeout(500)
const vals = await page.getByRole('option').allInnerTexts()
console.log('values offered (row 0):', vals.length, vals.slice(0, 20).join(' | '))
if (vals.length) { await page.getByRole('option').nth(0).click(); await page.waitForTimeout(300) }
await page.keyboard.press('Escape'); await page.waitForTimeout(300)
await page.screenshot({ path: path.join(OUT, 'filter-values.png') })
console.log('list after filter: ' + (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 160))
await page.keyboard.press('Escape')

// ---- Data tab
await page.goto(BASE + '/#/record/BA071308?tab=data'); await page.waitForTimeout(3000)
const heads = await page.locator('[data-group-head]').allInnerTexts()
console.log('group heads:', heads.map((h) => h.replace(/\s+/g, ' ')).join(' / '))
const secs = await page.locator('section[data-section]').evaluateAll((els) => els.map((e) => e.dataset.section))
console.log('sections:', secs.join(', '))
await page.screenshot({ path: path.join(OUT, 'data-tab-top.png') })
for (const s of ['product', 'professional', 'children', 'money_summary']) {
  const el = page.locator(`section[data-section="${s}"]`); if (!(await el.count())) { console.log(s, 'MISSING'); continue }
  await el.scrollIntoViewIfNeeded(); const hdr = el.locator('button').first()
  if ((await el.innerText()).length < 60) await hdr.click()
  await page.waitForTimeout(300)
  if (s === 'professional') { // pick a work type: its own fields appear
    const trig = el.locator('button[aria-haspopup], [role=combobox]').first()
    if (await trig.count()) { await trig.click(); await page.waitForTimeout(300); console.log('work types: ' + (await page.getByRole('option').allInnerTexts()).join(' | ')); await page.getByRole('option', { name: 'Salaried (Job)' }).click(); await page.waitForTimeout(300) }
  }
  console.log(`--- ${s}: ` + (await el.innerText()).replace(/\s+/g, ' ').slice(0, 260))
  await el.screenshot({ path: path.join(OUT, `data-${s}.png`) })
}
console.log(errs.length ? 'PAGE ERRORS:\n' + errs.join('\n') : 'no page errors')
await browser.close()
