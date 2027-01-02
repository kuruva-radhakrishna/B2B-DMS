<script setup>
// Data Import wizard (Admin only; D06 §4; Fig 23389 Upload wizard) - Prospect DMS.
// Opened from Settings > Data Import ("Import New File") and from Pool ⋯ > Import.
// CSV files only (2 Jan 2027: an unreadable file is refused, no example rows are made up). The Import FSD's column mapping
// is not built; the file must have the template's headings. Rows are read
// (First Name, Middle Name, Last Name, Mobile, Email, City, State, PAN) and sorted into five counts that add up
// to Total Rows: Imported · Duplicates · Invalid · Existing client or family – skipped (split prompt §6.7.2) · Total.
// "Existing client or family": the number or PAN is a family's (do not distribute) or exists in Investor DMS or on
// the Transaction Platform (F3, Yes/No only). Those rows get their own skipped-rows CSV.
import { ref, watch } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { notify } from '@/services/notify'
import { newFamilyId, normalize } from '@/services/family'
import { screenImport } from '@/services/numberCheck'
import { downloadCsv, readImport, cleanMobile, rowProblem } from '@/services/importFiles'

const open = defineModel('open', { default: false })
const db = useDb()
const step = ref(1)
const file = ref(null); const parsed = ref([]); const dragging = ref(false)
const sourceMode = ref('existing'); const source = ref(''); const newSource = ref(''); const err = ref('')
function reset() { step.value = 1; file.value = null; parsed.value = []; source.value = ''; newSource.value = ''; sourceMode.value = 'existing'; err.value = '' }
watch(open, (o) => o && reset())

function onFile(f) {
  if (!f) return
  file.value = null; parsed.value = []
  if (!/\.csv$/i.test(f.name)) { err.value = 'Please upload a CSV file. From Excel or Google Sheets, save or download the sheet as CSV first.'; return }
  err.value = ''
  f.text().then((t) => { const r = readImport(t); if (r.error) { err.value = r.error; return } file.value = f; parsed.value = r.rows }).catch(() => { err.value = 'This file could not be read.' })
}
function drop(e) { dragging.value = false; onFile(e.dataTransfer.files[0]) }
function template() { downloadCsv('dms_pool_import_template.csv', 'First Name,Middle Name,Last Name,Mobile,Email,City,State,PAN\nAsha,,Verma,9876500001,asha.verma@examplemail.in,Pune,Maharashtra,\n') }

