// Seed step: fills the record-level "Profile" (profiles, baProfile, rating) with plausible, consistent values.
// Uses its own randomness keyed by the record id, so it never shifts the generators' random sequence.
import { CLIENT_SEGMENTS, BA_PROFILES, PITCH_GAPS, REQUESTED_ACTIONS, INSURANCE_TYPES, REGISTERED_BROKERS, profilePayload } from '../../packages/core-ui/src/clients/baProfile.js'

// size bands 0..4, the same five steps as the Business Entity card's two ranges
const COUNT_LABELS = ['0–50', '51–200', '201–500', '501–1,000', 'Above 1,000']
const AUM_LABELS = ['Below ₹1 Cr', '₹1–5 Cr', '₹5–25 Cr', '₹25–100 Cr', 'Above ₹100 Cr']
const COUNTS = [[12, 50], [51, 200], [201, 500], [501, 1000], [1001, 1800]]
const AUM_CR = [[0.2, 0.9], [1, 5], [5, 25], [25, 100], [100, 220]]
const PLATFORMS = ['NJ Wealth', 'Prudent', 'Asset Plus', 'Funds India', 'Z-Fund', 'Nuvama']
const STOCK_BROKERS = ['IIFL', 'SMC', 'Motilal Oswal', 'Angel One', 'Sharekhan']

function rng(key) {
  let a = 2166136261
  for (const ch of String(key)) { a ^= ch.charCodeAt(0); a = Math.imul(a, 16777619) }
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const int = (x, y) => x + Math.floor(next() * (y - x + 1))
  const chance = (p) => next() < p
  const pick = (l) => l[Math.floor(next() * l.length)]
  const weighted = (l) => { let t = next() * l.reduce((s, [, w]) => s + w, 0); for (const [v, w] of l) if ((t -= w) < 0) return v; return l[0][0] }
  const some = (l, n) => { const left = [...l]; const out = new Set(); while (out.size < n && left.length) out.add(left.splice(int(0, left.length - 1), 1)[0]); return l.filter((x) => out.has(x)) }
  return { next, int, chance, pick, weighted, some }
}
const yesNo = (R, p) => (R.chance(p) ? 'Yes' : 'No')
const money = (cr) => (cr < 1 ? `₹${Math.round(cr * 10) * 10} Lakh` : `₹${cr < 10 ? Math.round(cr * 2) / 2 : Math.round(cr / 5) * 5} Cr`)

