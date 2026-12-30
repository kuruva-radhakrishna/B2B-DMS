// Data tab layout. Source: DMS_X02 DATA_TAB_LAYOUT / DATA_TAB_FIELDS / DATA_TAB_TABLES, DMS_03 §11-§16.
// Section kinds: 'identity' | 'product' | 'contact' | 'email' | 'address' are core (special rendering);
// 'fields' renders a 3-column grid; 'table' renders repeating rows.
import { GENDERS, LANGUAGES, NATIONALITIES, BLOOD_GROUPS } from './masters'
import { SOCIAL, SOCIAL_FIELDS } from '@mh/core-ui/clients/social.js'

const t = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra })
const bg = (key, label) => t(key, label, 'select', { options: BLOOD_GROUPS })
const dob = (key, label) => t(key, label, 'date', { notFuture: true })

// product owner 29 Dec 2026: work, education and money details for the person and the family
export const WORK_STATUSES = ['Working', 'Not working', 'Retired', 'Homemaker', 'Student']
export const WORK_SECTORS = ['Government', 'Private', 'Self-employed / Business']
export const EDUCATION_LEVELS = ['School', 'Diploma', 'Graduate', 'Post Graduate', 'Doctorate', 'Professional (CA / CS / CFA etc.)', 'Other']
export const CHILD_EDUCATION = ['Not in school yet', 'School', 'College / University', 'Post Graduate', 'Studies completed']
export const INCOME_RANGES = ['Below ₹5 L', '₹5–10 L', '₹10–25 L', '₹25–50 L', '₹50 L–1 Cr', 'Above ₹1 Cr']
export const RISK_PROFILES = ['Conservative', 'Moderate', 'Aggressive']
export const INVESTMENT_HORIZONS = ['Short (below 3 years)', 'Medium (3–7 years)', 'Long (above 7 years)']
export const VEHICLE_TYPES = ['Two-wheeler', 'Four-wheeler', 'Three-wheeler', 'Commercial vehicle', 'Electric two-wheeler', 'Electric four-wheeler', 'Other']
const sel = (key, label, options, extra = {}) => t(key, label, 'select', { options, ...extra })
/** Work fields of one family member (prefix spouse / father / mother / child1 ...): status, then sector, designation and
 *  industry only while working (a retired parent keeps the sector, for the pension); pension only for Government. */
function workFields(pre, who, { pension = false, education = EDUCATION_LEVELS } = {}) {
  const working = (v) => v[`${pre}_work_status`] === 'Working'
  const hadJob = (v) => ['Working', 'Retired'].includes(v[`${pre}_work_status`])
  return [
    sel(`${pre}_work_status`, `${who} - Working?`, WORK_STATUSES),
    sel(`${pre}_work_sector`, `${who} - Government / Private`, WORK_SECTORS, { showIf: pension ? hadJob : working }),
    ...(pension ? [sel(`${pre}_pension`, `${who} - Gets a pension`, ['Yes', 'No'], { showIf: (v) => hadJob(v) && v[`${pre}_work_sector`] === 'Government' })] : []),
    t(`${pre}_designation`, `${who} - Designation`, 'text', { showIf: working }),
    t(`${pre}_industry`, `${who} - Industry`, 'text', { showIf: working }),
    sel(`${pre}_education`, `${who} - Education`, education),
  ]
}

export const MAX_CHILDREN = 6
const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']
/** One child's fields. `label` names the child (errors, history); `short` is the label inside the child's card. */
function childFields(n) {
  const who = `${ORDINALS[n - 1]} Child`
  const f = [t(`child${n}_name`, `${who}'s Name`), dob(`child${n}_dob`, `${who} DOB`), bg(`child${n}_blood_group`, `${who} Blood Group`), ...workFields(`child${n}`, who, { education: CHILD_EDUCATION })]
  const SHORT = { name: 'Name', dob: 'Date of birth', blood_group: 'Blood group', work_status: 'Working?', work_sector: 'Government / Private', designation: 'Designation', industry: 'Industry', education: 'Education' }
  return f.map((x) => ({ ...x, short: SHORT[x.key.slice(`child${n}_`.length)] || x.label }))
}
const childKeys = (n) => childFields(n).map((f) => f.key)

