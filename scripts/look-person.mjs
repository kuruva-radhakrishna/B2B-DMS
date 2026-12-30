// node scripts/look-person.mjs [base] - the Data tab's person details: work / education for the person and family, risk profile, vehicle type.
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
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
const listPage = BASE.includes('5176') ? '/investors' : '/prospects'
await page.goto(BASE + '/#' + listPage); await page.waitForTimeout(6000)
await page.locator('tbody tr').first().click(); await page.waitForTimeout(5000)
await page.getByText('Data', { exact: true }).first().click(); await page.waitForTimeout(2500)
const tag = BASE.includes('5176') ? 'r' : 'p'
// open each section by its heading and screenshot it
for (const name of ['Professional', 'Spouse', 'Parents', 'Children', 'Behavior', 'Vehicle']) {
  const h = page.getByText(new RegExp(name, 'i')).filter({ visible: true }).first()
  if (!(await h.count())) { console.log(`${name}: heading not found`); continue }
  await h.scrollIntoViewIfNeeded(); await h.click().catch(() => {}); await page.waitForTimeout(600)
  const labels = await page.locator('label').evaluateAll((ls) => ls.map((l) => l.innerText.trim()).filter(Boolean))
  console.log(`${name}: ${labels.filter((l) => /work|govern|pension|education|years|income|risk|horizon|type|designation|industry|employer/i.test(l)).slice(0, 40).join(' | ')}`)
  await page.screenshot({ path: path.join(OUT, `person-${tag}-${name.toLowerCase()}.png`) })
}
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
