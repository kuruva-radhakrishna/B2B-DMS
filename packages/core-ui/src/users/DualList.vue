<script setup>
// Dueling list (Figma "IP Address"): Available on the left, Selected on the right, arrows to move and reorder.
import { ref, computed } from 'vue'

const props = defineProps({ modelValue: { type: Array, default: () => [] }, options: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const left = ref([]); const right = ref([])
const available = computed(() => props.options.filter((o) => !props.modelValue.includes(o.id) && !o.inactive))
const selected = computed(() => props.modelValue.map((id) => props.options.find((o) => o.id === id) || { id, label: id }))
const toggle = (list, id) => { const i = list.indexOf(id); i < 0 ? list.push(id) : list.splice(i, 1) }
const add = (ids) => { if (!props.disabled && ids.length) emit('update:modelValue', [...props.modelValue, ...ids]); left.value = [] }
const remove = (ids) => { if (!props.disabled && ids.length) emit('update:modelValue', props.modelValue.filter((id) => !ids.includes(id))); right.value = [] }
function move(step) {
  const list = [...props.modelValue]
  const order = step < 0 ? list.map((_, i) => i) : list.map((_, i) => list.length - 1 - i)
  for (const i of order) { const j = i + step; if (right.value.includes(list[i]) && j >= 0 && j < list.length && !right.value.includes(list[j])) [list[i], list[j]] = [list[j], list[i]] }
  emit('update:modelValue', list)
}
const itemClass = (on) => (on ? 'bg-surface-blue-2 text-ink-blue-7' : 'text-ink-gray-8 hover:bg-surface-gray-2')
const arrow = 'rounded-4 p-1 text-ink-blue-7 hover:bg-surface-gray-2'
</script>

<template>
  <div class="flex items-start gap-1" data-testid="dual-list">
    <div class="min-w-0 flex-1">
      <div class="mb-1 text-sm text-ink-gray-5">Available</div>
      <ul class="h-36 overflow-y-auto rounded-5 border py-1">
        <li v-for="o in available" :key="o.id"><button type="button" class="w-full truncate px-3 py-1.5 text-left text-sm" :class="itemClass(left.includes(o.id))" @click="toggle(left, o.id)" @dblclick="add([o.id])">{{ o.label }}</button></li>
        <li v-if="!available.length" class="px-3 py-1.5 text-sm text-ink-gray-4">None</li>
      </ul>
    </div>
    <div class="mt-6 flex flex-col">
      <button type="button" :class="arrow" title="Add to Selected" aria-label="Add to Selected" @click="add(left)"><span class="lucide-chevron-right block size-4" /></button>
      <button type="button" :class="arrow" title="Remove from Selected" aria-label="Remove from Selected" @click="remove(right)"><span class="lucide-chevron-left block size-4" /></button>
    </div>
    <div class="min-w-0 flex-1">
      <div class="mb-1 text-sm text-ink-gray-5">Selected</div>
      <ul class="h-36 overflow-y-auto rounded-5 border py-1">
        <li v-for="o in selected" :key="o.id"><button type="button" class="w-full truncate px-3 py-1.5 text-left text-sm" :class="itemClass(right.includes(o.id))" @click="toggle(right, o.id)" @dblclick="remove([o.id])">{{ o.label }}</button></li>
        <li v-if="!selected.length" class="px-3 py-1.5 text-sm text-ink-gray-4">None</li>
      </ul>
    </div>
    <div class="mt-6 flex flex-col">
      <button type="button" :class="arrow" title="Move up" aria-label="Move up" @click="move(-1)"><span class="lucide-chevron-up block size-4" /></button>
      <button type="button" :class="arrow" title="Move down" aria-label="Move down" @click="move(1)"><span class="lucide-chevron-down block size-4" /></button>
    </div>
  </div>
</template>
