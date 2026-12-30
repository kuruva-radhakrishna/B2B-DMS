<script setup>
// User Hierarchy (Figma org chart, with the Employee Tree of the earlier B2B version). Made easier to handle (product
// owner, 28 Dec 2026): opens on the top two levels, fitted; +/- per person with the hidden count; zoom in fixed steps
// (Ctrl/Cmd + wheel steps one preset per ~100 px, around the cursor); drag to pan; search opens the path to a person;
// team on every card (optionally coloured); an indented List view. Open, Add under, Change Lead as before.
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { Dialog, Dropdown, Button, FormControl, TextInput, toast } from 'frappe-ui'
import { RANK_LABEL, RANK_LEVEL, typeLabel, managerOptions, teamIdOf, teamLabel, liveTeamIds } from './rules.js'

const props = defineProps({ um: { type: Object, required: true }, db: { type: Object, required: true } })
const emit = defineEmits(['open-user', 'add-under'])
const um = props.um; const db = props.db

const W = 216; const H = 116; const GAP = 16; const LEVEL = 180
const STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5]
const COLORS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#db2777', '#65a30d', '#4f46e5', '#78716c']
const zoom = ref(1); const view = ref('chart'); const q = ref(''); const found = ref(''); const box = ref(null); const listBox = ref(null)
const showInactive = ref(false) // BO-UC 6: the chart is of active users
const byTeamColor = ref(false)

const list = computed(() => db.users.filter((u) => showInactive.value || u.active))
const children = computed(() => {
  const ids = new Set(list.value.map((u) => u.id)); const map = new Map()
  for (const u of list.value) { const p = u.reportsTo && ids.has(u.reportsTo) ? u.reportsTo : ''; (map.get(p) || map.set(p, []).get(p)).push(u) }
  for (const v of map.values()) v.sort((a, b) => (RANK_LEVEL[b.role] - RANK_LEVEL[a.role]) || a.name.localeCompare(b.name))
  return map
})
/** Everyone below each person in the chart (the count a closed card hides). */
const below = computed(() => {
  const out = new Map()
  const count = (id, seen) => (children.value.get(id) || []).reduce((n, c) => { if (seen.has(c.id)) return n; seen.add(c.id); return n + 1 + count(c.id, seen) }, 0)
  for (const u of list.value) out.set(u.id, count(u.id, new Set([u.id])))
  return out
})
const teamIdFor = (u) => teamIdOf((id) => db.userById(id), u)
const teamText = (u) => teamLabel(db.userById(teamIdFor(u)))
// legend: only teams with someone active in them; colours still cover every team so an inactive person keeps one
const allTeams = computed(() => [...new Set(list.value.map(teamIdFor))].map((id) => ({ id, label: teamLabel(db.userById(id)) })).sort((a, b) => a.label.localeCompare(b.label)))
const teams = computed(() => { const live = new Set(liveTeamIds(list.value, (id) => db.userById(id))); return allTeams.value.filter((t) => live.has(t.id)) })
const teamColor = computed(() => { const order = [...teams.value, ...allTeams.value.filter((t) => !teams.value.includes(t))]; return new Map(order.map((t, i) => [t.id, COLORS[i % COLORS.length]])) })

// ------------------------------------------------------------------ open and closed
const closed = ref(new Set())
/** Closes everyone with reports from `depth` downwards (0 = the top cards). */
function closeFrom(depth) {
  const s = new Set(); const seen = new Set()
  const walk = (u, d) => { if (seen.has(u.id)) return; seen.add(u.id); if (d >= depth && children.value.get(u.id)) s.add(u.id); (children.value.get(u.id) || []).forEach((c) => walk(c, d + 1)) }
  ;(children.value.get('') || []).forEach((u) => walk(u, 0))
  closed.value = s
}

