<script setup lang="ts">
import type { SortingState } from '@tanstack/vue-table'

// A compact alternative to the sort buttons in the header of a wide readings table.
const props = defineProps<{
  items: { label: string, value: string, desc: boolean }[]
  label: string
}>()
const sorting = defineModel<SortingState>({ required: true })
const sortBy = computed({
  get: () => sorting.value[0]?.id ?? props.items[0]!.value,
  set: (id: string) => {
    sorting.value = [
      { id, desc: props.items.find(item => item.value === id)?.desc ?? false },
    ]
  },
})
const descending = computed(() => !!sorting.value[0]?.desc)
const action = computed(() => descending.value ? 'Sort ascending' : 'Sort descending')
</script>

<template>
  <UFieldGroup size="sm">
    <USelect v-model="sortBy" :items="items" :aria-label="label" />
    <UTooltip :text="action">
      <UButton
        color="neutral" variant="outline" :aria-label="action"
        :icon="descending ? 'i-lucide-arrow-down-wide-narrow' : 'i-lucide-arrow-up-narrow-wide'"
        @click="sorting = [{ id: sortBy, desc: !descending }]"
      />
    </UTooltip>
  </UFieldGroup>
</template>
