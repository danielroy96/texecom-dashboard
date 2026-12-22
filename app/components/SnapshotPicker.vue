<script setup lang="ts">
import type { Snapshot } from '~/utils/types'

const props = defineProps<{ snapshots: Snapshot[], label: string }>()
const selected = defineModel<number>()
const search = { 'placeholder': 'Date, number or reason', 'aria-label': 'Search snapshots' }
const items = computed(() => props.snapshots.map(snapshotOption))
const selectedLabel = computed(() => {
  const option = items.value.find(i => i.value === selected.value)
  return option
    ? `#${option.value} · ${option.label}`
    : 'Choose a snapshot'
})
</script>

<template>
  <USelectMenu
    v-model="selected" :aria-label="`${label}, ${selectedLabel}`" :items="items" value-key="value"
    placeholder="Choose a snapshot" :filter-fields="['label', 'description']"
    :search-input="snapshots.length > 5 ? search : false"
    class="min-w-0 tabular-nums"
    :ui="{ value: 'whitespace-normal text-start @max-[23rem]/panel:text-xs/5', itemLabel: 'whitespace-normal', itemDescription: 'whitespace-normal wrap-anywhere' }"
  >
    <template #empty>
      No matching snapshots
    </template>
  </USelectMenu>
</template>
