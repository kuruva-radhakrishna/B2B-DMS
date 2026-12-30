<script setup>
// Right-hand panel (D03 §2.6; GEN-012; Fig 5234 / 13881). Read-only; values change only through the Data tab.
// Quick actions: call (Phone Numbers list, Fig 5635), email, WhatsApp (greyed when nothing can be sent),
// profile (Transaction Platform, Investor only - OPEN_QUESTIONS A1/D5).
import DataSelect from '@mh/core-ui/components/DataSelect.vue'
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { Popover, Tooltip, Dropdown, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { CUSTOMER_TYPE_BY_PAN } from '@/data/masters'
import { phoneBook, startCall, windowOpen } from '@/services/calls'
import { clientName, fullName } from '@/services/lifecycle'
import { isSupervisor, isAdmin, isLndRole } from '@/services/access'
import { fmtPanelDate, fmtDate, now } from '@/utils/format'
import { money } from '@/services/portfolio'
import { ONBOARDING_ITEMS, RAN_BY, itemOf, doneCount, markOnboardingDone } from '@/services/onboarding'
import { clientMeetingsLine } from '@/services/meetings'
import { lnd } from '@/services/lnd'
import { canAddFromRecord } from '@/services/broadcasts'
import PanelBroadcastLists from '@/components/broadcast/PanelBroadcastLists.vue'
import PanelSocialLinks from './PanelSocialLinks.vue'

const props = defineProps({ client: Object, readonly: Boolean })
const emit = defineEmits(['open-tab', 'broadcast'])
const db = useDb(); const router = useRouter()
const c = computed(() => props.client)
const p = computed(() => c.value.members[0])
const openSec = ref({ primary: true, group: true, owner: true, onboarding: true })
const lndUser = computed(() => isLndRole(db.me?.role)) // ROLE-004: read-only panel, no record actions or broadcast lists
// Onboarding checklist (Registered BAs): who ran each item; the RM, TL and Admin mark Done
const ranBy = ref(lnd.isLnd() ? { intro: 'L&D', portal: 'L&D' } : { intro: 'RM', portal: 'RM' })
const canMark = computed(() => !props.readonly || lnd.canRunOnboarding(c.value)) // L&D may run onboarding items for people on tracks they run (B2B_08)
function markDone(key) { try { markOnboardingDone(c.value, key, ranBy.value[key]); toast.success('Marked Done') } catch (e) { toast.error(e.message) } }
const customerType = computed(() => { const pan = p.value.pan || p.value.extra?.pan; return pan && pan.length >= 4 ? CUSTOMER_TYPE_BY_PAN[pan[3].toUpperCase()] || '-' : '-' })
const mobiles = computed(() => p.value.contacts.filter((x) => x.mobile && !x.pendingAdd))
const nextEvent = computed(() => db.events.filter((e) => e.clientId === c.value.id && !e.cancelled && e.type !== 'Bulk Meet' && !e.meeting?.tba && e.start > now()).sort((a, b) => a.start - b.start)[0])
const meetingsLine = computed(() => clientMeetingsLine(c.value)) // DECISION-MEET-V1-12 (default, confirm)
const canCall = computed(() => !props.readonly && ['Pool', 'Prospect', 'Lead', 'Investor'].includes(c.value.stage))
const book = computed(() => phoneBook(c.value))
const showPool = computed(() => c.value.stage === 'Pool')
function dial(mobile, name, close) {
  close?.()
  try { startCall(c.value, mobile, name) } catch (e) { toast.error(e.message) }
}
const allNumbers = computed(() => book.value.flatMap((b) => b.numbers.map((n) => ({ n, name: b.name }))))
function callClick(open) { if (allNumbers.value.length === 1) dial(allNumbers.value[0].n, allNumbers.value[0].name) } // single number dials directly (D04 §2.1)
const tagClass = (t) => (t === 'PRIMARY' ? 'border-outline-blue-3 bg-surface-blue-1 text-ink-blue-7' : 'border-outline-gray-2 bg-surface-gray-1 text-ink-gray-6')

// Group member rows (docs/BROADCAST_V2.md; V2): the name and a
// "⋯" (on hover; always shown on touch screens) with Add {name} to broadcast list… · Call · Send WhatsApp. Call and
// Send WhatsApp keep their existing rules.
const canBroadcast = computed(() => canAddFromRecord(c.value.id))
function memberMenu(m) {
  const nums = m.contacts.filter((x) => x.mobile && !x.pendingAdd).map((x) => x.mobile)
  const shown = (n) => n // the record shows numbers in full, Pool too (product owner, 29 Dec 2026)
  return [
    ...(canBroadcast.value ? [{ label: `Add ${m.first_name || fullName(m)} to broadcast list…`, icon: 'lucide-megaphone', onClick: () => emit('broadcast', m.key) }] : []),
    ...nums.map((n) => ({ label: nums.length > 1 ? `Call ${shown(n)}` : 'Call', icon: 'lucide-phone', disabled: !canCall.value, onClick: () => dial(n, fullName(m)) })),
    { label: 'Send WhatsApp', icon: 'lucide-message-circle', onClick: () => emit('open-tab', 'whatsapp') },
  ].filter(() => !lndUser.value)
}
</script>
<template>
  <aside class="dms-scroll hidden w-[310px] shrink-0 overflow-y-auto border-l bg-surface-base pb-16 md:block">
    <div class="flex h-[46px] items-center border-b px-5 text-base font-medium text-ink-gray-8 tabular" title="BA Code" data-testid="panel-family-id">{{ c.cid || c.id }}</div>
    <div class="flex gap-3 border-b px-5 py-4">
      <div class="flex size-12 shrink-0 items-center justify-center rounded-6 bg-surface-gray-3 text-xl text-ink-gray-6">{{ (p.first_name || '?')[0] }}</div>
      <div class="min-w-0">
        <div class="truncate text-xl text-ink-gray-9">{{ clientName(c) }}</div>
        <div v-if="!lndUser" class="mt-2 flex gap-1.5">
          <Popover v-if="canCall && allNumbers.length > 1" align="start">
            <template #trigger><button class="flex size-8 items-center justify-center rounded-4 bg-surface-gray-2 hover:bg-surface-gray-3" title="Call"><span class="lucide-phone size-4" /></button></template>
            <template #default="{ close }">
              <div class="w-72">
                <div class="border-b px-2 pb-2 text-base font-semibold text-ink-gray-9">Phone Numbers</div>
                <div v-for="b in book" :key="b.key" class="border-b px-2 py-2 last:border-0">
                  <div class="mb-1 flex items-center justify-between"><span class="text-sm font-medium">{{ b.name }}</span><span v-if="book.length > 1" class="rounded-4 border px-1.5 text-2xs font-medium" :class="tagClass(b.tag)">{{ b.tag }}</span></div>
                  <button v-for="n in b.numbers" :key="n" class="flex w-full items-center gap-2 rounded-4 px-1 py-1 text-sm hover:bg-surface-gray-2" @click="dial(n, b.name, close)"><span class="lucide-phone size-3.5 text-ink-gray-6" />{{ n }}</button>
                </div>
              </div>
            </template>
          </Popover>
          <button v-else class="flex size-8 items-center justify-center rounded-4 bg-surface-gray-2 hover:bg-surface-gray-3 disabled:opacity-40" :disabled="!canCall" title="Call" @click="callClick"><span class="lucide-phone size-4" /></button>
          <Tooltip :text="c.stage === 'Pool' ? 'Pool records can only be called (POOL-006)' : 'Email'">
            <button class="flex size-8 items-center justify-center rounded-4 bg-surface-gray-2 hover:bg-surface-gray-3" @click="emit('open-tab', 'emails')"><span class="lucide-mail size-4" /></button>
          </Tooltip>
          <Tooltip :text="windowOpen(c) ? 'WhatsApp' : 'WhatsApp – messaging opens for 12 hours after an eligible call'">
            <button class="flex size-8 items-center justify-center rounded-4 bg-surface-gray-2 hover:bg-surface-gray-3" @click="emit('open-tab', 'whatsapp')"><span class="icon-whatsapp size-4" /></button>
          </Tooltip>
          <Tooltip :text="c.stage === 'Investor' || (c.stage === 'Unassigned' && isAdmin()) ? 'Portfolio & Insights' : 'Portfolio is available only for Registered BAs'">
            <button aria-label="Portfolio" class="flex size-8 items-center justify-center rounded-4 bg-surface-gray-2 hover:bg-surface-gray-3 disabled:opacity-40" :disabled="!(c.stage === 'Investor' || (c.stage === 'Unassigned' && isAdmin()))" @click="router.push({ path: `/record/${c.id}`, query: { tab: 'portfolio' } })"><span class="lucide-briefcase size-4" /></button>
          </Tooltip>
        </div>
      </div>
    </div>
    <!-- Primary Details -->
    <div class="px-5 py-3">
      <button class="flex w-full items-center gap-1.5 py-1 text-lg text-ink-gray-8" @click="openSec.primary = !openSec.primary"><span :class="openSec.primary ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="size-4" />Primary Details</button>
      <dl v-if="openSec.primary" class="mt-1 grid grid-cols-[110px_1fr] gap-y-2 pl-5 text-sm">
        <dt class="text-ink-gray-6">Gender</dt><dd class="text-right text-ink-gray-7">{{ p.gender || '-' }}</dd>
        <dt class="text-ink-gray-6">Mobile No.</dt>
        <dd class="space-y-1 text-right">
          <button v-for="m in mobiles" :key="m.id" class="ml-auto flex items-center gap-1 text-ink-gray-7 hover:text-ink-gray-9 disabled:cursor-default" :disabled="!canCall" @click="dial(m.mobile, fullName(p))">
            <span class="lucide-phone size-3" />{{ m.mobile }}
          </button>
        </dd>
        <PanelSocialLinks :member="p" />
        <dt class="text-ink-gray-6">Customer Type</dt><dd class="text-right text-ink-gray-7">{{ customerType }}</dd>
        <dt class="text-ink-gray-6">Language</dt><dd class="text-right text-ink-gray-7">{{ p.language || '-' }}</dd>
        <!-- risk appetite from the Data tab (Investor Behavior; DECISION-DT-04): the advisor's view, before a call -->
        <template v-if="p.extra?.risk_appetite"><dt class="text-ink-gray-6">Risk appetite</dt><dd class="text-right"><span class="rounded-full px-2 py-0.5 text-xs font-medium" :class="{ Conservative: 'bg-surface-blue-2 text-ink-blue-7', Moderate: 'bg-surface-amber-2 text-ink-amber-8', 'High (Aggressive)': 'bg-surface-red-2 text-ink-red-7' }[p.extra.risk_appetite] || 'bg-surface-gray-2 text-ink-gray-7'" data-testid="risk-pill">{{ p.extra.risk_appetite }}</span></dd></template>
        <template v-if="!showPool">
          <dt class="text-ink-gray-6">Call Status</dt><dd class="text-right text-ink-gray-7">{{ c.callStatus || '-' }}</dd>
          <dt class="text-ink-gray-6">Last Called</dt><dd class="text-right text-ink-gray-7">{{ fmtPanelDate(c.lastCallAt) }}</dd>
          <dt class="text-ink-gray-6">Event</dt><dd class="text-right text-ink-gray-7">{{ nextEvent ? fmtPanelDate(nextEvent.start) : '-' }}</dd>
          <template v-if="meetingsLine"><dt class="text-ink-gray-6">Meetings</dt><dd class="text-right text-ink-gray-7" data-testid="panel-meetings">{{ meetingsLine }}</dd></template>
        </template>
        <template v-if="c.stage === 'Investor' || c.stage === 'Unassigned'">
          <dt class="text-ink-gray-6">Inv. Status</dt><dd class="text-right text-ink-gray-7">{{ c.invStatus || '-' }}</dd>
          <dt class="text-ink-gray-6">Last Inv. Date</dt><dd class="text-right text-ink-gray-7">{{ fmtPanelDate(c.lastInvDate) }}</dd>
          <!-- PFI-002: the platform feed's figure (cached on the record); not for L&D (ROLE-004) -->
          <template v-if="!lndUser"><dt class="text-ink-gray-6">AUM</dt><dd class="text-right text-ink-gray-7" data-testid="panel-aum">{{ money(c.aum || 0) }}<div v-if="c.valuesAsOf" class="text-xs text-ink-gray-5">as of {{ fmtDate(c.valuesAsOf) }}</div></dd></template>
        </template>
      </dl>
    </div>
    <!-- Onboarding checklist -->
    <div v-if="c.stage === 'Investor'" class="border-t px-5 py-3" data-testid="panel-onboarding">
      <button class="flex w-full items-center gap-1.5 py-1 text-lg text-ink-gray-8" @click="openSec.onboarding = !openSec.onboarding"><span :class="openSec.onboarding ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="size-4" />Onboarding<span class="ml-auto text-sm text-ink-gray-5">{{ doneCount(c) }} of 2 done</span></button>
      <div v-if="openSec.onboarding" class="mt-1 space-y-3 pl-5 text-sm">
        <div v-for="i in ONBOARDING_ITEMS" :key="i.key" :data-onboarding="i.key">
          <div class="flex items-center justify-between"><span class="text-ink-gray-8">{{ i.label }}</span>
            <span class="rounded-4 px-1.5 py-0.5 text-2xs font-medium" :class="itemOf(c, i.key).state === 'Done' ? 'bg-surface-green-2 text-ink-green-7' : 'bg-surface-amber-2 text-ink-amber-8'">{{ itemOf(c, i.key).state }}</span></div>
          <dl v-if="itemOf(c, i.key).state === 'Done'" class="mt-1 grid grid-cols-[80px_1fr] gap-y-0.5 text-ink-gray-6">
            <dt>Ran by</dt><dd class="text-right text-ink-gray-7">{{ itemOf(c, i.key).ranBy || '-' }}</dd>
            <dt>Date</dt><dd class="text-right text-ink-gray-7">{{ fmtPanelDate(itemOf(c, i.key).at) }}</dd>
          </dl>
          <div v-else-if="canMark" class="mt-1 flex items-center gap-2">
            <div class="min-w-0 flex-1"><DataSelect v-model="ranBy[i.key]" :options="RAN_BY.map((r) => ({ label: `Ran by ${r}`, value: r }))" compact :clearable="false" :aria-label="i.label + ' ran by'" /></div>
            <button class="rounded-4 bg-surface-gray-2 px-2 py-1 text-sm hover:bg-surface-gray-3" @click="markDone(i.key)">Mark Done</button>
          </div>
        </div>
      </div>
    </div>
    <!-- Group: B2B has no group members (29 Dec 2026); shown only if a record still had some -->
    <div v-if="c.members.length > 1" class="border-t px-5 py-3">
      <button class="flex w-full items-center gap-1.5 py-1 text-lg text-ink-gray-8" @click="openSec.group = !openSec.group"><span :class="openSec.group ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="size-4" />Group</button>
      <div v-if="openSec.group" class="mt-1 space-y-3 pl-5 text-sm">
        <dl v-for="m in c.members.slice(1)" :key="m.key" class="group/m grid grid-cols-[110px_1fr] gap-y-1.5" :data-member="fullName(m)">
          <dt class="text-ink-gray-6">Name</dt>
          <dd class="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-right text-ink-gray-8"><span>{{ fullName(m) }}</span><Dropdown v-if="!lndUser" :options="memberMenu(m)" align="end"><button type="button" class="flex size-5 items-center justify-center rounded-4 text-ink-gray-6 hover:bg-surface-gray-2 hover:text-ink-gray-9 focus-visible:opacity-100 group-hover/m:opacity-100 data-[state=open]:opacity-100 [@media(hover:hover)]:opacity-0" :aria-label="`Actions for ${fullName(m)}`" data-testid="member-more"><span class="lucide-ellipsis size-4" /></button></Dropdown></dd>
          <dt class="text-ink-gray-6">RWP</dt><dd class="text-right text-ink-gray-7">{{ m.relationship }}</dd>
          <dt class="text-ink-gray-6">Mobile No.</dt>
          <dd class="space-y-1 text-right"><button v-for="x in m.contacts.filter((x) => !x.pendingAdd)" :key="x.id" class="ml-auto flex items-center gap-1 text-ink-gray-7 disabled:cursor-default" :disabled="!canCall" @click="dial(x.mobile, fullName(m))"><span class="lucide-phone size-3" />{{ x.mobile }}</button></dd>
          <PanelSocialLinks :member="m" />
        </dl>
        <p v-if="c.members.length < 2" class="text-ink-gray-5">No group members.</p>
      </div>
    </div>
    <PanelBroadcastLists v-if="c.stage !== 'Pool' && !lndUser" :client="c" @add="emit('broadcast', '')" />
    <!-- Ownership (supervisors and Admin, GEN-006; Original Source is Admin only): Assigned To is in the record header; Data Code and Source IS stay here -->
    <div v-if="(isSupervisor() || isAdmin()) && c.stage === 'Investor'" class="border-t px-5 py-3">
      <button class="flex w-full items-center gap-1.5 py-1 text-lg text-ink-gray-8" @click="openSec.owner = !openSec.owner"><span :class="openSec.owner ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="size-4" />Ownership</button>
      <dl v-if="openSec.owner" class="mt-1 grid grid-cols-[110px_1fr] gap-y-2 pl-5 text-sm">
        <dt class="text-ink-gray-6">Book Code</dt><dd class="text-right text-ink-gray-7">{{ c.dataCode || '-' }}</dd>
        <dt class="text-ink-gray-6">Source RM</dt><dd class="text-right text-ink-gray-7">{{ db.userById(c.sourceIs)?.name || '-' }}<div v-if="db.userById(c.sourceIs)" class="text-xs tabular text-ink-gray-5">{{ db.userById(c.sourceIs).mhf_id }}</div></dd>
        <template v-if="isAdmin()"><dt class="text-ink-gray-6">Original Source</dt><dd class="text-right text-ink-gray-7" data-testid="original-source">{{ c.originalSource || 'Not available' }}</dd></template>
      </dl>
    </div>
  </aside>
</template>