/** Each leaf takes one column; a Lead sits in the middle of their team. */
const layout = computed(() => {
  const nodes = []; const lines = []; let x = 0; let depthMax = 0; const seen = new Set()
  function place(u, depth) {
    seen.add(u.id); depthMax = Math.max(depthMax, depth)
    const all = (children.value.get(u.id) || []).filter((c) => !seen.has(c.id))
    const kids = closed.value.has(u.id) ? [] : all
    const node = { u, y: depth * LEVEL, x: 0, kids: all.length }
    if (!kids.length) { node.x = x; x += W + GAP } else {
      const placed = kids.map((k) => place(k, depth + 1))
      node.x = (placed[0].x + placed[placed.length - 1].x) / 2
      const mid = node.y + H + (LEVEL - H) / 2
      for (const c of placed) lines.push(`M ${node.x + W / 2} ${node.y + H} V ${mid} H ${c.x + W / 2} V ${c.y}`)
    }
    nodes.push(node)
    return node
  }
  for (const root of children.value.get('') || []) { place(root, 0); x += GAP }
  return { nodes, lines, width: Math.max(W, x - 2 * GAP), height: depthMax * LEVEL + H + 16 }
})
/** The same open / closed people as rows of the List view. */
const rows = computed(() => {
  const out = []; const seen = new Set()
  const walk = (u, depth) => {
    if (seen.has(u.id)) return; seen.add(u.id)
    const kids = children.value.get(u.id) || []
    out.push({ u, depth, kids: kids.length })
    if (!closed.value.has(u.id)) kids.forEach((c) => walk(c, depth + 1))
  }
  ;(children.value.get('') || []).forEach((u) => walk(u, 0))
  return out
})

// ------------------------------------------------------------------ canvas: size, zoom, fit
// room around the chart, so any spot can be brought under the cursor
const size = ref({ w: 0, h: 0 })
const pad = computed(() => ({ x: Math.max(24, size.value.w - 120), y: Math.max(24, size.value.h - 120) }))
const measure = () => { const el = box.value; if (el) size.value = { w: el.clientWidth, h: el.clientHeight } }
let observer = null
watch(box, (el) => { observer?.disconnect(); if (!el) return; measure(); observer = new ResizeObserver(measure); observer.observe(el) })
onBeforeUnmount(() => { observer?.disconnect(); up() })

async function fit() {
  const el = box.value; if (!el) return
  measure()
  const { width, height } = layout.value
  zoom.value = Math.max(0.2, Math.min(1, (el.clientWidth - 48) / width, (el.clientHeight - 64) / height))
  await nextTick()
  el.scrollLeft = pad.value.x - (el.clientWidth - width * zoom.value) / 2
  el.scrollTop = pad.value.y - Math.max(24, (el.clientHeight - height * zoom.value) / 2)
}
/** Zooms keeping the point (cx, cy) of the canvas where it is; the middle when no point is given. */
async function setZoom(z, cx, cy) {
  const el = box.value; if (!el || !z || z === zoom.value) return
  const ax = cx ?? el.clientWidth / 2; const ay = cy ?? el.clientHeight / 2
  const x = (el.scrollLeft + ax - pad.value.x) / zoom.value; const y = (el.scrollTop + ay - pad.value.y) / zoom.value
  zoom.value = z
  await nextTick()
  el.scrollLeft = pad.value.x + x * z - ax
  el.scrollTop = pad.value.y + y * z - ay
}
const nextStep = (dir) => (dir > 0 ? STEPS.find((s) => s > zoom.value + 0.001) : [...STEPS].reverse().find((s) => s < zoom.value - 0.001))
const percent = (z) => Math.round(z * 100)

// only Ctrl / Cmd + wheel zooms: the movement is added up and each ~100 px moves one preset. A plain wheel scrolls.
let wheelSum = 0; let wheelAt = 0
function wheel(e) {
  if (!e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  const d = e.deltaY * (e.deltaMode === 1 ? 34 : e.deltaMode === 2 ? 400 : 1)
  if (e.timeStamp - wheelAt > 400 || Math.sign(d) !== Math.sign(wheelSum)) wheelSum = 0
  wheelAt = e.timeStamp; wheelSum += d
  if (Math.abs(wheelSum) < 100) return
  const rect = box.value.getBoundingClientRect()
  setZoom(nextStep(wheelSum < 0 ? 1 : -1), e.clientX - rect.left, e.clientY - rect.top)
  wheelSum = 0
}

// drag anywhere (cards too) to pan; a drag never counts as a click and never zooms. Touch pans natively.
let drag = null; let dragged = false
function down(e) {
  dragged = false
  if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('[data-action]')) return
  if (e.target === box.value && (e.offsetX > box.value.clientWidth || e.offsetY > box.value.clientHeight)) return // the scrollbars
  drag = { x: e.clientX, y: e.clientY, l: box.value.scrollLeft, t: box.value.scrollTop }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
}
function move(e) {
  if (!drag || !box.value) return
  const dx = e.clientX - drag.x; const dy = e.clientY - drag.y
  if (!dragged && Math.hypot(dx, dy) < 5) return
  dragged = true; box.value.scrollLeft = drag.l - dx; box.value.scrollTop = drag.t - dy
}
function up() { drag = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
function clickAfterDrag(e) { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false } }

