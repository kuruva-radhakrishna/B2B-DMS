// Form values <-> saved values of the B2B fields (LndFields.vue).
const day = (t) => { if (!t) return ''; const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const lndForm = (x = {}) => ({ tags: [...(x.tags || [])], category: x.category || '', products: [...(x.products || [])], language: x.language || '', validTill: day(x.validTill) })
/** Valid till is the end of the chosen day. */
export const lndValues = (f) => ({ tags: [...f.tags], category: f.category, products: [...f.products], language: f.language, validTill: f.validTill ? new Date(`${f.validTill}T23:59:59`).getTime() : null })
