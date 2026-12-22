<script setup lang="ts">
import type { Field, Resource, Values } from '~/utils/types'

// Keep the compact rows and the wide table in step with the editor.
// A stored timer can be inactive because of a draft here or on another page.
const props = defineProps<{ resource: Resource, field: Field, values: Values }>()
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
const label = computed(() => {
  const { field, values } = props
  if (!applies(field, values)) {
    return field.key === 'wiring' && values.wireless
      ? 'Wireless'
      : '—'
  }
  if (field.key === 'name' && values.name === '')
    return 'Unnamed'
  return formatValue(field, values[field.key])
})
</script>

<template>
  <span v-if="inactive" class="text-muted">
    {{ label }}
    <span class="text-xs @min-[40rem]/table:block"> (inactive)</span>
  </span>
  <span v-else :class="{ 'text-muted': field.key === 'name' && values.name === '' }">{{ label }}</span>
</template>