/** Runs a change of the open cards with the card of `id` staying where it is on screen. */
async function keeping(id, change) {
  const el = box.value; const a = layout.value.nodes.find((n) => n.u.id === id)
  change()
  if (!el || !a) return
  const sx = pad.value.x + a.x * zoom.value - el.scrollLeft; const sy = pad.value.y + a.y * zoom.value - el.scrollTop
  await nextTick()
  const b = layout.value.nodes.find((n) => n.u.id === id); if (!b) return
  el.scrollLeft = pad.value.x + b.x * zoom.value - sx
  el.scrollTop = pad.value.y + b.y * zoom.value - sy
}
const toggle = (id) => keeping(id, () => { const s = new Set(closed.value); s.has(id) ? s.delete(id) : s.add(id); closed.value = s })
const expandAll = () => keeping((children.value.get('') || [])[0]?.id, () => { closed.value = new Set() })
async function collapseAll() { closeFrom(0); await nextTick(); fit() }

onMounted(async () => { closeFrom(1); await nextTick(); fit() }) // the top two levels
watch(view, async (v) => { if (v === 'chart') { await nextTick(); fit() } })

// ------------------------------------------------------------------ search: name, MHF ID or User ID
let last = { term: '', i: 0 }
async function search() {
  const term = q.value.trim().toLowerCase(); found.value = ''
  if (!term) return
  const hit = (x) => `${x.name} ${x.mhf_id} ${x.userId}`.toLowerCase().includes(term)
  let matches = list.value.filter(hit)
  if (!matches.length) { matches = db.users.filter(hit); if (matches.length) showInactive.value = true }
  if (!matches.length) { toast.error(`No one matches "${q.value.trim()}".`); return }
  last = { term, i: last.term === term ? (last.i + 1) % matches.length : 0 } // Enter again: the next match
  const u = matches[last.i]
  const s = new Set(closed.value)
  for (let p = db.userById(u.reportsTo), n = 0; p && n < 20; p = db.userById(p.reportsTo), n++) s.delete(p.id)
  closed.value = s; found.value = u.id
  await nextTick()
  if (view.value === 'list') { listBox.value?.querySelector(`[data-row="${u.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return }
  if (zoom.value < 0.8) { zoom.value = 1; await nextTick() }
  const n = layout.value.nodes.find((x) => x.u.id === u.id); const el = box.value
  if (n && el) el.scrollTo({ left: pad.value.x + (n.x + W / 2) * zoom.value - el.clientWidth / 2, top: pad.value.y + (n.y + H / 2) * zoom.value - el.clientHeight / 2, behavior: 'smooth' })
}

// ------------------------------------------------------------------ actions on a person
const change = ref(null)
const options = computed(() => { const u = change.value && db.userById(change.value.id); return u ? managerOptions(db.users, u).filter((m) => m.id !== u.reportsTo).map((m) => ({ label: `${m.userId} · ${m.name} (${RANK_LABEL[m.role]})`, value: m.id })) : [] })
async function saveLead() {
  const c = change.value; c.error = um.moveError(c.id, c.lead); if (c.error) return
  c.busy = true
  try { await um.moveUnder(c.id, c.lead); toast.success('Lead changed'); change.value = null } catch (e) { c.error = e.message || String(e) } finally { if (change.value) change.value.busy = false }
}
const menu = (u) => [
  { label: 'Open', icon: 'lucide-user', onClick: () => emit('open-user', u.id) },
  ...(u.active && (u.role === 'Admin' || RANK_LEVEL[u.role] > 1) ? [{ label: 'Add under', icon: 'lucide-user-plus', onClick: () => emit('add-under', u.id) }] : []),
  ...(u.active && u.role !== 'Admin' ? [{ label: 'Change Lead', icon: 'lucide-arrow-left-right', onClick: () => { change.value = { id: u.id, name: u.name, lead: '', error: '', busy: false } } }] : []),
]
</script>

<template>
  <section class="flex flex-col rounded-7 border bg-surface-base" data-testid="hierarchy">
    <div class="flex flex-wrap items-center gap-2 border-b px-4 py-3">
      <div class="w-64"><TextInput v-model="q" placeholder="Find: name or MHF ID, then Enter" data-testid="tree-search" @keydown.enter="search" /></div>
      <Button label="Find" @click="search" />
      <label class="flex items-center gap-1.5 text-sm text-ink-gray-7"><input v-model="showInactive" type="checkbox" data-testid="tree-inactive" /> Show inactive</label>
      <label v-if="view === 'chart'" class="flex items-center gap-1.5 text-sm text-ink-gray-7"><input v-model="byTeamColor" type="checkbox" data-testid="tree-colour" /> Colour by team</label>
      <div class="ml-auto flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" label="Expand all" data-testid="tree-expand-all" @click="expandAll" />
        <Button size="sm" variant="ghost" label="Collapse all" data-testid="tree-collapse-all" @click="collapseAll" />
        <template v-if="view === 'chart'">
          <Button size="sm" label="Fit" data-testid="tree-fit" @click="fit" />
          <Button size="sm" icon="lucide-zoom-out" label="Zoom out" :disabled="!nextStep(-1)" data-testid="tree-zoom-out" @click="setZoom(nextStep(-1))" />
          <select class="h-7 w-[84px] rounded-4 border-0 bg-surface-gray-2 py-0 pl-2 pr-6 text-sm tabular text-ink-gray-8" aria-label="Zoom level" data-testid="tree-zoom" :value="zoom" @change="setZoom(Number($event.target.value))">
            <option v-if="!STEPS.includes(zoom)" :value="zoom">{{ percent(zoom) }}%</option>
            <option v-for="s in STEPS" :key="s" :value="s">{{ percent(s) }}%</option>
          </select>
          <Button size="sm" icon="lucide-zoom-in" label="Zoom in" :disabled="!nextStep(1)" data-testid="tree-zoom-in" @click="setZoom(nextStep(1))" />
        </template>
        <Button size="sm" :icon-left="view === 'chart' ? 'lucide-list' : 'lucide-network'" :label="view === 'chart' ? 'List view' : 'Chart view'" data-testid="tree-view" @click="view = view === 'chart' ? 'list' : 'chart'" />
      </div>
      <p v-if="view === 'chart'" class="w-full text-xs text-ink-gray-5">Drag to move around. Ctrl (or Cmd) + scroll to zoom. + opens a person's reports.</p>
      <div v-if="view === 'chart' && byTeamColor" class="flex w-full flex-wrap gap-x-3 gap-y-1 text-xs text-ink-gray-7" data-testid="tree-legend">
        <span v-for="t in teams" :key="t.id" class="flex items-center gap-1"><span class="size-2.5 rounded-full" :style="{ background: teamColor.get(t.id) }" />{{ t.label }}</span>
      </div>
    </div>

    <div v-if="view === 'chart'" ref="box" class="h-[calc(100vh-280px)] min-h-[420px] cursor-grab select-none overflow-auto bg-surface-gray-1 active:cursor-grabbing" data-testid="tree-canvas" @pointerdown="down" @click.capture="clickAfterDrag" @wheel="wheel" @dragstart.prevent>
      <div class="relative" :style="{ width: layout.width * zoom + 2 * pad.x + 'px', height: layout.height * zoom + 2 * pad.y + 'px' }">
        <div class="absolute origin-top-left" :style="{ left: pad.x + 'px', top: pad.y + 'px', width: layout.width + 'px', height: layout.height + 'px', transform: `scale(${zoom})` }">
          <svg class="absolute left-0 top-0 text-ink-gray-4" :width="layout.width" :height="layout.height" fill="none" stroke="currentColor" stroke-width="1.5"><path v-for="(d, i) in layout.lines" :key="i" :d="d" /></svg>
          <div v-for="n in layout.nodes" :key="n.u.id" class="absolute rounded-6 border shadow-sm" :class="[n.u.active ? 'bg-surface-base' : 'bg-surface-gray-2 opacity-60', found === n.u.id && 'ring-4 ring-outline-blue-3']"
            :style="{ left: n.x + 'px', top: n.y + 'px', width: W + 'px', height: H + 'px', ...(byTeamColor ? { borderLeft: `5px solid ${teamColor.get(teamIdFor(n.u))}` } : {}) }" :data-testid="`tree-node-${n.u.mhf_id}`">
            <button type="button" class="block h-full w-full overflow-hidden px-3 py-2 text-left" @click="emit('open-user', n.u.id)">
              <div class="truncate pr-6 text-base font-semibold text-ink-gray-9">{{ n.u.name }}</div>
              <div class="truncate text-sm italic text-ink-gray-5">{{ RANK_LABEL[n.u.role] }} · {{ n.u.mhf_id }}</div>
              <!-- BO-UC 6: name / designation (the sub type stands for it) / Ext / type - sub type -->
              <div v-if="n.u.extension" class="truncate text-sm tabular text-ink-gray-7">Ext: {{ n.u.extension }}</div>
              <div class="truncate text-sm text-ink-gray-7">{{ typeLabel(n.u.role) }} - {{ RANK_LABEL[n.u.role] }}</div>
              <div class="truncate text-sm text-ink-gray-6" :title="teamText(n.u)">{{ teamText(n.u) }}</div>
              <span v-if="!n.u.active" class="inline-block rounded-full bg-surface-gray-4 px-1.5 text-xs text-ink-gray-8">Inactive</span>
            </button>
            <div class="absolute right-1 top-1" data-action><Dropdown :options="menu(n.u)" align="end"><Button size="sm" variant="ghost" icon="lucide-ellipsis" :label="`Actions for ${n.u.name}`" /></Dropdown></div>
            <button v-if="n.kids" type="button" data-action class="absolute -bottom-3 left-1/2 flex h-6 min-w-6 -translate-x-1/2 cursor-pointer items-center justify-center gap-0.5 rounded-full border bg-surface-base px-1.5 text-xs font-medium tabular text-ink-gray-8" :aria-expanded="!closed.has(n.u.id)" :aria-label="closed.has(n.u.id) ? `Show the ${below.get(n.u.id)} below ${n.u.name}` : `Hide the reports of ${n.u.name}`" :data-testid="`tree-toggle-${n.u.mhf_id}`" @click="toggle(n.u.id)">
              <template v-if="closed.has(n.u.id)">+{{ below.get(n.u.id) }}</template>
              <span v-else class="lucide-minus size-3" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-else ref="listBox" class="max-h-[calc(100vh-280px)] min-h-[420px] overflow-auto" data-testid="tree-list">
      <table class="w-full text-base">
        <thead class="sticky top-0 bg-surface-base text-sm text-ink-gray-5"><tr class="border-b"><th v-for="h in ['Name', 'MHF ID', 'Sub Type', 'Team', 'Status', '']" :key="h" class="px-3 py-2 text-left font-normal">{{ h }}</th></tr></thead>
        <tbody>
          <tr v-for="r in rows" :key="r.u.id" :data-row="r.u.id" class="cursor-pointer border-b last:border-0 hover:bg-surface-gray-1" :class="[found === r.u.id && 'bg-surface-blue-1', !r.u.active && 'text-ink-gray-5']" @click="emit('open-user', r.u.id)">
            <td class="whitespace-nowrap py-1.5 pr-3" :style="{ paddingLeft: 12 + r.depth * 22 + 'px' }">
              <button v-if="r.kids" type="button" class="mr-1 inline-flex h-5 min-w-5 items-center justify-center rounded-4 border px-1 align-middle text-xs tabular" :aria-expanded="!closed.has(r.u.id)" :aria-label="closed.has(r.u.id) ? `Show the reports of ${r.u.name}` : `Hide the reports of ${r.u.name}`" @click.stop="toggle(r.u.id)">
                <template v-if="closed.has(r.u.id)">+{{ below.get(r.u.id) }}</template>
                <span v-else class="lucide-minus size-3" />
              </button>
              <span v-else class="mr-1 inline-block w-5" />
              <span class="font-medium">{{ r.u.name }}</span>
            </td>
            <td class="px-3 tabular">{{ r.u.mhf_id }}</td>
            <td class="px-3">{{ RANK_LABEL[r.u.role] }}</td>
            <td class="px-3">{{ teamText(r.u) }}</td>
            <td class="px-3">{{ r.u.active ? 'Active' : 'Inactive' }}</td>
            <td class="px-3 text-right" @click.stop><Dropdown :options="menu(r.u)" align="end"><Button size="sm" variant="ghost" icon="lucide-ellipsis" :label="`Actions for ${r.u.name}`" /></Dropdown></td>
          </tr>
        </tbody>
      </table>
    </div>

    <Dialog :model-value="!!change" title="Change Lead" size="lg" @update:model-value="(v) => { if (!v) change = null }">
      <div v-if="change" class="space-y-3">
        <FormControl v-model="change.lead" label="New Lead User ID" type="select" required :options="[{ label: 'Choose...', value: '' }, ...options]" @update:model-value="change.error = ''" />
        <p v-if="change.lead && !um.moveError(change.id, change.lead)" class="text-sm text-ink-gray-6">{{ um.moveSummary(change.id, change.lead) }}</p>
        <p v-if="change.error" class="text-sm text-ink-red-7">{{ change.error }}</p>
      </div>
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="change = null" /><Button variant="solid" label="Change Lead" :disabled="!change?.lead" :loading="change?.busy" @click="saveLead" /></div></template>
    </Dialog>
  </section>
</template>
