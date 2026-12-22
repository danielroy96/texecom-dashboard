<script setup lang="ts">
import type { Field, Resource, Values } from '~/utils/types'

// Keep the compact rows and the wide table in step with the editor.
// A stored timer can be inactive because of a draft here or on another page.
const props = defineProps<{ resource: Resource, field: Field, values: Values, draft?: Values }>()
const linked = useLinked()
const inactive = computed(() => {
  if (inactiveBecause(props.field, props.values, props.resource.fields))
    return true
  const condition = props.field.used_if
  if (!condition)
    return false
  const value = linked.value(condition)
  return value !== undefined && !sameValue(value, condition.equals)
})
const preview = computed(() => props.resource.key === 'users' && props.field.key === 'type'
  ? userPresetDraft(props.resource, props.values, props.draft)
  : props.resource.key === 'outputs' && props.field.key === 'function'
    ? outputDraft(props.resource, props.values, props.draft)
    : undefined)
const holiday = computed(() => props.resource.key === 'holidays'
  ? holidayReading(props.values)
  : undefined)
const days = computed(() => {
  if (props.resource.key !== 'control_timers')
    return undefined
  const key = `${props.field.key}_days`
  return timerDays(props.resource.fields.find(f => f.key === key), props.values[key])
})
const label = computed(() => {
  const { field, values } = props
  if (!applies(field, values)) {
    return field.key === 'wiring' && values.wireless
      ? 'Wireless'
      : '—'
  }
  if (field.key === 'name' && values.name === '')
    return 'Unnamed'
  return linked.reading(field, values[field.key])
})
</script>

<template>
  <template v-if="holiday">
    <time v-if="holiday.iso" :datetime="holiday.iso" class="inline-flex flex-wrap items-baseline gap-x-2">
      <span class="font-medium text-highlighted tabular-nums">{{ holiday.label }}</span>
      <span class="text-muted">{{ holiday.weekday }}</span>
    </time>
    <UBadge v-else-if="hasHoliday(values)" color="warning" variant="subtle" :label="holiday.label" />
    <span v-else class="text-muted">{{ holiday.label }}</span>
  </template>
  <span v-else-if="days && !days.active && values[field.key] === 0" class="text-muted">
    <span aria-hidden="true">—</span><span class="sr-only">No days</span>
  </span>
  <span v-else-if="days" class="inline-flex flex-col" :class="{ 'text-muted': !days.active }">
    <span class="font-medium tabular-nums" :class="{ 'text-highlighted': days.active }">{{ label }}</span>
    <span class="text-xs text-muted">{{ days.label }}</span>
  </span>
  <UBadge
    v-else-if="field.kind === 'secret'" :color="values[field.key] ? 'success' : 'neutral'"
    variant="subtle" size="sm" :label="label"
  />
  <span v-else-if="preview" class="inline-flex flex-col whitespace-normal">
    <span>{{ preview }}</span>
    <span class="text-xs font-normal text-muted">On panel · {{ label }}</span>
  </span>
  <span v-else-if="inactive" class="text-muted">
    {{ label }}
    <span class="text-xs @min-[40rem]/table:block"> (inactive)</span>
  </span>
  <span v-else :class="{ 'text-muted': field.key === 'name' && values.name === '' }">{{ label }}</span>
</template>
