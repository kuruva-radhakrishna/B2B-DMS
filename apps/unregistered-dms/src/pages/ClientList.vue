<script setup>
// Prospects / Leads / Registered BAs lists (D02 §4.4; X03 PROSPECT; Fig 8069; split prompt §6.4).
// Prospects / Leads: default sort Rem. Days ascending (PL-007). Supervisor-only columns for TL+ (GEN-006).
// B2B: no family concept (P2a): "Registered BAs" is a read-only list of the Registered markers (route /investor-family kept
// internally): Client ID · Name · Members · Registered from · Registered On · Registered By. No timers, no bulk actions,
// nothing to call or message. Admin sees all, an RM the ones they registered, TL+ their team's.
import { earliestPer } from '@mh/core-ui/byId.js'
import { computed, ref, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { Button, dialog, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { useList } from '@/composables/useList'
import { PRODUCT_INTEREST, productWords, LANGUAGES } from '@/data/masters'
import { visibleUserIds, isSupervisor, isAdmin, hasSwitch } from '@/services/access'
import { clientName, fullName, primaryMobile, remDays, cityState, moveManyToLead, adminJunk, adminAssign, adminRelease } from '@/services/lifecycle'
import JunkDialog from '@/components/modals/JunkDialog.vue'
import { myPendingApprovals } from '@/services/approvals'
import { fmtDateTime, fmtDate, fmtMobile, now, maskPhoneX, maskId } from '@/utils/format'
import { isFullyConverted, detailsHidden, investorTag, MASK } from '@/services/family'
import PageHeader from '@/components/PageHeader.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import DataTable from '@/components/DataTable.vue'
import UserChip from '@/components/UserChip.vue'
import StatusDot from '@/components/StatusDot.vue'
import SilentFilterBar from '@/components/SilentFilterBar.vue'
import TagFilter from '@/components/tags/TagFilter.vue'
import BulkTag from '@/components/tags/BulkTag.vue'
import TagDots from '@mh/core-ui/components/TagDots.vue'
import { myTagIndex, tagsOf, isTagSection } from '@/services/tags'
import { lnd } from '@/services/lnd'
import { tagFilterMatch } from '@mh/core-ui/clients/tags.js'
import PersonFormModal from '@/components/modals/PersonFormModal.vue'
import AdvisorPicker from '@/components/modals/AdvisorPicker.vue'
import AddToListDialog from '@/components/broadcast/AddToListDialog.vue'
import { useBroadcastAdd } from '@/composables/useBroadcastAdd'

const props = defineProps({ stage: String })
const db = useDb(); const router = useRouter(); const route = useRoute()
const short = Object.fromEntries(PRODUCT_INTEREST.map((p) => [p.key, p.short]))
const title = { Prospect: 'Prospects', Lead: 'Leads', Registered: 'Registered BAs' }[props.stage]
const isFamily = props.stage === 'Registered' // B2B: no family concept (P2a): true only for the read-only Registered list

// each client's next event / scheduled deal, worked out once per list build (thousands of rows)
const nextEvents = () => { const t = now(); return earliestPer(db.events, (e) => e.clientId, (e) => e.start, (e) => !e.cancelled && e.type !== 'Bulk Meet' && e.start > t) } // bulk meet interest is not an event (10 Dec 2026)
const DAY = 86400000
/** A row's tags: the signed-in person's own (personal, DECISION-ST-04); "Tag" sorts by the first one, untagged last. */
const tagFields = (c, ix) => { const t = tagsOf(c, ix); return { tags: t, tagIds: t.map((x) => x.id), tagNames: t.map((x) => x.name).join(', '), tagSort: t[0] ? t[0].name.toLowerCase() : null } }
const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const daysAgo = (t) => (t ? Math.round((sod(Date.now()) - sod(t)) / DAY) : null) // calendar days
const source = () => {
  const ids = visibleUserIds(); const next = nextEvents(); const tix = myTagIndex()
  // Registered: Admin sees all, an RM the ones they registered (registeredBy), TL+ their team's
  const taught = lnd.participantIds() // X04: L&D lists show participants, read-only
  return db.clients.filter((c) => c.stage === props.stage && (isAdmin() || taught.has(c.id) || ids.includes(isFamily ? c.registeredBy || c.assignedTo : c.assignedTo))).map((c) => {
    return {
    lastCalledDays: daysAgo(c.lastCallAt),
    id: c.id, c, ...tagFields(c, tix), name: clientName(c), mobile: primaryMobile(c), firm: c.members[0].extra?.firm_name || '-', arn: maskId(c.members[0].extra?.arn || '-'), rawArn: c.members[0].extra?.arn || '', primaryInvestor: detailsHidden(c, c.members[0]), invTag: investorTag(c.members[0]), language: c.members[0].language || '-',
    familyId: c.familyId, convertedOn: c.registeredAt || c.convertedAt || null, fully: isFullyConverted(c),
    clientId: c.id, registeredFrom: c.registeredFromStage || '-', registeredBy: c.registeredBy || c.assignedTo,
    total: c.members.length, allNames: c.members.map(fullName).join(' '),
    product: productWords(c.members[0]), productKeys: c.members[0].product || [],
    callStatus: c.callStatus, lastCalled: c.lastCallAt, event: next.get(c.id) || null, rem: remDays(c),
    assignedTo: c.assignedTo, assignedName: db.userById(c.assignedTo)?.name, city: c.members[0].addresses?.[0]?.city, cityState: cityState(c),
  }
  })
}
const L = useList(source, {
  searchKeys: isFamily ? ['allNames', 'clientId'] : ['name', 'mobile', 'familyId', 'firm', 'rawArn'],
  defaultSort: isFamily ? { key: 'convertedOn', dir: 'desc' } : { key: 'rem', dir: 'asc' },
  quickMatch: {
    tags: (r, v) => tagFilterMatch(r.tagIds, v), // Tags filter (§5.4): any / all of the picked tags, or No tag
    product: (r, v) => r.productKeys.includes(v), fully: (r, v) => (v === 'Yes') === r.fully,
    convertedOn: (r, v) => r.convertedOn && r.convertedOn >= v.from && r.convertedOn <= v.to,
    lastCalled: (r, v) => r.lastCalled && r.lastCalled >= v.from && r.lastCalled <= v.to,
    event: (r, v) => r.event && r.event >= v.from && r.event <= v.to,
  },
})
const { search, quickValues, advanced, sort, rows, silentIds, clearSilent, openRecord, loading, refresh } = L
// Last Called (Prospects and Leads; product owner, 23 Nov 2026): the date, then how many days ago (amber over 30 days, red over 60: the business periods)
const ageClass = (d) => (d > 60 ? 'text-ink-red-6' : d > 30 ? 'text-ink-amber-7' : 'text-ink-gray-5')
const ageText = (d) => (d === 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`)
// date-filter presets: Last Called in the 30 / 60 / 90-day business periods, Upcoming Event looking ahead (plus Custom)
const sodNow = () => sod(Date.now())
const LAST_CALLED = {
  d30: ['Within 30 days', () => [sodNow() - 30 * DAY, sodNow() + DAY - 1]],
  d60: ['31 - 60 days ago', () => [sodNow() - 60 * DAY, sodNow() - 31 * DAY + DAY - 1]],
  d90: ['61 - 90 days ago', () => [sodNow() - 90 * DAY, sodNow() - 61 * DAY + DAY - 1]],
  over90: ['Over 90 days ago', () => [0, sodNow() - 91 * DAY + DAY - 1]],
}
const UPCOMING = {
  today: ['Today', () => [Date.now(), sodNow() + DAY - 1]],
  next7: ['Next 7 days', () => [Date.now(), sodNow() + 7 * DAY - 1]],
  next30: ['Next 30 days', () => [Date.now(), sodNow() + 30 * DAY - 1]],
}

const assignedQuick = () => ({ key: 'assignedTo', label: 'Assigned to', multiple: true, searchable: true, options: db.users.filter((u) => visibleUserIds().includes(u.id) && u.role !== 'Admin').map((u) => ({ label: u.name, sub: u.mhf_id, value: u.id })) })
const quick = computed(() => {
  // Registered BAs (read-only): Registered On, and Registered By for Admin / TL+
  if (isFamily) return [
    { key: 'convertedOn', label: 'Registered On', date: true },
    ...(isSupervisor() ? [{ key: 'registeredBy', label: 'Registered By', multiple: true, searchable: true, options: db.users.filter((u) => visibleUserIds().includes(u.id) && u.role !== 'Admin').map((u) => ({ label: u.name, sub: u.mhf_id, value: u.id })) }] : []),
  ]
  return [
    { key: 'language', label: 'Language', multiple: true, searchable: true, options: LANGUAGES },
    { key: 'product', label: 'Product Interest', multiple: true, options: PRODUCT_INTEREST.map((p) => ({ label: p.label, value: p.key })) },
    { key: 'callStatus', label: 'Call Status', options: ['Followup', 'Bulk meet', 'Not Interested', 'Wrong Number', 'Disconnected'] },
    ...(isSupervisor() ? [assignedQuick()] : []),
  ]
})
const baseColumns = computed(() => {
  const sup = isSupervisor()
  if (isFamily) return [
    { key: 'clientId', label: 'Client ID' }, { key: 'name', label: 'Name', width: '220px' }, { key: 'total', label: 'Members', align: 'right' },
    { key: 'registeredFrom', label: 'Registered from' }, { key: 'convertedOn', label: 'Registered On' },
    ...(sup ? [{ key: 'registeredBy', label: 'Registered By' }] : []),
  ]
  return [
    { key: 'name', label: 'Name', width: '190px' }, { key: 'firm', label: 'Firm' }, { key: 'mobile', label: 'Mobile No.' }, { key: 'arn', label: 'ARN' }, { key: 'language', label: 'Language' }, { key: 'product', label: 'Product Interest' },
    { key: 'callStatus', label: 'Last Call Status' }, { key: 'lastCalled', label: 'Last Called' }, { key: 'event', label: 'Upcoming Event' }, { key: 'rem', label: 'Rem. Days', align: 'right' },
    ...(sup ? [{ key: 'assignedTo', label: 'Assigned to' }] : []),
  ]
})
// broadcasts (§3): a trailing cell for the rows still highlighted after an add (primary has no WhatsApp number)
const columns = computed(() => [...baseColumns.value, ...(bc.anyFlagged.value ? [{ key: 'bcNoWa', label: '' }] : [])])
const filterFields = computed(() => [...baseColumns.value.map((c) => ({ key: c.key === 'assignedTo' ? 'assignedName' : c.key, label: c.label })), { key: 'tagNames', label: 'Tags' }])
const sortFields = computed(() => [...baseColumns.value.map((c) => ({ key: c.key, label: c.label })), { key: 'tagSort', label: 'Tag' }])
const statusTheme = { Followup: 'blue', 'Not Interested': 'red', Disconnected: 'gray', 'Wrong Number': 'amber' }
const remClass = (d) => (d <= 7 ? 'text-ink-red-6 font-semibold' : d <= 30 ? 'text-ink-amber-7' : '')

// Create Prospect (PL-001; D06 §9.6 switch "Create Prospect")
const canCreate = computed(() => props.stage === 'Prospect' && hasSwitch('create_prospect'))
const createOpen = ref(false)
// Approver: pending New Prospect requests (N-21 opens review mode)
const reviewReq = ref(null); const reviewOpen = ref(false)
const pendingNew = computed(() => (props.stage === 'Prospect' ? myPendingApprovals().filter((a) => a.category === 'New Prospect') : []))
function openReview(req) { reviewReq.value = req; reviewOpen.value = true }
watch(() => route.query.review, (id) => { const r = id && db.approvals.find((a) => a.id === id); if (r) openReview(r) }) // also when this list is already open
onMounted(() => { if (route.query.review) { const r = db.approvals.find((a) => a.id === route.query.review); if (r) openReview(r) } })
const myRequests = computed(() => db.approvals.filter((a) => a.category === 'New Prospect' && a.requestedBy === db.sessionUserId && a.status === 'Pending'))
// the approval banners close with × (10 Dec 2026): hidden for this session until a new request comes in
const hiddenBanners = ref((() => { try { return JSON.parse(sessionStorage.getItem('dms-banners-hidden') || '{}') } catch { return {} } })())
const bannerKey = (list) => list.map((r) => r.id).sort().join(',')
const bannerShown = (name, list) => list.length > 0 && hiddenBanners.value[name] !== bannerKey(list)
function hideBanner(name, list) { hiddenBanners.value = { ...hiddenBanners.value, [name]: bannerKey(list) }; try { sessionStorage.setItem('dms-banners-hidden', JSON.stringify(hiddenBanners.value)) } catch { /* storage blocked */ } }

// Admin bulk actions (X04 BULK_ACTIONS, D06 §6.2.1)
const selection = ref([])
// tags (docs/SEARCH_TAGS_DATA.md): each row carries the signed-in person's own tags; Tag… in the selection bar
const tagOpen = ref(false)
const tagItem = () => (isTagSection(props.stage) ? [{ label: 'Tag…', icon: 'lucide-tag', onClick: () => (tagOpen.value = true) }] : [])
// Broadcasts (docs/BROADCAST_V2.md; V2): everyone picks rows here to add their primaries to a broadcast list, from the
// selection bar's "⋯" (first item); Admin's bulk actions follow it in the same menu
const bc = useBroadcastAdd(selection, L)
const pickOpen = ref(false)
function bulkReassign(advisorId) {
  try { adminAssign(selection.value, advisorId); toast.success(`${selection.value.length} record(s) assigned to ${db.userById(advisorId).name}`); selection.value = [] }
  catch (e) { toast.error(e.message) }
}
const junkOpen = ref(false)
function doJunk(comment) { try { adminJunk(selection.value, comment); toast.success('Moved to Junk'); selection.value = [] } catch (e) { toast.error(e.message) } }
// D02 §4.12 (Prospects/Leads: assign, move Prospects to Lead, release, Junk). Registered BAs: read-only, no bulk actions (P2a)
const bcItem = { label: 'Add to broadcast list', icon: 'lucide-megaphone', onClick: () => bc.start() }
const bulkMenu = computed(() => isFamily ? [] : [bcItem, ...tagItem(), ...(!isAdmin() ? [] : [
  { label: 'Assign to', icon: 'lucide-user-plus', onClick: () => (pickOpen.value = true) },
  ...(props.stage === 'Prospect' ? [{ label: 'Move to Lead', icon: 'lucide-arrow-right', onClick: () => { try { moveManyToLead(selection.value); toast.success('Moved to Lead'); selection.value = [] } catch (e) { toast.error(e.message) } } }] : []),
  { label: 'Release to Pool', icon: 'lucide-undo-2', onClick: () => dialog.confirm({ title: 'Release to Pool?', message: `${selection.value.length} record(s) will return to the Pool.`, onConfirm: () => { try { adminRelease(selection.value); toast.success('Released to Pool'); selection.value = [] } catch (e) { toast.error(e.message) } } }) },
  { label: 'Junk', icon: 'lucide-trash-2', theme: 'red', onClick: () => (junkOpen.value = true) },
])])
</script>
<template>
  <div class="flex h-full flex-col">
    <PageHeader :crumbs="[{ label: title, to: route.path }, { label: 'List', chevron: true }]">
      <template #right>
        <Button v-if="canCreate" variant="solid" icon-left="lucide-plus" label="Create" @click="createOpen = true" />
      </template>
    </PageHeader>
    <div v-if="bannerShown('pending', pendingNew)" class="flex flex-wrap items-center gap-2 border-b bg-surface-amber-1 px-5 py-2 text-sm text-ink-amber-8" data-testid="banner-pending">
      <span class="lucide-badge-check size-4" />{{ pendingNew.length }} new Prospect request(s) pending your approval:
      <Button v-for="r in pendingNew" :key="r.id" size="sm" :label="`Review ${r.payload.client.members[0].first_name}`" @click="openReview(r)" />
      <button type="button" class="ml-auto rounded-4 p-1 hover:bg-surface-amber-2" aria-label="Close" title="Not now" data-testid="banner-close" @click="hideBanner('pending', pendingNew)"><span class="lucide-x block size-4" /></button>
    </div>
    <div v-if="bannerShown('mine', myRequests)" class="flex flex-wrap items-center gap-2 border-b bg-surface-gray-1 px-5 py-1.5 text-sm text-ink-gray-6">
      <span class="lucide-hourglass size-3.5" />Your Prospect requests awaiting approval:
      <button v-for="r in myRequests" :key="r.id" class="underline" @click="openReview(r)">{{ r.payload.client.members[0].first_name }}</button>
      <button type="button" class="ml-2 underline" data-testid="all-requests" @click="router.push('/approvals')">See all requests</button>
      <button type="button" class="ml-auto rounded-4 p-1 hover:bg-surface-gray-3" aria-label="Close" title="Not now" @click="hideBanner('mine', myRequests)"><span class="lucide-x block size-3.5" /></button>
    </div>
    <ListToolbar v-model:search="search" v-model:quick-values="quickValues" v-model:advanced="advanced" v-model:sort="sort"
      placeholder="Search Name or Mobile" :quick="quick" :filter-fields="filterFields" :sort-fields="sortFields" @refresh="refresh">
      <template #extra><TagFilter v-if="isTagSection(stage)" :model-value="quickValues.tags" :section="stage" @update:model-value="(x) => (quickValues = { ...quickValues, tags: x })" /></template>
    </ListToolbar>
    <SilentFilterBar v-if="silentIds" :count="rows.length" @clear="clearSilent" />
    <DataTable :bulk-options="bulkMenu" v-model:selection="selection" :columns="columns" :rows="rows" :loading="loading" :selectable="!isFamily" :row-class="bc.rowClass"
      :empty-text="`No ${title.toLowerCase()} found`" @row-click="openRecord">
      <template #bulk><BulkTag v-if="isTagSection(stage)" v-model:open="tagOpen" :selection="selection" :section="stage" @done="selection = []" /></template>
      <template #cell-name="{ row }"><span class="flex min-w-0 items-center gap-2" data-testid="name-cell"><span class="flex items-center"><UserChip :name="row.name" /><span class="sr-only">{{ row.name }}</span><span v-if="row.invTag && !isFamily" class="ml-1.5 whitespace-nowrap rounded-4 border border-outline-green-3 bg-surface-green-1 px-1 text-2xs font-semibold text-ink-green-7">{{ row.invTag }}</span></span><TagDots :tags="row.tags" /></span></template>
      <template #cell-mobile="{ row }"><span class="tabular" :class="row.primaryInvestor && 'text-ink-gray-5'">{{ row.primaryInvestor ? MASK : maskPhoneX(row.mobile) }}</span></template>
      <template #cell-arn="{ row }"><span class="tabular text-ink-gray-7">{{ row.arn }}</span></template>
      <template #cell-familyId="{ row }"><span class="tabular text-ink-gray-7">{{ row.familyId }}</span></template>
      <template #cell-clientId="{ row }"><span class="tabular text-ink-gray-7">{{ row.clientId }}</span></template>
      <template #cell-total="{ row }"><span class="tabular text-ink-gray-7">{{ row.total }}</span></template>
      <template #cell-registeredFrom="{ row }"><span class="text-sm text-ink-gray-7">{{ row.registeredFrom }}</span></template>
      <template #cell-registeredBy="{ row }"><UserChip :user-id="row.registeredBy" /></template>
      <template #cell-convertedOn="{ row }"><span class="text-sm text-ink-gray-7">{{ row.convertedOn ? fmtDate(row.convertedOn) : '-' }}</span></template>
      <template #cell-product="{ row }"><span class="text-ink-gray-7">{{ row.product || '-' }}</span></template>
      <template #cell-callStatus="{ row }"><StatusDot :label="row.callStatus" :theme="statusTheme[row.callStatus]" /></template>
      <template #cell-lastCalled="{ row }">
        <span class="block leading-tight" data-testid="last-called">
          <template v-if="row.lastCalled">
            <span class="block tabular text-ink-gray-8">{{ fmtDate(row.lastCalled) }}</span>
            <span class="block text-xs" :class="ageClass(row.lastCalledDays)" :data-days="row.lastCalledDays">{{ ageText(row.lastCalledDays) }}</span>
          </template>
          <span v-else class="text-ink-gray-5">-</span>
        </span>
      </template>
      <template #cell-event="{ row }"><span class="text-sm text-ink-gray-7">{{ row.event ? fmtDateTime(row.event) : '-' }}</span></template>
      <template #cell-rem="{ row }"><span class="tabular" :class="remClass(row.rem)">{{ row.rem ?? '-' }}</span></template>
      <template #cell-assignedTo="{ row }"><UserChip :user-id="row.assignedTo" /></template>
      <template #cell-bcNoWa="{ row }">
        <span v-if="bc.isFlagged(row)" class="flex items-center gap-2 whitespace-nowrap" data-testid="bc-nowa-row">
          <span class="rounded-full bg-surface-amber-2 px-2 py-0.5 text-xs text-ink-amber-8">No WhatsApp or email</span>
          <button type="button" class="text-sm font-medium text-ink-amber-8 underline" @click.stop="bc.openData(row)">Add in Data</button>
        </span>
      </template>
    </DataTable>
    <AddToListDialog v-model:open="bc.open.value" :client-ids="bc.ids.value" @added="bc.added" />
    <PersonFormModal v-model:open="createOpen" mode="prospect" />
    <PersonFormModal v-if="reviewReq" v-model:open="reviewOpen" mode="prospect" :request="reviewReq" />
    <AdvisorPicker v-model:open="pickOpen" :count="selection.length" title="Assign to" @pick="bulkReassign" />
    <JunkDialog v-model:open="junkOpen" :count="selection.length" @confirm="doJunk" />
  </div>
</template>
