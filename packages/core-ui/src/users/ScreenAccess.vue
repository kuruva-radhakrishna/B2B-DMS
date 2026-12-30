<script setup>
// Screen Access Privileges (Figma Edit User): one tab per website, group headers with a master toggle, and rows with a
// description and an Enabled / Disabled pill. Screens come from users/screens.js, switches from users/rules.js.
import { ref, computed } from 'vue'
import { Switch, Button } from 'frappe-ui'
import { SWITCHES, isNA, defaultOf, defaultSwitches } from './rules.js'
import { SITES, SCREENS, screenKey, screenApplies, screenDefault } from './screens.js'

const props = defineProps({
  role: { type: String, required: true },
  switches: { type: Object, required: true }, // { dms, wa_template, ... }
  screens: { type: Object, required: true }, // { 'scr:Site:key': bool }
  table: { type: Object, default: () => ({}) }, // sub-type defaults
  serverAccess: { type: String, default: 'Both' },
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['set', 'restore'])
const tab = ref('Unregistered')

const SWITCH_GROUPS = [
  { key: 'wa', label: 'WhatsApp Communication', keys: ['wa_template', 'wa_custom', 'wa_document'] },
  { key: 'em', label: 'Email Communication', keys: ['email_template', 'email_custom'] },
  { key: 'rec', label: 'Records', keys: ['create_prospect', 'play_recordings'] },
  { key: 'meet', label: 'Meets', keys: ['create_meet', 'bulk_invites'] },
  { key: 'lndm', label: 'L&D Management', keys: ['lnd_manage'] },
]
const off = computed(() => props.readonly || !props.switches.dms)
function switchRow(key) {
  const s = SWITCHES.find((x) => x.key === key); const na = isNA(props.role, key)
  const on = !na && !!props.switches[key]
  return { id: key, label: s.label, desc: s.desc, na, on, personal: !na && on !== defaultOf(props.role, key, props.table), testid: `switch-${key}` }
}
function screenRow(site, x) {
  const id = screenKey(site, x.key); const na = !screenApplies(props.role, x)
  const on = !na && props.screens[id] !== false
  return { id, label: x.label, desc: x.desc, na, on, personal: !na && on !== !!screenDefault(props.role, id, props.table), testid: `screen-${site}-${x.key}` }
}
const groups = computed(() => [
  ...SCREENS[tab.value].map((g) => ({ key: g.key, label: g.label, rows: g.items.map((x) => screenRow(tab.value, x)) })),
  ...SWITCH_GROUPS.map((g) => ({ key: g.key, label: g.label, shared: true, rows: g.keys.map(switchRow) })),
])
const groupOn = (g) => g.rows.some((r) => !r.na) && g.rows.every((r) => r.na || r.on)
const setGroup = (g, v) => g.rows.filter((r) => !r.na).forEach((r) => emit('set', r.id, v))
function restore() { emit('restore', { switches: { ...defaultSwitches(props.role, props.table), create_meeting_link: props.switches.create_meeting_link } }) }
const noAccess = computed(() => props.serverAccess !== 'Both' && props.serverAccess !== tab.value)
</script>

<template>
  <div class="rounded-6 border bg-surface-base p-3" data-testid="screen-access">
    <div class="flex flex-wrap items-center justify-between gap-2 border-b">
      <div class="flex">
        <button v-for="s in SITES" :key="s.key" type="button" class="-mb-px border-b-2 px-3 py-2 text-base" :class="tab === s.key ? 'border-outline-blue-3 font-semibold text-ink-gray-9' : 'border-transparent text-ink-gray-6 hover:text-ink-gray-8'" :data-testid="`access-tab-${s.key}`" @click="tab = s.key">{{ s.label }}</button>
      </div>
      <Button v-if="!readonly" size="sm" variant="ghost" label="Restore defaults" data-testid="access-restore" @click="restore" />
    </div>
    <div class="flex items-center justify-between gap-3 px-2 py-2.5">
      <div><div class="text-base font-medium text-ink-gray-9">DMS access</div><div class="text-sm text-ink-gray-5">Main switch: off means no screen and no action on either website.</div></div>
      <Switch :model-value="!!switches.dms" :disabled="readonly" @update:model-value="(v) => emit('set', 'dms', v)" />
    </div>
    <p v-if="noAccess" class="mb-2 rounded-4 bg-surface-amber-2 px-3 py-1.5 text-sm text-ink-amber-8">Server access is {{ serverAccess }} only, so this website can't be opened by this person.</p>
    <div v-for="g in groups" :key="`${tab}-${g.key}`" class="mb-2">
      <div class="flex items-center gap-3 rounded-4 bg-surface-gray-2 px-3 py-1.5">
        <span class="text-base font-medium text-ink-gray-9">{{ g.label }}</span>
        <Switch :model-value="groupOn(g)" :disabled="off || g.rows.every((r) => r.na)" :aria-label="`All ${g.label}`" @update:model-value="(v) => setGroup(g, v)" />
        <span v-if="g.shared" class="ml-auto text-xs text-ink-gray-5">Applies to both websites</span>
      </div>
      <div v-for="r in g.rows" :key="r.id" class="flex items-center justify-between gap-3 px-3 py-2" :class="(r.na || !switches.dms) && 'opacity-50'">
        <div class="min-w-0">
          <div class="text-base text-ink-gray-9">{{ r.label }}</div>
          <div class="text-sm text-ink-gray-5">{{ r.desc }}</div>
          <div v-if="!r.na" class="text-xs" :class="r.personal ? 'text-ink-amber-7' : 'text-ink-gray-4'">{{ r.personal ? 'Personal setting' : 'Sub-type default' }}</div>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <span class="rounded-full px-2 py-0.5 text-xs" :class="r.on ? 'bg-surface-green-2 text-ink-green-6' : 'bg-surface-gray-2 text-ink-gray-6'">{{ r.na ? 'Not applicable' : r.on ? 'Enabled' : 'Disabled' }}</span>
          <Switch :model-value="r.on" :disabled="off || r.na" :aria-label="r.label" :data-testid="r.testid" @update:model-value="(v) => emit('set', r.id, v)" />
        </div>
      </div>
    </div>
  </div>
</template>
