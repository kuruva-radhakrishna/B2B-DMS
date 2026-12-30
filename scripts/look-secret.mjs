// node scripts/look-secret.mjs [base] - secret IDs (PAN, ARN...) masked on lists and the record Data tab; phones/emails full on the record.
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
console.log('list rows:\n  ' + (await page.locator('tbody tr').evaluateAll((rows) => rows.slice(0, 3).map((r) => r.innerText.replace(/\s+/g, ' ').slice(0, 170)))).join('\n  '))
await page.locator('tbody tr').first().click(); await page.waitForTimeout(5000)
await page.getByText('Data', { exact: true }).first().click(); await page.waitForTimeout(2500)
const secrets = await page.locator('input[data-secret]').evaluateAll((els) => els.map((e) => `${e.closest('div')?.parentElement?.querySelector('label')?.innerText?.trim() || '?'}=${e.value}`))
console.log('secret fields:', secrets.slice(0, 10).join(' | '))
const phones = await page.locator('td input[maxlength="10"]').evaluateAll((els) => els.map((e) => e.value))
const emails = await page.locator('td input').evaluateAll((els) => els.map((e) => e.value).filter((v) => v.includes('@')))
console.log('record phones:', phones.join(', '), ' emails:', emails.join(', '))
const first = page.locator('input[data-secret]:not([disabled])').first()
if (await first.count()) {
  const before = await first.inputValue(); await first.focus(); const onFocus = await first.inputValue()
  await page.locator('body').click({ position: { x: 5, y: 5 } }); const after = await first.inputValue()
  console.log(`focus test: before="${before}" on focus="${onFocus}" after blur="${after}"`)
}
await page.screenshot({ path: path.join(OUT, 'secret-data-tab.png'), fullPage: false })
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
