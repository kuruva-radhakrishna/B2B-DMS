// Display labels for stored values. The stored value never changes (stage 'Investor', role 'IS');
// only what the person reads does. Use at the display point only.
export const stageLabel = (v) => ({ Investor: 'Registered BA', Unassigned: 'Inactive BA Queue', Registered: 'Registered' }[v] ?? v)
export const roleLabel = (v) => ({ IS: 'RM', LND: 'L&D Trainer', LNDL: 'L&D Lead' }[v] ?? v)
