// node scripts/look-pager.mjs [base] - record page: no group members; Prev / Next pager from the list.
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
await page.locator('tbody tr').first().click(); await page.waitForTimeout(4000)
const name = async () => (await page.locator('header, [class*=PageHeader]').first().innerText().catch(() => '')).split('\n').slice(-6).join(' | ')
const url1 = page.url()
console.log('record 1:', url1.split('#')[1])
console.log('group card:', await page.getByText('No group members.').count(), '| person tabs:', await page.getByText('Group Member-1').count(), '| relationship field:', await page.getByText('Relationship with Primary').count())
console.log('pager:', await page.locator('[data-testid=record-pager]').count(), '| count:', await page.locator('[data-testid=record-pager-count]').innerText().catch(() => '-'), '| next:', await page.locator('[data-testid=record-next]').innerText().catch(() => '-'))
await page.screenshot({ path: path.join(OUT, 'pager-1.png') })
await page.locator('nav.dms-toolbar-scroll button', { hasText: 'Notes' }).first().click(); await page.waitForTimeout(800)
await page.locator('[data-testid=record-next]').click(); await page.waitForTimeout(2500)
console.log('after Next:', page.url().split('#')[1], '| count:', await page.locator('[data-testid=record-pager-count]').innerText().catch(() => '-'))
await page.keyboard.press('Alt+ArrowLeft'); await page.waitForTimeout(2500)
console.log('after Alt+Left:', page.url().split('#')[1], '| back to first:', page.url().split('?')[0] === url1.split('?')[0])
await page.locator('nav.dms-toolbar-scroll button', { hasText: 'Portfolio' }).first().click().catch(() => {}); await page.waitForTimeout(2500); await page.mouse.wheel(0, 1400); await page.waitForTimeout(600); await page.screenshot({ path: path.join(OUT, 'pager-corner.png') })
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
