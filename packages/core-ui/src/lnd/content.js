// What a track step can point at (product owner, 28 Dec 2026: there is no L&D Library). Documents and links are in the
// Document Repository, tests are in Quiz (both on the Content Hub); this reads them as one kind of "item":
//   { id, kind: 'Document' | 'Link' | 'Test', title, tags (B2B audience), teamAudience, version, status, validTill, … }
import { library, quizzes } from '../content/hub.js'

const fileKind = (d) => (d.url ? 'Link' : 'Document')
const asDoc = (d) => ({ id: d.id, kind: fileKind(d), title: d.url ? d.name : d.name.replace(/\.[^.]+$/, ''), fileName: d.name, mime: d.mime, size: d.size, url: d.url || null, linkOk: d.linkOk, notOpeningSince: d.notOpeningSince || null,
  tags: d.tags || [], teamAudience: d.audience, validTill: d.validTill || null, version: d.version || 1, status: d.archivedAt ? 'Archived' : 'Active' })
const asTest = (q) => ({ id: q.id, kind: 'Test', title: q.title, passScore: q.passScore ?? null, attempts: q.attemptsAllowed || null, timeLimit: q.timeLimit || null, questions: q.questions || null,
  tags: q.tags || [], teamAudience: q.audience, validTill: q.validTill || null, version: q.version || 1, status: q.archivedAt ? 'Archived' : 'Active' })

/** Both lists have arrived from the Content Hub. Until then nothing that needs content is sent. */
export const contentReady = () => library.value.loaded && !library.value.error && quizzes.value.loaded && !quizzes.value.error
const docs = () => [...library.value.docs, ...(library.value.archived || [])]
const tests = () => [...quizzes.value.items, ...(quizzes.value.archived || [])]
export function contentItem(id) {
  if (!id) return null
  const d = docs().find((x) => x.id === id); if (d) return asDoc(d)
  const q = tests().find((x) => x.id === id); return q ? asTest(q) : null
}
export const contentItems = (kind) => (kind === 'Test' ? quizzes.value.items.map(asTest) : library.value.docs.map(asDoc).filter((x) => x.kind === kind))
