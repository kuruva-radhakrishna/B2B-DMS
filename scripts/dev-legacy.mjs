// npm run dev:legacy - same as dev:all, but the websites start from the OLD B2C demo data instead of the generated
// seed. The B2C regression suite (npm run qa:all) expects those fixtures until it is ported (BUILD_PLAN Phase 9).
// Clear services/*/data first (npm run reset:all) when switching between the two.
process.env.DMS_SEED = 'legacy'
await import('./dev-all.mjs')
