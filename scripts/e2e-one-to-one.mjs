// node scripts/e2e-one-to-one.mjs [base] - 1-1 Session step end to end, through the real UI:
// Admin builds + publishes a track with one 1-1 Session step, enrols an eligible Prospect, checks the WhatsApp message
// and the RM's task; then the RM (signed in separately) completes the task; Admin checks the step + enrolment completed,
// then archives the test track. Screenshots go to .tmp/look/e2e11-*.png
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`) }
const errors = []
async function session(user) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${user}: ${e}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${user}: ${m.text().slice(0, 200)}`) })
  await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
  await page.fill('input[autocomplete=username]', user); await page.click('button[type=submit]')
  await page.waitForSelector('nav a', { timeout: 300000 }); return { ctx, page }
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `e2e11-${name}.png`) })
const pickOption = async (page, trigger, name) => { await trigger.click(); await page.waitForTimeout(400); await page.getByRole('option', { name, exact: true }).click(); await page.waitForTimeout(400) }

// ---------------- 1. Admin builds and publishes the track
const A = await session('MHF500001'); let p = A.page
const title = `E2E 1-1 test ${new Date().toTimeString().slice(0, 5)}`
await p.goto(BASE + '/#/lnd/tracks'); await p.waitForTimeout(6000)
await p.locator('[data-testid=track-create]').click(); await p.waitForTimeout(800)
await p.locator('[data-testid=track-title] input, input[data-testid=track-title]').first().fill(title)
await p.locator('[data-testid=track-save]').click(); await p.waitForTimeout(1500)
const se = p.locator('[role=dialog]').last()
await pickOption(p, p.locator('[data-testid=step-kind] button, [data-testid=step-kind]').first(), '1-1 Session')
await p.locator('[data-testid=step-title] input, input[data-testid=step-title]').first().fill('Portfolio review with your RM')
await p.locator('[data-testid=step-description] textarea, textarea[data-testid=step-description]').first().fill('We look at your current client book together.')
const preview = await p.locator('[data-testid=step-preview]').innerText()
check('Step editor preview says the RM will call', /will call you to fix a time for a one-on-one session/.test(preview))
await shot(p, '1-step-editor')
await p.locator('[data-testid=step-save]').click(); await p.waitForTimeout(1200)
check('Track has the 1-1 step', (await p.locator('[data-testid=step-row]').count()) === 1, (await p.locator('[data-testid=step-row]').first().innerText()).replace(/\s+/g, ' ').slice(0, 140))
const blocks = await p.locator('[data-testid=publish-blocks]').count()
check('No publish blocks', blocks === 0, blocks ? await p.locator('[data-testid=publish-blocks]').innerText() : '')
await p.locator('[data-testid=track-publish]').click(); await p.waitForTimeout(600)
await p.locator('[data-testid=publish-confirm]').click(); await p.waitForTimeout(1500)
check('Track published', /Published/.test(await p.locator('[data-testid=track-page]').innerText()))

// ---------------- 2. Enrol one eligible Prospect
await p.locator('[data-testid=track-enrol]').click(); await p.waitForTimeout(1500)
const rows = p.locator('[data-testid=enrol-row]')
const n = await rows.count(); let person = null; let owner = null
for (let i = 0; i < n; i++) {
  const cells = await rows.nth(i).locator('td').allInnerTexts()
  if (cells[4]?.trim() === 'Yes') { await rows.nth(i).locator('input[type=checkbox]').check(); person = cells[1].trim(); owner = cells[3].trim(); break }
}
check('Found an eligible Prospect', !!person, `${person} (owner ${owner})`)
const first = await p.locator('[data-testid=enrol-dialog]').innerText()
check('Enrol dialog summary names the 1-1 step, no buttons, no reminder', /Step 1: Portfolio review with your RM/.test(first) && !/Buttons:/.test(first) && !/reminder follows/.test(first), (first.match(/First message:.*/) || [''])[0])
await p.locator('[data-testid=enrol-go]').click(); await p.waitForTimeout(3000)
await p.keyboard.press('Escape'); await p.waitForTimeout(800)

// ---------------- 3. Admin checks the enrolment: message sent, note shown, step open
await p.goto(BASE + '/#/lnd/tracks'); await p.waitForTimeout(3000)
await p.locator('[data-testid=track-row]', { hasText: title }).first().click(); await p.waitForTimeout(2000)
const trackId = ((await p.getByText('Open the list').getAttribute('href')) || '').split('track=')[1]
console.log('      track', trackId)
await p.goto(BASE + '/#/lnd/enrolments?track=' + trackId); await p.waitForTimeout(3000)
await p.locator('tbody tr', { hasText: person }).first().click(); await p.waitForTimeout(2500)
let detail = await p.locator('[data-testid=enrol-detail]').innerText()
check('WhatsApp message sent to the BA', /will call you to fix a time for a one-on-one session/.test(detail))
check('Enrolment page shows the 1-1 note', (await p.locator('[data-testid=enrol-11-note]').count()) === 1)
check('Step is Sent (not completed)', /\bSent\b/.test(detail) && !/Completed/.test(await p.locator('[data-testid=enrol-status]').innerText()), (await p.locator('[data-testid=enrol-status]').innerText()).trim())
await shot(p, '2-enrolment-sent')

