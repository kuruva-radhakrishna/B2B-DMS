// Shared business rule (both websites), product owner 29 Dec 2026.
// Data-tab fields holding an ID that can trace the person OUTSIDE the DMS. Even on the record page they show only the
// last four characters, dotted (maskId in format.js). Clicking into one never reveals the saved value: the box opens
// empty for a new value, and leaving it empty keeps the saved one. Phone numbers and emails are NOT here - the record
// page shows those in full (lists mask them).
export const SECRET_FIELDS = new Set([
  // Business Entity
  'arn', 'euin',
  // Identity Documents
  'pan', 'ration_card_no', 'passport_no', 'dl_no', 'voter_id_no',
  // Medical
  'organ_donor_id',
  // General Information / storage
  'service_account_no', 'safe_locker_no',
  // Money tables
  'mf_folio_no', 'demat_dp_id', 'demat_customer_id', 'bank_account_no', 'bank_customer_id', 'fd_certificate_no',
  'card_no', 'life_policy_no', 'health_policy_no', 'oins_policy_no', 'ann_account_no', 'ppf_account_no',
  'epf_uan', 'epf_account_no', 'prop_account_no', 'veh_registration_no', 'bond_certificate_no',
])

export const isSecretField = (f) => !!f && (SECRET_FIELDS.has(f.key) || f.type === 'card')