function build(c, R) {
  const extra = c.members[0].extra || {}
  const hasArn = !!extra.arn
  const arnStatus = hasArn ? 'Yes' : R.weighted([['No', 65], ['In Process (NISM)', 35]])
  const main = hasArn
    ? 'Mutual Fund Distributor'
    : R.weighted([['Insurance Distributor', 24], ['Chartered Accountant', 14], ['Tax Consultant', 10], ['Loan Distributor', 10], ['Post Office Distributor', 8], ['Service in Financial Industry', 9], ['Service in Other Industry', 7], ['Homemaker', 6], ['Retired', 5], ['Stock Broker (Sub-Broker)', 4], ['Company Secretary', 1], ['Advocate', 1], ['Student', 1]])
  const tags = new Set([main])
  if (hasArn && R.chance(0.45)) tags.add(R.weighted([['Insurance Distributor', 45], ['Chartered Accountant', 18], ['Tax Consultant', 12], ['Stock Broker (Sub-Broker)', 12], ['Post Office Distributor', 8], ['Loan Distributor', 5]]))
  const profiles = BA_PROFILES.filter((p) => tags.has(p))
  const fresher = main === 'Student' || (!hasArn && R.chance(0.15))
  const practiceType = fresher ? 'Fresher / Starting New'
    : main.startsWith('Service') ? 'Working Professional'
      : ['Homemaker', 'Retired'].includes(main) ? 'Part-time / Side Business'
        : R.weighted([['Full-time Advisor', 80], ['Part-time / Side Business', 20]])

  // one size band drives the client count and the AUM; the Business Entity card, where filled, is kept in step
  const fromAum = AUM_LABELS.indexOf(extra.aum_elsewhere_range); const fromCount = COUNT_LABELS.indexOf(extra.client_count_range)
  let band = fromAum >= 0 ? fromAum : fromCount >= 0 ? fromCount : R.weighted([[0, 25], [1, 36], [2, 25], [3, 10], [4, 4]])
  if (fromAum < 0 && fromCount < 0) { if (!hasArn) band = Math.min(band, 1); if (practiceType !== 'Full-time Advisor') band = Math.min(band, 1) }
  if (extra.aum_elsewhere_range) extra.aum_elsewhere_range = AUM_LABELS[band]
  if (extra.client_count_range) extra.client_count_range = COUNT_LABELS[band]
  const t = R.next() // the same position inside both ranges: more clients, more AUM
  const clientCount = fresher ? R.int(0, 10) : Math.round(COUNTS[band][0] + t * (COUNTS[band][1] - COUNTS[band][0]))
  const practiceAum = fresher ? '' : money(AUM_CR[band][0] + t * (AUM_CR[band][1] - AUM_CR[band][0]))
  const years = R.int(band + 1, band * 3 + 5)
  const yearsExp = fresher ? (hasArn ? `${R.int(3, 11)} Months` : 'Not BA') : `${years} Year${years > 1 ? 's' : ''}`

  const stock = tags.has('Stock Broker (Sub-Broker)'); const insurer = tags.has('Insurance Distributor'); const postal = tags.has('Post Office Distributor')
  const segments = new Set(fresher ? [] : ['Retail'])
  if (!fresher && band >= 2) segments.add('HNI / Ultra HNI')
  if (band >= 2 && R.chance(0.3)) segments.add('NRI')
  if (band >= 3 && R.chance(0.6)) segments.add('Corporate / Trusts')
  if (postal && R.chance(0.6)) segments.add('Govt Employees')
  const mfClient = hasArn ? 'Yes' : 'No'
  const corporateFd = R.weighted([['Yes', 30], ['No', 62], ['Direct Only', 8]])
  const bankFdClient = yesNo(R, 0.3)
  const bonds54Ec = yesNo(R, band >= 2 ? 0.4 : 0.08)
  const brokers = new Set()
  if (hasArn) brokers.add(R.pick(PLATFORMS))
  if (hasArn && R.chance(0.25)) brokers.add(R.pick(PLATFORMS))
  if (stock) brokers.add(R.pick(STOCK_BROKERS))

  const gaps = ['Fixed Income (FI)', 'NCDs', 'RBI Bonds', 'Gift City / SIF']
  if (corporateFd === 'No') gaps.push('Corporate FD')
  if (bonds54Ec === 'No') gaps.push('54 EC Bonds')
  if (bankFdClient === 'No') gaps.push('Bank FD')
  if (mfClient === 'No') gaps.push('Mutual Funds')
  const pitchGaps = R.some(PITCH_GAPS.filter((g) => gaps.includes(g)), R.int(1, 3))
  const actions = ['Personalized Flyers', 'Online Portal / NSE Access', 'Product / NISM Training', 'Physical / Offline Meet', ...(brokers.size ? ['Brokerage / Commission Chart', 'Change of Broker (COB)'] : [])]
  const wanted = new Set(R.some(actions, R.int(0, 2)))
  if (arnStatus === 'In Process (NISM)') wanted.add('Product / NISM Training')
  const brokerPainPoint = brokers.size ? R.weighted([['None', 40], ['Poor Service / Support', 20], ['Low Commission', 18], ['No Fixed Income Desk', 10], ['No Online Portal', 6], ['Limited AMCs', 6]]) : 'None'
  if (brokerPainPoint === 'No Fixed Income Desk' && !pitchGaps.includes('Fixed Income (FI)')) pitchGaps.unshift('Fixed Income (FI)')

  const scale = fresher ? 'Starting out, no book yet.' : `Around ${clientCount} clients, about ${practiceAum} AUM.`
  const remarks = R.chance(0.55) ? `${scale} ${R.pick(['Interested in', 'Asked about', 'Open to adding'])} ${pitchGaps[0]}.${brokerPainPoint === 'None' ? '' : ` Current broker issue: ${brokerPainPoint.toLowerCase()}.`}${arnStatus === 'In Process (NISM)' ? ' NISM exam pending.' : ''}` : ''

  return {
    profiles,
    rating: fresher ? R.weighted([[2, 40], [3, 45], [1, 15]]) : R.weighted(band >= 2 ? [[5, 35], [4.5, 25], [4, 30], [3, 10]] : [[5, 5], [4.5, 10], [4, 35], [3, 35], [2, 12], [1, 3]]),
    baProfile: {
      yearsExp, practiceType, practiceAum, clientCount, clientSegments: CLIENT_SEGMENTS.filter((s) => segments.has(s)),
      arnStatus, mfClient, directMf: yesNo(R, 0.1),
      mfPersonal: hasArn ? R.weighted([['ARN', 70], ['Direct', 15], ['None', 10], ['Family ARN', 5]]) : R.weighted([['None', 45], ['Direct', 25], ['Broker', 20], ['Family ARN', 10]]),
      corporateFd, directFd: yesNo(R, 0.15), bankFdClient, bankFdPersonal: yesNo(R, 0.55), bonds54Ec,
      broking: stock ? 'Yes' : yesNo(R, 0.06), postOffice: postal ? 'Yes' : yesNo(R, 0.08),
      insuranceTypes: insurer ? R.some(INSURANCE_TYPES, R.int(1, 3)) : R.chance(0.15) ? ['LI'] : [],
      brokers: REGISTERED_BROKERS.filter((b) => brokers.has(b)), pitchGaps, requestedActions: REQUESTED_ACTIONS.filter((a) => wanted.has(a)),
      brokerPainPoint, remarks,
    },
  }
}

/**
 * Fill the profile on `share` of the given records. `carry` (BA seed): records that registered from a Lead keep the
 * profile that Lead already had, as the live handover does.
 */
export function fillProfiles(records, share, carry = null) {
  const leadOf = new Map()
  if (carry) {
    const byId = new Map(carry.from.map((c) => [c.id, c]))
    for (const o of carry.origin) { const lead = byId.get(o.fromRecordId); if (lead?.baProfile) leadOf.set(o.cid, lead) }
  }
  for (const c of records) {
    const lead = leadOf.get(c.id)
    if (lead) {
      Object.assign(c, profilePayload(lead))
      if (c.members[0].extra?.arn && c.baProfile.arnStatus !== 'Yes') { // registered with an ARN since
        Object.assign(c.baProfile, { arnStatus: 'Yes', mfClient: 'Yes', remarks: '' })
        c.profiles = BA_PROFILES.filter((p) => p === 'Mutual Fund Distributor' || c.profiles?.includes(p))
      }
      continue
    }
    const R = rng('profile|' + c.id)
    if (R.chance(share)) Object.assign(c, build(c, R))
  }
}