export const IDENTITY_FIELDS = [
  t('first_name', 'First Name', 'text', { required: true, approval: true }),
  t('middle_name', 'Middle Name', 'text', { approval: true }),
  t('last_name', 'Last Name', 'text', { approval: true }),
  t('name_at_birth', 'Name at Birth'),
  dob('date_of_birth', 'Date of Birth'),
  t('time_of_birth', 'Time of Birth', 'time'),
  // Place of Birth removed; Relationship with Primary takes its place; Referred by is last (product owner, 23 Dec 2026)
  t('relationship', 'Relationship with Primary', 'relationship', { required: true }),
  t('gender', 'Gender', 'select', { options: GENDERS }),
  t('language', 'Language', 'select', { options: LANGUAGES }),
  t('nationality', 'Nationality', 'select', { options: NATIONALITIES }),
  bg('blood_group', 'Blood Group'),
  // the Client ID of the client who referred this person; saves at once (docs/SEARCH_TAGS_DATA.md)
  t('referred_by', 'Referred by', 'reference'),
]

// B2B_X06 BA_VALUES
export const ENTITY_TYPES = ['Individual', 'Proprietorship', 'Partnership', 'LLP', 'Private Limited', 'Other']
export const CLIENT_COUNT_RANGES = ['0–50', '51–200', '201–500', '501–1,000', 'Above 1,000']
export const AUM_ELSEWHERE_RANGES = ['Below ₹1 Cr', '₹1–5 Cr', '₹5–25 Cr', '₹25–100 Cr', 'Above ₹100 Cr']
export const CALLING_TIMES = ['Morning', 'Afternoon', 'Evening', 'Any']
export const DATA_SECTIONS = [
  // Business Entity card (B2B_03 §15.1): once per record, on the Primary person; saves at once (no approval).
  // Values from B2B_X06 BA_VALUES. Stored on the primary member's extra.
  { key: 'business_entity', label: 'Business Entity', kind: 'fields', open: true, primaryOnly: true, fields: [
    t('entity_type', 'Entity Type', 'select', { options: ENTITY_TYPES }),
    t('firm_name', 'Firm / Trade Name', 'text', { showIf: (v) => v.entity_type && v.entity_type !== 'Individual' }),
    t('arn', 'ARN', 'text', { placeholder: 'ARN-104523' }),
    t('arn_valid_till', 'ARN valid till', 'date'),
    t('euin', 'EUIN'),
    t('client_count_range', 'Client count range', 'select', { options: CLIENT_COUNT_RANGES }),
    t('aum_elsewhere_range', 'AUM elsewhere range', 'select', { options: AUM_ELSEWHERE_RANGES }),
    t('preferred_calling_time', 'Preferred calling time', 'select', { options: CALLING_TIMES }),
  ] },
  { key: 'identity', label: 'Identity', kind: 'identity', open: true },
  { key: 'product', label: 'Product Interest', kind: 'product', open: true },
  // Profile (profession, practice, products, meeting discovery): once per record, on the Primary person; open by default
  { key: 'profile', label: 'Profile', kind: 'profile', open: true, primaryOnly: true },
  { key: 'contact', label: 'Contact', kind: 'contact', open: true },
  { key: 'email', label: 'Email', kind: 'email', open: true },
  { key: 'address', label: 'Address', kind: 'address', open: true },
  { key: 'identity_docs', label: 'Identity Documents', kind: 'fields', open: true, // just below Address and open (product owner, 21 Nov 2026)
    fields: [
    t('pan', 'PAN', 'pan'), t('ration_card_no', 'Ration Card No.'), t('passport_no', 'Passport No.'),
    t('passport_valid_till', 'Passport Valid Till', 'date'), t('dl_no', "Driver's License No."),
    t('dl_valid_till', 'License Valid Till', 'date'), t('voter_id_no', "Voter's ID Card No."),
  ] },
  // Social and website links (docs/SEARCH_TAGS_DATA.md): after Identity Documents (23 Dec 2026), closed unless the
  // person has a link; each is cleaned to one URL on Save, without approval. For information only, never for messaging.
  { key: 'social', label: 'Social and website links', kind: 'fields', openIfAny: SOCIAL_FIELDS,
    fields: SOCIAL.map((s) => t(s.field, s.label, 'url', { platform: s.key, placeholder: s.placeholder })) },
  { key: 'medical', label: 'Medical & Donor Details', kind: 'fields', fields: [
    t('organ_donor', 'Organ Donor', 'check'),
    t('organ_donor_id', 'Organ Donor ID', 'text', { showIf: 'organ_donor', requiredIf: 'organ_donor' }),
    t('medical_ailments', 'Medical Ailments (if any)', 'textarea'),
    t('allergies', 'Allergies (if any)', 'textarea'),
  ] },
  { key: 'professional', label: 'Professional', kind: 'fields', fields: [
    sel('work_status', 'Working?', WORK_STATUSES),
    sel('work_sector', 'Government / Private', WORK_SECTORS, { showIf: (v) => !v.work_status || v.work_status === 'Working' }),
    t('employer', 'Company / Employer', 'text', { showIf: (v) => !v.work_status || v.work_status === 'Working' }),
    t('designation', 'Designation'), t('industry', 'Industry'),
    t('years_current_company', 'Years with the current company', 'number', { showIf: (v) => !v.work_status || v.work_status === 'Working' }),
    t('years_experience', 'Total years of experience', 'number'),
    sel('education', 'Highest education', EDUCATION_LEVELS),
    sel('annual_income_range', 'Annual income', INCOME_RANGES),
  ] },
  { key: 'spouse', label: 'Spouse', kind: 'fields', fields: [
    t('spouse_name', "Spouse's Name"), bg('spouse_blood_group', 'Spouse Blood Group'), dob('spouse_dob', 'Spouse DOB'), dob('wedding_anniversary', 'Wedding Anniversary'),
    ...workFields('spouse', 'Spouse'),
  ] },
  { key: 'parents', label: 'Parents', kind: 'fields', fields: [
    t('father_name', "Father's Name"), dob('father_dob', "Father's DOB"), bg('father_blood_group', "Father's Blood Group"),
    ...workFields('father', 'Father', { pension: true }),
    t('mother_name', "Mother's Name"), dob('mother_dob', "Mother's DOB"), bg('mother_blood_group', "Mother's Blood Group"),
    ...workFields('mother', 'Mother', { pension: true }),
  ] },
  // Children: one card per child with "Add child" (product owner 29 Dec 2026), up to MAX_CHILDREN. Values stay flat
  // (child1_name, child2_dob ...) so saved first / second child details are kept; `fields` lists every child's fields.
  { key: 'children', label: 'Children', kind: 'fields', repeat: { max: MAX_CHILDREN, noun: 'child', fieldsOf: childFields, keysOf: childKeys }, fields: Array.from({ length: MAX_CHILDREN }, (_, i) => childFields(i + 1)).flat() },
  { key: 'emergency', label: 'Emergency Contact', kind: 'fields', fields: [
    t('ec_name', 'Name'), t('ec_contact_no', 'Contact No.', 'number'), t('ec_work_name', 'At Work - Name'), t('ec_work_contact_no', 'At Work - Contact No.', 'number'),
    t('ec_school1_name', 'At School 1 - Name'), t('ec_school1_contact_no', 'At School 1 - Contact No.', 'number'),
    t('ec_school2_name', 'At School 2 - Name'), t('ec_school2_contact_no', 'At School 2 - Contact No.', 'number'),
  ] },
  { key: 'behavior', label: 'Registered BA Behavior', kind: 'fields', fields: [
    t('investor_category', 'Registered BA Category', 'select', { options: ['Trader', 'Investor', 'Others'] }),
    t('trader_type', 'Trader Type', 'select', { options: ['F&O', 'Intraday (Cash)', 'Swing'], showIf: (v) => v.investor_category === 'Trader' }),
    t('investment_experience', 'Transaction Experience', 'select', { options: ['Beginner', 'Intermediate', 'Experienced'] }),
    t('financial_goals', 'Financial Goals', 'select', { options: ['Retirement', 'Child Education', 'Home Purchase', 'Wealth Creation', 'Tax Saving', 'Other'] }),
    sel('risk_profile', 'Risk profile', RISK_PROFILES), // product owner 29 Dec 2026
    sel('investment_horizon', 'Investment horizon', INVESTMENT_HORIZONS),
  ] },
  { key: 'incomes', label: 'Incomes', kind: 'table', columns: [
    t('income_type', 'Income Type', 'select', { options: ['Salary', 'Business', 'Rental', 'Interest & Dividends', 'Freelance', 'Other'] }),
    t('income_frequency', 'Frequency', 'select', { options: ['Monthly', 'Annual'] }), t('income_amount', 'Amount', 'currency'),
  ] },
  { key: 'general_info', label: 'General Information', kind: 'table', columns: [
    t('service_type', 'Service Type', 'select', { options: ['Gas Customer No.', 'Electricity Account No.', 'Water Account No.', 'Internet Account No.', 'Set Top Box Subscriber ID'] }),
    t('service_account_no', 'Account/Customer No.'), t('service_provider', 'Service Provider'), t('service_helpline', 'Helpline', 'number'),
  ] },
  { key: 'hospital', label: 'Preferred Hospital', kind: 'fields', fields: [t('hospital_contact_person', 'Contact Person'), t('hospital_contact_no', 'Contact No.', 'number'), t('hospital_address', 'Address', 'textarea')] },
  { key: 'police', label: 'Closest Police Station', kind: 'fields', fields: [t('police_contact_person', 'Contact Person'), t('police_contact_no', 'Contact No.', 'number'), t('police_address', 'Address', 'textarea')] },
  { key: 'helplines', label: 'Emergency/Ambulance Helplines', kind: 'table', columns: [t('helpline_name', 'Name'), t('helpline_number', 'Number', 'number')] },
  { key: 'advisory', label: 'Advisory Contacts', kind: 'table', columns: [
    t('advisory_type', 'Contact Type', 'select', { options: ['Family Doctor', 'Family Dentist', 'Financial Adviser', 'Stock Broker', 'Chartered Accountant', 'Tax Consultant', 'Insurance Consultant'] }),
    t('advisory_name', 'Name'), t('advisory_contact_no', 'Contact No.', 'number'), t('advisory_address', 'Address'),
  ] },
  { key: 'safe_storage', label: 'Safe Storage', kind: 'table', columns: [t('safe_bank_name', 'Bank Name'), t('safe_locker_no', 'Locker No.'), t('safe_key_location', 'Key Location')] },
  { key: 'digital_storage', label: 'Digital & Other Storage', kind: 'fields', fields: [t('digilocker_details', 'Digilocker Details', 'textarea'), t('other_storage', 'Other Storage', 'textarea')] },
  { key: 'physical_records', label: 'Location of Physical Records', kind: 'table', columns: [
    t('record_type', 'Document Type', 'select', { options: ['Bank Passbooks', 'FD Certificates', 'Birth Certificates', 'Marriage Certificates', 'Tax Records', 'Accounting Records', 'Property Title', 'Car Title', 'Other Title', 'Power of Attorney', 'Mortgage', 'Keys'] }),
    t('record_location', 'Location'),
  ] },
  { key: 'will', label: 'Will', kind: 'fields', fields: [
    t('will_exec1_name', 'Executor 1 - Name'), t('will_exec1_mobile', 'Executor 1 - Mobile Number', 'number'), t('will_exec1_email', 'Executor 1 - Email ID', 'email'),
    t('will_exec2_name', 'Executor 2 - Name'), t('will_exec2_mobile', 'Executor 2 - Mobile Number', 'number'), t('will_exec2_email', 'Executor 2 - Email ID', 'email'),
    t('will_other_documents', 'Other Important Documents', 'textarea'),
  ] },
  { key: 'mutual_funds', label: 'Mutual Funds', kind: 'table', columns: [t('mf_folio_no', 'Folio Number'), t('mf_fund_name', 'Name of Fund'), t('mf_applicant', 'Applicant'), t('mf_nominee', 'Nominee'), t('mf_amount_invested', 'Total Amount Transacted', 'currency')] },
  { key: 'demat', label: 'Demat/Trading Account', kind: 'table', columns: [t('demat_name', 'Name'), t('demat_dp_id', 'DP ID'), t('demat_customer_id', 'Customer ID'), t('demat_nominee', 'Nominee')] },
  { key: 'bank_accounts', label: 'Bank Accounts', kind: 'table', columns: [t('bank_name', 'Name of Bank'), t('bank_account_no', 'Account No.'), t('bank_customer_id', 'Customer ID'), t('bank_account_type', 'Type of Account'), t('bank_applicant1', '1st Applicant'), t('bank_applicant2', '2nd Applicant'), t('bank_nominee', 'Nominee')] },
  { key: 'fixed_deposits', label: 'Fixed Deposits/Post Office Deposits', kind: 'table', columns: [t('fd_bank_name', 'Name of Bank/PO'), t('fd_certificate_no', 'Certificate No.'), t('fd_amount', 'Amount', 'currency'), t('fd_maturity_date', 'Maturity Date', 'date'), t('fd_nominee', 'Nominee'), t('fd_in_name_of', 'In The Name Of')] },
  { key: 'cards', label: 'Debit/Credit Cards', kind: 'table', columns: [t('card_bank_name', 'Name of Bank'), t('card_no', 'Card No.', 'card'), t('card_expiry', 'Expiry Date', 'month'), t('card_type', 'Type', 'select', { options: ['Debit', 'Credit'] })] },
  { key: 'life_insurance', label: 'Life Insurance', kind: 'table', columns: [t('life_company', 'Name of Company'), t('life_policy_no', 'Policy No.'), t('life_insured_amount', 'Insured Amount', 'currency'), t('life_maturity_date', 'Maturity Date', 'date'), t('life_nominee', 'Nominee'), t('life_beneficiary', 'Beneficiary')] },
  { key: 'health_insurance', label: 'Health Insurance', kind: 'table', columns: [t('health_company', 'Name of Company'), t('health_policy_no', 'Policy No.'), t('health_insured_amount', 'Insured Amount', 'currency'), t('health_end_date', 'End Date', 'date'), t('health_nominee', 'Nominee'), t('health_in_name_of', 'In The Name Of')] },
  { key: 'loans', label: 'Loan/EMI', kind: 'table', columns: [
    t('loan_type', 'Loan Type', 'select', { options: ['Home Loan', 'Car Loan', 'Personal Loan', 'Education Loan', 'Business Loan', 'Loan Against Property', 'Loan Against Securities', 'Other'] }),
    t('loan_lender', 'Lender Name'), t('loan_remaining_tenure', 'Remaining Tenure'), t('loan_emi_amount', 'EMI Amount', 'currency'),
  ] },
  { key: 'other_insurance', label: 'Other Insurance', kind: 'table', columns: [t('oins_company', 'Name of Company'), t('oins_policy_no', 'Policy No.'), t('oins_insured_amount', 'Insured Amount', 'currency'), t('oins_maturity_date', 'Maturity Date', 'date'), t('oins_nominee', 'Nominee')] },
  { key: 'annuities', label: 'Annuities/NPS/VPF/PRAN', kind: 'table', columns: [t('ann_company', 'Name of Company'), t('ann_account_no', 'Policy No./Account No.'), t('ann_amount', 'Amount', 'currency'), t('ann_maturity_date', 'Maturity Date', 'date'), t('ann_nominee', 'Nominee')] },
  { key: 'ppf', label: 'Public Provident Fund', kind: 'table', columns: [t('ppf_bank_branch', 'Bank and Branch'), t('ppf_account_no', 'Account No.'), t('ppf_amount', 'Amount', 'currency'), t('ppf_maturity_date', 'Maturity Date', 'date'), t('ppf_nominee', 'Nominee')] },
  { key: 'epf', label: 'Employee Provident/Pension Fund', kind: 'table', columns: [t('epf_uan', 'UAN'), t('epf_account_no', 'EPF/Pension Account Number'), t('epf_balance', 'EPF Account Balance', 'currency'), t('epf_pension_membership', 'EPF Pension Scheme Membership'), t('epf_nominee', 'Nominee')] },
  { key: 'property', label: 'Property Details', kind: 'table', columns: [t('prop_holder_name', 'Property Holder Name'), t('prop_account_no', 'Property Account Number'), t('prop_address', 'Address'), t('prop_purchase_date', 'Date of Purchase', 'date'), t('prop_nominee', 'Nominee')] },
  { key: 'vehicles', label: 'Vehicle Details', kind: 'table', columns: [sel('veh_type', 'Type', VEHICLE_TYPES), t('veh_name_model', 'Name and Model No.'), t('veh_registration_no', 'Registration No.'), t('veh_purchase_date', 'Purchase Date', 'date'), t('veh_dealer', 'Dealer'), t('veh_owners', 'Owner(s)')] },
  { key: 'bonds', label: 'Bonds', kind: 'table', columns: [t('bond_name', 'Name'), t('bond_certificate_no', 'Certificate Number'), t('bond_nominee', 'Nominee'), t('bond_in_name_of', 'In The Name Of')] },
  { key: 'gold', label: 'Gold and Other Assets', kind: 'table', columns: [t('asset_details', 'Details'), t('asset_purchase_date', 'Purchase Date', 'date'), t('asset_amount', 'Amount', 'currency')] },
]

// Fields shown on the Verified (Transaction) side - only platform-sourced values (D03 §17)
export const VERIFIED_FIELDS = ['first_name', 'middle_name', 'last_name', 'date_of_birth', 'gender', 'pan']
