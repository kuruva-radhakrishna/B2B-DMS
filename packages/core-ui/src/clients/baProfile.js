// B2B "Profile" section (restored from the first B2B prototype): profession tags, practice scale, product and channel
// matrix, meeting discovery. Record-level: record.profiles (list), record.baProfile (object), record.rating (stars).
// Plain JS with no imports: the apps and scripts/seedgen both use it.

export const BA_PROFILES = [
  'Chartered Accountant', 'Company Secretary', 'Tax Consultant', 'Advocate', 'Homemaker', 'Insurance Distributor', 'Loan Distributor',
  'Mutual Fund Distributor', 'Post Office Distributor', 'Retired', 'Service in Financial Industry', 'Service in Other Industry',
  'Stock Broker (Sub-Broker)', 'Student',
]
export const RATINGS = [5, 4.5, 4, 3, 2, 1]
export const PRACTICE_TYPES = ['Full-time Advisor', 'Part-time / Side Business', 'Fresher / Starting New', 'Working Professional']
export const CLIENT_SEGMENTS = ['Retail', 'HNI / Ultra HNI', 'NRI', 'Corporate / Trusts', 'Govt Employees']
export const REGISTERED_BROKERS = ['NJ Wealth', 'Prudent', 'IIFL', 'SMC', 'Motilal Oswal', 'Angel One', 'Asset Plus', 'Nuvama', 'Z-Fund', 'Funds India', 'Sharekhan', 'Other']
export const INSURANCE_TYPES = ['LI', 'HI', 'GI']
export const PITCH_GAPS = ['Fixed Income (FI)', 'Corporate FD', 'NCDs', '54 EC Bonds', 'RBI Bonds', 'Bank FD', 'Mutual Funds', 'Gift City / SIF']
export const REQUESTED_ACTIONS = ['Brokerage / Commission Chart', 'Personalized Flyers', 'Online Portal / NSE Access', 'Product / NISM Training', 'Change of Broker (COB)', 'Physical / Offline Meet']
export const PAIN_POINTS = ['None', 'Poor Service / Support', 'Low Commission', 'No Fixed Income Desk', 'No Online Portal', 'Limited AMCs']

/** The single-choice fields of the product and channel matrix: [key, label, choices]. */
export const MATRIX_FIELDS = [
  ['arnStatus', 'ARN / AMFI', ['Yes', 'No', 'In Process (NISM)']],
  ['mfClient', 'Mutual Funds (Client)', ['Yes', 'No']],
  ['directMf', 'Direct MF', ['Yes', 'No']],
  ['mfPersonal', 'MF Personal', ['None', 'Direct', 'ARN', 'Broker', 'Family ARN']],
  ['corporateFd', 'Corporate FD', ['No', 'Yes', 'Direct Only']],
  ['directFd', 'Direct FD', ['No', 'Yes']],
  ['bankFdClient', 'Bank FD (Client)', ['No', 'Yes']],
  ['bankFdPersonal', 'Bank FD (Personal)', ['No', 'Yes']],
  ['bonds54Ec', '54 EC Bonds', ['No', 'Yes']],
  ['broking', 'Broking', ['No', 'Yes']],
  ['postOffice', 'Post Office', ['No', 'Yes']],
]

const LIST_KEYS = { clientSegments: CLIENT_SEGMENTS, insuranceTypes: INSURANCE_TYPES, brokers: REGISTERED_BROKERS, pitchGaps: PITCH_GAPS, requestedActions: REQUESTED_ACTIONS }
const TEXT_KEYS = ['yearsExp', 'practiceType', 'practiceAum', 'clientCount', ...MATRIX_FIELDS.map(([k]) => k), 'brokerPainPoint', 'remarks']
const inOrder = (all, v) => { const s = new Set(v || []); return all.filter((x) => s.has(x)) }

/** An editable copy of a record's profile, in a fixed key and choice order. Fields never filled stay blank. */
export function profileDraft(record) {
  const p = record?.baProfile || {}
  const baProfile = {}
  for (const k of TEXT_KEYS) baProfile[k] = p[k] ?? ''
  for (const [k, all] of Object.entries(LIST_KEYS)) baProfile[k] = inOrder(all, p[k])
  return { profiles: inOrder(BA_PROFILES, record?.profiles), rating: record?.rating || '', baProfile }
}

/** Write an edited draft back onto the record. Returns false when nothing changed. */
export function applyProfile(record, draft) {
  if (JSON.stringify(profileDraft(record)) === JSON.stringify(draft)) return false
  const d = JSON.parse(JSON.stringify(draft))
  record.profiles = d.profiles
  record.rating = d.rating ? Number(d.rating) : null
  record.baProfile = { ...(record.baProfile || {}), ...d.baProfile }
  return true
}

/** The profile as it crosses at registration: only what is filled in. */
export function profilePayload(record) {
  const out = {}
  if (record?.profiles?.length) out.profiles = [...record.profiles]
  if (record?.baProfile) out.baProfile = JSON.parse(JSON.stringify(record.baProfile))
  if (record?.rating) out.rating = record.rating
  return out
}
