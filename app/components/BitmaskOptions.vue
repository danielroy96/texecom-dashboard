<script setup lang="ts">
import type { Field, FieldValue } from '~/utils/types'

// An individual item has a list of selected options. Bulk edits need three states
// per option, so changing one leaves every other option alone on each item.
const props = defineProps<{
  field: Field
  value?: FieldValue
  flag?: (bit: number) => boolean | 'indeterminate'
}>()
const emit = defineEmits<{
  change: [bits: number[]]
  toggle: [bit: number, checked: boolean]
}>()

const linked = useLinked()
const items = computed(() => props.field.options?.map(o => ({
  label: linked.optionLabel(props.field, o),
  value: String(o.value),
  description: props.field.option_help?.[String(o.value)],
})) ?? [])
const selected = computed(() => Array.isArray(props.value)
  ? props.value.map(String)
  : [])
const explained = computed(() => items.value.some(o => o.description))
// Keep area letters together. Longer choices need a consistent reading order
// even when the names of individual areas or keypads take more than one line.
const layout = computed(() => {
  if (/^(?:reporting_|restoring_|open_close$)/.test(props.field.key))
    return 'grid grid-cols-2 @min-[29rem]/editor:grid-cols-4 gap-x-2 gap-y-2'
  if (items.value.every(o => o.label.length <= 2))
    return 'flex flex-wrap gap-x-4 gap-y-2'
  if (props.field.key.endsWith('_days'))
    return 'grid grid-cols-[repeat(3,1fr)_auto] gap-2'
  return 'grid grid-cols-1 @min-[20rem]/editor:grid-cols-2 gap-x-3 gap-y-2'
})

const cardLayout = computed(() => ['udl_options', 'digi_options', 'options'].includes(props.field.key)
  ? props.field.key === 'options'
    ? 'grid grid-cols-1 @min-[30rem]/editor:grid-cols-2 gap-2'
    : 'grid grid-cols-1 @min-[34rem]/editor:grid-cols-2 gap-2'
  : 'flex flex-col gap-y-2')
const optionUI = { wrapper: 'min-w-0 wrap-anywhere', description: 'mt-0.5 text-xs leading-relaxed' }
</script>

<template>
  <div v-if="flag" :class="explained ? cardLayout : layout">
    <UCheckbox
      v-for="o in items"
      :key="o.value"
      :variant="explained ? 'card' : 'list'"
      :model-value="flag(Number(o.value))"
      :label="o.label"
      :description="o.description"
      :class="explained ? 'px-3 py-2' : ''"
      :ui="optionUI"
      @update:model-value="v => emit('toggle', Number(o.value), v === true)"
    />
  </div>
  <UCheckboxGroup
    v-else
    :aria-label="fieldLabel(field)"
    :model-value="selected"
    :items="items"
    :variant="explained ? 'card' : 'list'"
    :orientation="explained ? 'vertical' : 'horizontal'"
    :ui="explained ? { ...optionUI, item: 'px-3 py-2', fieldset: cardLayout } : { ...optionUI, fieldset: layout }"
    @update:model-value="v => emit('change', (v as string[]).map(Number))"
  />
</template>
