// node scripts/look-children.mjs [base] - Data tab dropdowns (styled SelectMenu) and the Children cards with "Add child".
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
await page.goto(BASE + '/#' + (BASE.includes('5176') ? '/investors' : '/prospects')); await page.waitForTimeout(6000)
await page.keyboard.press('Escape'); await page.waitForTimeout(400)
await page.locator('tbody tr').first().click(); await page.waitForTimeout(5000)
await page.getByText('Data', { exact: true }).first().click(); await page.waitForTimeout(2500)
const field = (root, t) => root.locator('label', { hasText: t }).first().locator('xpath=..')
const val = async (root, t) => (await field(root, t).locator('button[role=combobox]').first().innerText()).trim()
async function pick(root, t, v) {
  await field(root, t).locator('button[role=combobox]').first().click(); await page.waitForTimeout(250)
  await page.locator('[role=listbox] [role=option]').filter({ hasText: new RegExp('^\\s*' + v + '\\s*$') }).first().click(); await page.waitForTimeout(250)
}
// parents: Retired -> Government -> pension shows
await page.getByText('Parents', { exact: true }).first().click(); await page.waitForTimeout(500)
const sec = page.locator('[data-section=parents]')
await pick(sec, 'Father - Working?', 'Retired')
await pick(sec, 'Father - Government', 'Government')
console.log('father sector =', await val(sec, 'Father - Government'), '| pension shown', (await sec.locator('label', { hasText: 'Father - Gets a pension' }).count()) > 0)
// children cards
await page.getByText('Children', { exact: true }).first().click(); await page.waitForTimeout(500)
const ch = page.locator('[data-section=children]')
const cards = () => ch.locator('[data-testid^=child-card-]').count()
console.log('cards at start', await cards())
await ch.locator('[data-testid=child-add]').click(); await page.waitForTimeout(200)
await ch.locator('[data-testid=child-add]').click(); await page.waitForTimeout(200)
await ch.locator('[data-testid=child-add]').click(); await page.waitForTimeout(200)
const n = await cards(); console.log('after 3 adds', n)
const last = ch.locator(`[data-testid=child-card-${n}]`)
await field(last, 'Name').locator('input').fill('Test Child Z')
await pick(last, 'Working?', 'Student')
await pick(last, 'Education', 'School')
console.log('last card title', (await last.locator('span.font-medium').first().innerText()).trim(), '| education', await val(last, 'Education'))
await last.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(OUT, 'children-cards.png') })
await field(last, 'Working?').locator('button[role=combobox]').click(); await page.waitForTimeout(300)
await page.screenshot({ path: path.join(OUT, 'select-open2.png') }); await page.keyboard.press('Escape')
// remove the card before it: the last child shifts up
await ch.locator(`[data-testid=child-remove-${n - 1}]`).click(); await page.waitForTimeout(200)
console.log('after remove', await cards(), '| card', n - 1, 'title', (await ch.locator(`[data-testid=child-card-${n - 1}] span.font-medium`).first().innerText()).trim())
await page.getByRole('button', { name: 'Discard' }).click(); await page.waitForTimeout(300)
console.log('after discard', await cards())
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
