// Admin operations cards shared by both dashboards (docs/DASHBOARD_SPEC.md §5). Pure functions over the records a
// website passes in; each website adds its own cards (Unassigned Investors, handover health, exceptions, Junk).

// The team a person is grouped under comes from the Team field on the user (teamOf, product owner, 28 Dec 2026). The rule
// lives with the other user rules; both dashboards, the meet views and the person picker read it from here.
export { teamOf } from '../users/rules.js'

