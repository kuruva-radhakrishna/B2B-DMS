// node scripts/look-users-save.mjs [base] - one real save through the Edit User form (Branch), checked after a reload, then put back.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 180000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 180000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 180000 })
const branchOf = () => page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db').users.find((u) => u.mhf_id === 'MHF500007')?.branch)
const id = await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db').users.find((u) => u.mhf_id === 'MHF500007').id)
let lastLabel = ''
async function setBranch(to) {
  await page.goto(BASE + `/#/users/${id}`); await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click(); await page.waitForTimeout(800)
  const dlg = page.locator('[role=dialog]')
  const field = dlg.locator('div', { has: page.locator('label', { hasText: /^Branch/ }) }).last()
  const trig = field.locator('button, [role=combobox]').first()
  const was = (await trig.innerText()).trim()
  await trig.click(); await page.waitForTimeout(400)
  await page.getByRole('option', { name: to, exact: true }).first().click(); await page.waitForTimeout(300)
  lastLabel = was
  await dlg.first().getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1000)
  // Requested By popup (BO-UC §5): the change is saved only after it
  const nameBox = page.locator('[data-testid=requested-by-name] input, input[data-testid=requested-by-name]').first()
  if (await nameBox.count()) {
    await nameBox.fill('Test Reviewer')
    await page.locator('[data-testid=requested-by-email] input, input[data-testid=requested-by-email]').first().fill('reviewer@example.com')
    await page.locator('[data-testid=requested-by-save]').click(); await page.waitForTimeout(2500)
  } else console.log('no Requested By popup seen')
  const msg = await dlg.count() ? await dlg.first().innerText().catch(() => '') : ''
  if (msg) console.log('dialog still open:', msg.slice(0, 300).replace(/\s+/g, ' '))
}
const before = await branchOf(); console.log('branch before:', before)
const target = before === 'br_pune' ? 'Delhi' : 'Pune'
await setBranch(target)
await page.reload(); await page.waitForSelector('nav a', { timeout: 180000 }); await page.waitForTimeout(1500)
const after = await branchOf(); console.log('branch after save + reload:', after, after !== before ? 'OK (changed)' : 'NOT SAVED')
await setBranch(lastLabel)
await page.reload(); await page.waitForSelector('nav a', { timeout: 180000 }); await page.waitForTimeout(1500)
console.log('branch put back:', await branchOf())
console.log('page errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
