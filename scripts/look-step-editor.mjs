// node scripts/look-step-editor.mjs [base] [trackId] - the simplified step editor (Add step on a Draft track), into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5176'
const TRACK = process.argv[3] || 'TR-000033'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/lnd/tracks?track=' + TRACK); await page.waitForTimeout(8000)
await page.locator('[data-testid=step-add]').click(); await page.waitForTimeout(1500)
const dlg = page.locator('[role=dialog]').last()
await dlg.screenshot({ path: path.join(OUT, 'step-editor-doc.png') })
const pick = async (k) => { await page.locator('[data-testid=step-kind] button, [data-testid=step-kind]').first().click(); await page.waitForTimeout(400); await page.getByRole('option', { name: k, exact: true }).click(); await page.waitForTimeout(500) }
await pick('1-1 Session'); await dlg.screenshot({ path: path.join(OUT, 'step-editor-11.png') })
await pick('External Test')
await page.locator('[data-testid=step-more-toggle]').click(); await page.waitForTimeout(500)
await page.locator('[data-tab=reminder]').click(); await page.waitForTimeout(300)
await dlg.screenshot({ path: path.join(OUT, 'step-editor-ext-open.png') })
console.log('tabs:', (await page.locator('[data-tab]').allInnerTexts()).join(' | '))
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
