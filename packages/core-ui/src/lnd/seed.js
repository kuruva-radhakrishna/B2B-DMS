// Starting L&D tracks for a website's store (fictional), so the L&D pages are not empty. Their content is seeded on the
// Content Hub with fixed ids (services/content/seed.mjs, LND_DOCS / LND_QUIZZES; 28 Dec 2026: no L&D Library).
// Enrolments and subscriptions are NOT seeded here: they belong to real people, so the seed generator creates them
// (scripts/seedgen) once the L&D users exist. Owners are L&D Lead users when present, else Admin.
import { DAY } from './rules.js'

export function seedLndTracks(site, users = []) {
  const owner = (users.find((u) => u.role === 'LNDL') || users.find((u) => u.role === 'LND') || users.find((u) => u.role === 'Admin') || {}).id || null
  const t = Date.now()
  // a step as the track editor saves it (product owner 29 Dec 2026): content, words, timing, buttons, reminder
  const step = (n, o) => ({ id: `STP-S${site[0]}${n}-${o.k}`, order: o.k, title: o.title, description: o.about || '', kind: o.kind, itemId: o.item || null, itemVersion: o.item ? 1 : null, url: o.url || '', meetId: o.meet || '', delayDays: o.delay || 0,
    buttons: { more: o.kind !== '1-Many Session', help: true }, reminder: { on: true, days: o.remind || (['Quiz', 'Mock Test'].includes(o.kind) ? 3 : 2), text: o.prompt || '', repeatDays: 2, max: 2 }, moreTimeDays: 2,
    passScore: o.pass ?? null, attempts: o.kind === 'External Test' ? 3 : null, ifNotPassed: o.pass != null ? 'Retake' : null, noShowLimit: o.kind === '1-Many Session' ? 2 : null })
  const track = (n, f) => {
    const steps = f.steps.map((s, i) => step(n, { ...s, k: i + 1 }))
    const published = f.status !== 'Draft'
    return { id: `TR-${String(n).padStart(6, '0')}`, title: f.title, site, category: f.category, products: f.products || [], language: 'English', description: f.description, owner, whoMayEnrol: 'lnd-owners', completionMarker: f.marker || '',
      status: f.status || 'Published', version: published ? 1 : 0, steps, versions: published ? [{ v: 1, at: t - 30 * DAY, by: owner, steps: steps.map((s) => ({ ...s })) }] : [], editing: false, createdAt: t - 35 * DAY, createdBy: owner, history: [{ at: t - 35 * DAY, by: owner, what: 'Created as a Draft' }] }
  }
  if (site === 'Registered') return [
    track(31, { title: 'NISM V-A Mutual Fund Distributor Prep', category: 'Exam Prep', description: 'A guided five-step prep for the NISM Series V-A exam.', marker: 'NISM V-A prep completed', steps: [
      { kind: 'Document', title: 'Chapter 1: Mutual Fund Basics', about: 'What a mutual fund is, how NAV works and the main types of schemes.', item: 'DOC-L01', delay: 0 },
      { kind: 'Quiz', title: 'Milestone Quiz 1 (Ch 1-2)', about: '15 questions on chapters 1 and 2. It takes about 15 minutes.', item: 'QZ-L01', delay: 3, pass: 70 },
      { kind: 'Mock Test', title: 'Full Mock Test', about: 'A full-length practice paper, timed like the real exam.', item: 'QZ-L02', delay: 5, pass: 60 },
      { kind: 'External Test', title: 'NISM practice test', about: "The free practice test on the exam provider's website.", url: 'https://practice.nism-prep.example/series-v-a', delay: 2, pass: 60 },
      { kind: 'Link', title: 'Book your NISM V-A exam', about: 'How to pick a test centre and date, and pay the exam fee.', item: 'DOC-L03', delay: 2, prompt: 'Have you booked your exam date? Tap "Yes, send next" once you have.' } ] }),
    track(32, { title: 'Portal basics for new BAs', category: 'Portal and Process', description: 'Learn to use the Money Honey platform.', marker: 'Portal basics completed', steps: [
      { kind: 'Document', title: 'Portal user guide', about: 'Logging in, placing orders and finding your reports.', item: 'DOC-L02', delay: 0 },
      { kind: '1-Many Session', title: 'Live portal walk-through', about: 'Our L&D team shows the portal live and answers your questions.', meet: 'SR-PT', delay: 1 } ] }),
    track(33, { title: 'MF SIF for your clients', category: 'Product', products: ['MF SIF'], description: 'Explain SIF to your clients with confidence.', status: 'Draft', steps: [
      { kind: 'Document', title: 'MF SIF explained', about: 'What SIF is, who it suits and how to explain it.', item: 'DOC-L07', delay: 0 } ] }),
  ]
  return [
    track(34, { title: 'Become a Money Honey BA', category: 'Sales Skills', description: 'What the programme is, and what the first weeks look like.', steps: [
      { kind: 'Document', title: 'The programme explained', about: 'What a BA does, how you earn and what support you get.', item: 'DOC-L06', delay: 0 },
      { kind: 'Document', title: 'MF SIF explained', about: 'A product you can offer from day one.', item: 'DOC-L07', delay: 2 },
      { kind: 'Quiz', title: 'Milestone Quiz 1 (Ch 1-2)', item: 'QZ-L01', delay: 3, pass: 70 } ] }),
  ]
}
