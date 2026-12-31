<script setup>
// Data tab "Jump to" (both websites; product owner, 30 Dec 2026): a searchable list of the sections, by group. The search
// also matches the fields inside a section ("PAN" finds Identity Documents) and says which field matched.
// Enter picks the first match; the chosen section is opened and scrolled to by the parent (@jump).
import { ref, computed, nextTick } from 'vue'
import { Popover, Button } from 'frappe-ui'

const props = defineProps({
  groups: { type: Array, default: () => [] }, // [{ group, options: [{ key, label, terms: [field labels] }] }]
})
const emit = defineEmits(['jump'])
const q = ref('')
const box = ref(null)
const norm = (s) => String(s || '').toLowerCase()
// matches from the start of a word: "pan" finds PAN, not "Company"
const hasWord = (text, s) => (' ' + norm(text).replace(/[^a-z0-9]+/g, ' ')).includes(' ' + s)
const shown = computed(() => {
  const s = norm(q.value.trim()).replace(/[^a-z0-9]+/g, ' ')
  if (!s) return props.groups.filter((g) => g.options.length)
  return props.groups.map((g) => ({
    group: g.group,
    options: g.options.flatMap((o) => {
      if (hasWord(o.label, s) || hasWord(g.group, s)) return [o]
      const hit = (o.terms || []).find((t) => hasWord(t, s))
      return hit ? [{ ...o, hint: hit }] : []
    }),
  })).filter((g) => g.options.length)
})
const first = computed(() => shown.value[0]?.options[0] || null)
function onOpen(o) { if (o) { q.value = ''; nextTick(() => box.value?.focus()) } }
function pick(o, close) { if (!o) return; close(); emit('jump', o.key) }
</script>
<template>
  <Popover side="bottom" align="end" @update:open="onOpen">
    <template #trigger>
      <Button variant="ghost" icon-left="lucide-list" label="Jump to" data-testid="data-jump" />
    </template>
    <template #default="{ close }">
      <div class="w-[min(18rem,calc(100vw-2rem))] p-1" data-testid="data-jump-menu">
        <div class="mb-1 flex items-center gap-1.5 rounded-4 bg-surface-gray-2 px-2">
          <span class="lucide-search size-3.5 shrink-0 text-ink-gray-5" />
          <input ref="box" v-model="q" placeholder="Search sections or fields" class="w-full border-0 bg-transparent px-0 py-1.5 text-sm placeholder:text-ink-gray-4 focus:ring-0"
            data-testid="data-jump-search" @keydown.stop @keydown.enter.prevent="pick(first, close)" @keydown.esc="close()" />
        </div>
        <div class="dms-scroll max-h-[min(26rem,60vh)] overflow-y-auto">
          <div v-for="(g, gi) in shown" :key="g.group" :class="gi ? 'mt-1 border-t border-outline-gray-1 pt-1' : ''">
            <div class="px-2 pb-0.5 pt-1.5 text-xs font-medium text-ink-gray-5">{{ g.group }}</div>
            <button v-for="o in g.options" :key="o.key" type="button" class="flex w-full flex-col rounded-4 px-2 py-1.5 text-left hover:bg-surface-gray-2 focus:bg-surface-gray-2 focus:outline-none"
              :class="q.trim() && o === first ? 'bg-surface-gray-2' : ''" :data-testid="`data-jump-${o.key}`" @click="pick(o, close)">
              <span class="text-base text-ink-gray-8">{{ o.label }}</span>
              <span v-if="o.hint" class="text-xs text-ink-gray-5">Field: {{ o.hint }}</span>
            </button>
          </div>
          <p v-if="!shown.length" class="px-2 py-3 text-sm text-ink-gray-5" data-testid="data-jump-none">No section or field matches "{{ q.trim() }}".</p>
        </div>
      </div>
    </template>
  </Popover>
</template>
