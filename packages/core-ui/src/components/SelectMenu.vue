<script setup>
// Styled dropdown that replaces the browser's own <select> list (29 Dec 2026: the native list showed a bright blue
// highlight and OS fonts). Same job as a select: v-model holds the chosen option, '' = nothing chosen.
// The list is placed with position:fixed so cards with overflow:hidden never clip it; it closes on scroll/resize.
import { ref, computed, nextTick, onBeforeUnmount } from 'vue'
const props = defineProps({
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'Select' },
  disabled: Boolean,
  error: Boolean,
  compact: Boolean,
  clearable: { type: Boolean, default: true },
})
const model = defineModel()
const open = ref(false)
const active = ref(-1)
const btn = ref(null)
const list = ref(null)
const pos = ref({})
// a chosen value can be cleared with the small x in the box (clearable)
const items = computed(() => props.options)
const label = computed(() => (model.value ? model.value : ''))

function place() {
  const r = btn.value.getBoundingClientRect()
  const room = window.innerHeight - r.bottom
  const h = Math.min(280, items.value.length * 35 + 10)
  const up = room < h + 8 && r.top > room
  pos.value = { left: `${r.left}px`, width: `${r.width}px`, maxHeight: `${Math.min(280, (up ? r.top : room) - 12)}px`, ...(up ? { bottom: `${window.innerHeight - r.top + 4}px` } : { top: `${r.bottom + 4}px` }) }
}
function show() {
  if (props.disabled || open.value) return
  place()
  open.value = true
  active.value = Math.max(0, items.value.indexOf(model.value))
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', hide)
  document.addEventListener('mousedown', onOutside, true)
  nextTick(scrollActive)
}
function hide() {
  if (!open.value) return
  open.value = false
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', hide)
  document.removeEventListener('mousedown', onOutside, true)
}
function onScroll(e) { if (!list.value?.contains(e.target)) hide() }
function onOutside(e) { if (!btn.value?.contains(e.target) && !list.value?.contains(e.target)) hide() }
function pick(o) { model.value = o; hide(); btn.value?.focus() }
function clear() { model.value = ''; hide(); btn.value?.focus() }
function scrollActive() { list.value?.querySelector(`[data-i="${active.value}"]`)?.scrollIntoView({ block: 'nearest' }) }
let typed = ''; let typedAt = 0
function onKey(e) {
  if (props.disabled) return
  const n = items.value.length
  if (!open.value) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show() }
    return
  }
  if (e.key === 'Escape') { e.preventDefault(); hide() }
  else if (e.key === 'Tab') hide()
  else if (e.key === 'ArrowDown') { e.preventDefault(); active.value = (active.value + 1) % n; scrollActive() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = (active.value - 1 + n) % n; scrollActive() }
  else if (e.key === 'Home') { e.preventDefault(); active.value = 0; scrollActive() }
  else if (e.key === 'End') { e.preventDefault(); active.value = n - 1; scrollActive() }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (active.value >= 0) pick(items.value[active.value]) }
  else if (e.key.length === 1) { // type-ahead: jump to the first option starting with what was typed
    const now = Date.now(); typed = now - typedAt > 700 ? e.key.toLowerCase() : typed + e.key.toLowerCase(); typedAt = now
    const i = items.value.findIndex((o) => o && String(o).toLowerCase().startsWith(typed))
    if (i >= 0) { active.value = i; scrollActive() }
  }
}
onBeforeUnmount(hide)
</script>
<template>
  <div class="relative">
    <button ref="btn" type="button" :disabled="disabled" role="combobox" aria-haspopup="listbox" :aria-expanded="open"
      :class="['flex w-full items-center justify-between gap-2 rounded-4 border bg-surface-base px-3 text-left text-ink-gray-8 transition-colors focus:outline-none',
        compact ? 'h-[30px] text-sm' : 'h-[34px] text-base',
        error ? 'border-outline-red-3' : open ? 'border-outline-gray-4' : 'border-outline-gray-2 hover:border-outline-gray-3 focus-visible:border-outline-gray-4',
        disabled && '!cursor-default !bg-surface-gray-1 !text-ink-gray-6 hover:!border-outline-gray-2']"
      @click="open ? hide() : show()" @keydown="onKey">
      <span :class="['truncate', !label && 'text-ink-gray-4']">{{ label || (compact ? '' : placeholder) }}</span>
      <span class="flex shrink-0 items-center gap-0.5">
        <span v-if="clearable && label && !disabled" role="button" tabindex="-1" aria-label="Clear" title="Clear"
          class="lucide-x flex size-4 items-center justify-center rounded-full text-ink-gray-4 hover:text-ink-gray-8" data-select-clear @click.stop="clear" />
        <span v-if="!disabled" :class="['lucide-chevron-down size-4 text-ink-gray-5 transition-transform duration-150', open && 'rotate-180']" />
      </span>
    </button>
    <Teleport to="body">
      <ul v-if="open" ref="list" role="listbox" :style="pos"
        class="select-menu-pop fixed z-[1000] space-y-px overflow-y-auto rounded-lg border border-outline-gray-2 bg-surface-base p-1 shadow-[0_10px_30px_-8px_rgba(0,0,0,0.18),0_2px_6px_rgba(0,0,0,0.06)]" @keydown="onKey">
        <li v-for="(o, i) in items" :key="o" :data-i="i" role="option" :aria-selected="o === model"
          :class="['flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-[7px] text-base transition-colors',
            i === active ? 'bg-surface-gray-2 text-ink-gray-9' : 'text-ink-gray-7',
            o === model && 'font-medium !text-ink-gray-9']"
          @mouseenter="active = i" @mousedown.prevent @click="pick(o)">
          <span class="truncate">{{ o }}</span>
          <span v-if="o === model" class="lucide-check size-4 shrink-0 text-ink-gray-9" />
        </li>
        <li v-if="!items.length" class="px-2.5 py-1.5 text-sm text-ink-gray-5">No options</li>
      </ul>
    </Teleport>
  </div>
</template>
<style>
.select-menu-pop { animation: select-menu-in 0.12s ease-out; }
@keyframes select-menu-in { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
</style>