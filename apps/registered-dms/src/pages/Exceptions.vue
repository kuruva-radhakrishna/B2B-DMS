<script setup>
// Exceptions (Admin): what the system could not settle by itself, so Admin decides. "Mark as solved" closes one with a note
// (31 Dec 2026) and does what the kind of exception needs (services/exceptions.js).
import { ref } from 'vue'
import { Button, toast } from 'frappe-ui'
import { useRouter } from 'vue-router'
import { useDb } from '@/stores/db'
import { useList } from '@/composables/useList'
import { clientName } from '@/services/lifecycle'
import { solveInfo, solveException, closesByItself } from '@/services/exceptions'
import SolveExceptionDialog from '@mh/core-ui/components/SolveExceptionDialog.vue'
import { fmtDateTime } from '@/utils/format'
import PageHeader from '@/components/PageHeader.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import SilentFilterBar from '@/components/SilentFilterBar.vue'
import DataTable from '@/components/DataTable.vue'

const db = useDb(); const router = useRouter()
const source = () => (db.exceptions || []).map((e) => {
  const c = e.clientId && db.clientById(e.clientId)
  return { id: e.id, e, type: e.type, text: e.text, record: c ? clientName(c) : '—', clientId: c ? c.id : null, at: e.at, act: '', status: e.resolved ? 'Solved' : 'Open', solved: e.resolved ? `Solved ${fmtDateTime(e.resolvedAt)}${e.resolvedBy && db.userById(e.resolvedBy) ? ` by ${db.userById(e.resolvedBy).name}` : ''}${e.note ? `: ${e.note}` : ''}` : '' }
})
const L = useList(source, { searchKeys: ['type', 'text', 'record'], defaultSort: { key: 'at', dir: 'desc' } })
const types = [...new Set((db.exceptions || []).map((e) => e.type))].sort()
const quick = [{ key: 'status', label: 'Status', options: ['Open', 'Solved'] }, { key: 'type', label: 'Type', options: types }]
const columns = [{ key: 'type', label: 'Type', width: '200px' }, { key: 'text', label: 'Detail', width: '380px' }, { key: 'record', label: 'Record' }, { key: 'at', label: 'Raised' }, { key: 'status', label: 'Status' }, { key: 'act', label: '', width: '150px', align: 'right' }]
const fields = columns.filter((c) => c.label).map((c) => ({ key: c.key, label: c.label }))
const selection = ref([])
const solving = ref(null); const solveOpen = ref(false)
function openSolve(row) { solving.value = row; solveOpen.value = true }
async function solve(v) { await solveException(solving.value.id, v); toast.success('Marked as solved') }
</script>
<template>
  <div class="flex h-full flex-col">
    <PageHeader :crumbs="[{ label: 'Exceptions', to: '/exceptions' }, { label: 'List', chevron: true }]" />
    <ListToolbar v-model:search="L.search.value" v-model:quick-values="L.quickValues.value" v-model:advanced="L.advanced.value" v-model:sort="L.sort.value"
      placeholder="Type, detail or record" :quick="quick" :filter-fields="fields" :sort-fields="fields" @refresh="L.refresh" />
    <SilentFilterBar v-if="L.silentIds.value" :count="L.rows.value.length" @clear="L.clearSilent" />
    <DataTable v-model:selection="selection" :columns="columns" :rows="L.rows.value" :loading="L.loading.value" empty-text="No exceptions" empty-hint="The system adds one when something needs Admin's decision."
      @row-click="(r) => r.clientId && router.push(`/record/${r.clientId}`)">
      <template #cell-type="{ row }"><span class="font-medium text-ink-gray-9">{{ row.type }}</span></template>
      <template #cell-text="{ row }"><span class="line-clamp-3 text-sm text-ink-gray-7">{{ row.text }}</span><span v-if="row.solved" class="mt-0.5 line-clamp-2 text-xs text-ink-gray-5" data-testid="exception-solved">{{ row.solved }}</span></template>
      <template #cell-at="{ row }"><span class="text-sm text-ink-gray-7">{{ fmtDateTime(row.at) }}</span></template>
      <template #cell-status="{ row }"><span :class="row.status === 'Open' ? 'text-ink-amber-7' : 'text-ink-green-7'">{{ row.status }}</span></template>
      <template #cell-act="{ row }"><span v-if="row.status === 'Open' && closesByItself(row.e)" class="text-sm text-ink-gray-5">Closes by itself</span><Button v-else-if="row.status === 'Open'" size="sm" label="Mark as solved" data-testid="exception-solve" @click.stop="openSolve(row)" /></template>
    </DataTable>
    <SolveExceptionDialog v-model:open="solveOpen" :exception="solving" :info="solving ? solveInfo(solving.e) : {}" :solve="solve" />
  </div>
</template>
