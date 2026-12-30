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
const lab = (t) => page.locator('label', { hasText: t }).first()
const selOf = (t) => ({ selectOption: async (v) => { await lab(t).locator('xpath=..').locator('button[role=combobox]').first().click(); await page.waitForTimeout(200); await page.locator('[role=listbox] [role=option]', { hasText: v }).first().click() } })
await page.getByText('Parents', { exact: true }).first().click(); await page.waitForTimeout(500)
const vis = async (t) => (await page.locator('label', { hasText: t }).count()) > 0
console.log('before: sector', await vis('Father - Government'), 'pension', await vis('Father - Gets a pension'))
await selOf('Father - Working?').selectOption('Retired'); await page.waitForTimeout(300)
console.log('retired: sector', await vis('Father - Government'), 'designation', await vis('Father - Designation'))
await selOf('Father - Government').selectOption('Government'); await page.waitForTimeout(300)
console.log('govt: pension', await vis('Father - Gets a pension'))
await lab('Father - Working?').locator('xpath=..').locator('button[role=combobox]').first().click(); await page.waitForTimeout(300)
await page.screenshot({ path: path.join(OUT, 'select-open.png') }); await page.keyboard.press('Escape')
await selOf('Father - Working?').selectOption('Working'); await page.waitForTimeout(300)
console.log('working: designation', await vis('Father - Designation'), 'pension', await vis('Father - Gets a pension'))
await page.locator('label', { hasText: 'Father - Designation' }).first().scrollIntoViewIfNeeded()
await page.screenshot({ path: path.join(OUT, 'person-p-father-working.png') })
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()