// the RM's task, and the RM's user ID (from the Prospects list owner cell)
await p.goto(BASE + '/#/tasks'); await p.waitForTimeout(3000)
const taskRow = p.locator('tbody tr', { hasText: `1-1 session: meet ${person}` })
check('RM task created', (await taskRow.count()) >= 1, (await taskRow.first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160))
const rmId = ((await taskRow.first().innerText().catch(() => '')).match(/MHF\d{6}/) || [])[0] // the assignee column
check('Found the RM user ID', !!rmId, rmId)

// ---------------- 4. The RM completes the task
const R = await session(rmId); const rp = R.page
await rp.goto(BASE + '/#/tasks'); await rp.waitForTimeout(4000)
// several runs may have left tasks for the same person: open the one for THIS track
const mine = rp.locator('tbody tr', { hasText: `1-1 session: meet ${person}` }); let tm = null
for (let k = 0; k < await mine.count(); k++) {
  await mine.nth(k).click(); await rp.waitForTimeout(1000)
  const d = rp.locator('[role=dialog]').last()
  if ((await d.innerText()).includes(title) || (await d.locator('textarea').first().inputValue()).includes(title)) { tm = d; break }
  await rp.keyboard.press('Escape'); await rp.waitForTimeout(500)
}
check('RM sees the task for this track', !!tm)
check('Task description tells the RM what to do', /Mark this task Completed once the session is held/.test(await tm.locator('textarea').first().inputValue()))
const statusField = tm.locator('div', { has: rp.locator('label', { hasText: /^Status/ }) }).locator('button').last()
await pickOption(rp, statusField, 'Completed')
await tm.locator('textarea').last().fill('Held the 1-1 session on Zoom, reviewed the client book.')
await shot(rp, '3-rm-task')
await tm.getByRole('button', { name: 'Update' }).click(); await rp.waitForTimeout(5000)
check('RM task saved without error', !(await rp.locator('[role=dialog] .text-ink-red-7').count()))
await R.ctx.close()

// ---------------- 5. Admin sees the step and the enrolment completed
await p.waitForTimeout(3000); await p.reload(); await p.waitForSelector('nav a', { timeout: 300000 }); await p.waitForTimeout(12000)
await p.goto(BASE + '/#/lnd/enrolments?track=' + trackId); await p.waitForTimeout(4000)
await p.locator('tbody tr', { hasText: person }).first().click(); await p.waitForTimeout(2500)
await p.locator('summary', { hasText: 'Log (' }).click(); await p.waitForTimeout(400)
detail = await p.locator('[data-testid=enrol-detail]').innerText()
const status = (await p.locator('[data-testid=enrol-status]').innerText()).trim()
check('Enrolment Completed', /Completed/.test(status), status)
check('Activity log records the session held by the RM', /1-1 session held by/.test(detail))
check('Completion message sent to the BA', /Congratulations, /.test(detail))
await shot(p, '4-enrolment-done')

// ---------------- 6. Tidy up: archive the test track
await p.goto(BASE + '/#/lnd/tracks?track=' + trackId); await p.waitForTimeout(3000)
await p.getByRole('button', { name: 'Archive' }).click(); await p.waitForTimeout(1500)
check('Test track archived', /Archived/.test(await p.locator('[data-testid=track-page]').innerText()))

// leftovers of earlier runs: end their open enrolments ("Track retired"), then archive
for (const old of process.argv.slice(3)) {
  await p.goto(BASE + '/#/lnd/enrolments?track=' + old); await p.waitForTimeout(3500)
  const open = p.locator('tbody tr', { hasText: /Active|Waiting for help|Paused/ })
  for (let guard = 0; guard < 5 && await open.count(); guard++) {
    await open.first().click(); await p.waitForTimeout(1500)
    await p.locator('[data-testid=enrol-end]').click(); await p.waitForTimeout(600)
    await pickOption(p, p.locator('[data-testid=end-reason] button, [data-testid=end-reason]').first(), 'Track retired')
    await p.locator('[data-testid=end-confirm]').click(); await p.waitForTimeout(1500)
    await p.goto(BASE + '/#/lnd/enrolments?track=' + old); await p.waitForTimeout(3000)
  }
  await p.goto(BASE + '/#/lnd/tracks?track=' + old); await p.waitForTimeout(3000)
  const b = p.getByRole('button', { name: 'Archive' }); if (await b.count()) { await b.click(); await p.waitForTimeout(1200) }
  check(`Leftover ${old} ended and archived`, /Archived/.test(await p.locator('[data-testid=track-page]').innerText()))
}
await p.waitForTimeout(3000)
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed`)
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