function poolClient(srcName, r) {
  return {
    id: `PBA${100000 + (++db.seq)}`, familyId: newFamilyId(), stage: 'Pool',
    members: [{ key: 'p', first_name: r['first name'], middle_name: r['middle name'] || '', last_name: r['last name'] || '', gender: '', language: '', relationship: 'Primary', pan: (r.pan || '').toUpperCase(), date_of_birth: '',
      contacts: [{ id: 'c' + db.seq, type: 'Residence', mobile: cleanMobile(r.mobile), is_whatsapp: false }], emails: r.email ? [{ id: 'e' + db.seq, email: r.email }] : [], addresses: [{ id: 'a' + db.seq, type: 'Present', address: '', city: r.city || '', pin: '', state: r.state || '', country: 'India' }], product: [], extra: { pan: (r.pan || '').toUpperCase() } }],
    poolState: 'Active', inactiveUntil: null, batchOf: null, assignedTo: null, takeoverDate: null, lastCallAt: null, callStatus: null,
    counters: { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 }, source: srcName, importDate: Date.now(), ownershipHistory: [], documents: [], createdAt: Date.now(), totalCalls: 0,
  }
}
const busy = ref(false)
async function run() {
  const name = (sourceMode.value === 'new' ? newSource.value : source.value).trim()
  if (!name) { err.value = 'Choose or enter a source.'; return }
  const data = parsed.value
  busy.value = true; err.value = ''
  // F3 + "do not distribute": one Yes/No question for every mobile and PAN in the file
  let existing
  try { existing = await screenImport(data.filter((r) => !rowProblem(r)).flatMap((r) => [cleanMobile(r.mobile), r.pan]).filter(Boolean)) } catch (e) { err.value = e.message; busy.value = false; return }
  const entry = { id: db.nextId('IMP'), file: file.value.name, meta: `${(file.value.size / 1048576).toFixed(1)} MB`, source: name, at: Date.now(), imported: 0, duplicates: 0, invalid: 0, existing: 0, total: data.length, status: 'Processing', by: db.sessionUserId, existingRows: [] }
  db.imports.unshift(entry)
  open.value = false; busy.value = false
  toast.info('Processing file...')
  setTimeout(() => {
    let ps = db.poolSources.find((s) => s.name.replace(/\s+/g, ' ').toLowerCase() === name.replace(/\s+/g, ' ').toLowerCase()) // D06 §8
    if (!ps) { ps = { name, visible: true, isNew: true, lastImported: Date.now(), count: 0 }; db.poolSources.push(ps) } else ps.lastImported = Date.now()
    // numbers already here, also of new Prospects still waiting for approval (2 Jan 2027)
    const waiting = db.approvals.filter((a) => a.status === 'Pending' && a.category === 'New Prospect' && a.payload?.client).map((a) => a.payload.client)
    const known = new Set([...db.clients, ...waiting].flatMap((c) => c.members.flatMap((m) => (m.contacts || []).map((x) => normalize(x.mobile)))).filter(Boolean))
    const e = db.imports.find((x) => x.id === entry.id)
    for (const r of data) {
      if (rowProblem(r)) { e.invalid++; continue }
      const mob = normalize(cleanMobile(r.mobile)); const pan = normalize(r.pan)
      if (existing.has(mob) || (pan && existing.has(pan))) { e.existing++; e.existingRows.push(r); continue } // split prompt §6.7.2
      if (known.has(mob)) { e.duplicates++; continue }
      known.add(mob)
      const nc = poolClient(ps.name, r)
      db.clients.push(nc); e.imported++
      db.addActivity(nc.id, 'stage', `imported it into the Pool (${ps.name})`) // first entry of the record's journey
    }
    e.status = 'Completed'
    notify(db.sessionUserId, 'IMPORT', `Your file ${entry.file} has been successfully imported.`, { path: '/settings/import' }) // D06 §11
    toast.success(`${e.imported} imported · ${e.existing} existing client skipped`)
  }, 1200)
}
</script>
<template>
  <Dialog v-model:open="open" title="Data Import" size="2xl">
    <div class="mb-4 flex items-center gap-3 text-sm">
      <span class="flex items-center gap-1.5" :class="step === 1 ? 'font-medium text-ink-gray-9' : 'text-ink-gray-5'"><span class="flex size-5 items-center justify-center rounded-full bg-surface-gray-3 text-xs">1</span>Upload File</span>
      <span class="lucide-chevron-right size-3.5 text-ink-gray-4" />
      <span class="flex items-center gap-1.5" :class="step === 2 ? 'font-medium text-ink-gray-9' : 'text-ink-gray-5'"><span class="flex size-5 items-center justify-center rounded-full bg-surface-gray-3 text-xs">2</span>Choose Import</span>
    </div>
    <template v-if="step === 1">
      <p class="mb-3 text-sm text-ink-gray-6">Import people into the Pool from a CSV file. From Excel or Google Sheets, save or download the sheet as CSV first.</p>
      <label class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-6 border-2 border-dashed px-6 py-10 text-center" :class="dragging ? 'border-outline-blue-5 bg-surface-blue-1' : 'border-outline-gray-2'"
        @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
        <span class="lucide-upload-cloud size-7 text-ink-gray-5" />
        <span class="text-base text-ink-gray-7">{{ file ? file.name : 'Drag and drop a CSV file, or upload from your Device.' }}</span>
        <span v-if="file" class="text-xs text-ink-gray-5">{{ `${parsed.length} ${parsed.length === 1 ? 'row' : 'rows'} found` }}</span>
        <input type="file" accept=".csv" class="hidden" data-testid="import-file" @change="onFile($event.target.files[0])" />
      </label>
      <div class="mt-2"><button class="text-sm text-ink-blue-link hover:underline" @click="template">Download CSV Template</button></div>
    </template>
    <template v-else>
      <div class="space-y-3">
        <div class="flex gap-4 text-base">
          <label class="flex items-center gap-2"><input v-model="sourceMode" type="radio" value="existing" class="focus:ring-0" />Existing source</label>
          <label class="flex items-center gap-2"><input v-model="sourceMode" type="radio" value="new" class="focus:ring-0" />New source</label>
        </div>
        <FormControl v-if="sourceMode === 'existing'" v-model="source" type="select" label="Source" :options="db.poolSources.map((s) => s.name)" placeholder="Select source" />
        <FormControl v-else v-model="newSource" label="New source name" placeholder="e.g. Campaign Q4" />
        <p class="rounded-4 bg-surface-amber-2 px-3 py-2 text-xs text-ink-amber-8">Every mobile number and PAN is checked against existing clients, Registered B2B and the Transaction Platform before anything is created. A row without a first name, or with a wrong mobile number, email or PAN, is counted as Invalid and left out.</p>
      </div>
    </template>
    <p v-if="err" class="mt-2 text-sm text-ink-red-7">{{ err }}</p>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button v-if="step === 2" label="Back" @click="step = 1" />
        <Button v-if="step === 1" variant="solid" label="Continue" :disabled="!file" @click="step = 2" />
        <Button v-else variant="solid" label="Import" :loading="busy" @click="run" />
      </div>
    </template>
  </Dialog>
</template>
