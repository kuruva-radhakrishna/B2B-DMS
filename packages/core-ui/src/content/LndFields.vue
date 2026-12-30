<script setup>
// The B2B fields of a document or quiz (what an L&D Library item had; product owner, 28 Dec 2026): who it is meant for,
// and optionally category, products, language and Valid till. `modelValue` = { tags, category, products, language, validTill }
// (validTill as yyyy-mm-dd).
import { FormControl } from 'frappe-ui'
import { ITEM_AUDIENCES, CATEGORIES, LND_PRODUCTS, LND_LANGUAGES } from '../lnd/rules.js'

const props = defineProps({ modelValue: { type: Object, required: true }, required: Boolean })
const toggle = (list, v) => { const i = props.modelValue[list].indexOf(v); if (i >= 0) props.modelValue[list].splice(i, 1); else props.modelValue[list].push(v) }
const options = (list) => [{ label: '-', value: '' }, ...list.map((v) => ({ label: v, value: v }))]
</script>
<template>
  <div class="space-y-3" data-testid="lnd-fields">
    <div>
      <div class="mb-1 text-sm text-ink-gray-6">B2B audience <span v-if="required" class="text-ink-red-6">*</span> <span class="text-ink-gray-5">(who it may be sent to{{ required ? '' : '; none ticked = no limit' }})</span></div>
      <div class="flex gap-4"><label v-for="a in ITEM_AUDIENCES" :key="a" class="flex items-center gap-1.5 text-base"><input type="checkbox" class="rounded-4" :checked="modelValue.tags.includes(a)" :data-testid="`aud-${a}`" @change="toggle('tags', a)" />{{ a }}</label></div>
    </div>
    <div class="grid grid-cols-3 gap-3">
      <FormControl v-model="modelValue.category" label="Category (optional)" type="select" :options="options(CATEGORIES)" />
      <FormControl v-model="modelValue.language" label="Language (optional)" type="select" :options="options(LND_LANGUAGES)" />
      <FormControl v-model="modelValue.validTill" label="Valid till (optional)" type="date" />
    </div>
    <div>
      <div class="mb-1 text-sm text-ink-gray-6">Products (optional)</div>
      <div class="flex flex-wrap gap-x-4 gap-y-1"><label v-for="p in LND_PRODUCTS" :key="p" class="flex items-center gap-1.5 text-sm"><input type="checkbox" class="rounded-4" :checked="modelValue.products.includes(p)" @change="toggle('products', p)" />{{ p }}</label></div>
    </div>
  </div>
</template>
