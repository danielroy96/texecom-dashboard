<script setup lang="ts">
import type { Field, FieldValue } from '~/utils/types'

const props = defineProps<{ field: Field, value?: FieldValue }>()
const emit = defineEmits<{ change: [number[]] }>()
const selected = computed(() => Array.isArray(props.value)
  ? props.value
  : [])
const options = computed(() => props.field.options?.map(o => ({
  label: o.label,
  value: String(o.value),
})))
</script>

<template>
  <div class="space-y-1.5">
    <UCheckboxGroup
      :aria-label="fieldLabel(field)" :model-value="selected.map(String)" :items="options"
      variant="card" orientation="horizontal" size="sm"
      :ui="{
        fieldset: 'grid grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-1',
        item: 'justify-center px-1 py-2',
        wrapper: 'ms-1',
      }"
      @update:model-value="v => emit('change', (v as string[]).map(Number).sort())"
    />
    <div role="group" :aria-label="`Shortcuts for ${fieldLabel(field)}`" class="flex flex-wrap gap-1">
      <UButton
        v-for="choice in weekChoices" :key="choice.label" size="xs" color="neutral" variant="soft"
        :label="choice.label" @click="emit('change', withWeek(value, choice.days))"
      />
      <UButton size="xs" variant="ghost" color="neutral" label="Clear" :disabled="!selected.length" @click="emit('change', [])" />
    </div>
  </div>
</template>
