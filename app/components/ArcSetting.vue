<script setup lang="ts">
import type { Field, Values } from '~/utils/types'

const props = defineProps<{ field: Field, fields: Field[], values: Values, highlight: boolean }>()
const value = computed(() => props.values[props.field.key])
const label = computed(() => formatValue(props.field, value.value))
const inactive = computed(() => inactiveBecause(props.field, props.values, props.fields))
const empty = computed(() => !value.value || (Array.isArray(value.value) && !value.value.length))
</script>

<template>
  <UBadge
    v-if="field.key === 'protocol'" :label="label" variant="subtle"
    :color="value === 0 ? 'neutral' : 'primary'" class="max-w-full whitespace-normal"
  />
  <span v-else-if="inactive && empty && !highlight" class="text-dimmed">
    <span class="sr-only">Inactive</span>—
  </span>
  <span v-else-if="inactive" class="text-muted">
    {{ label }}
    <span class="block text-xs">Stored · inactive</span>
  </span>
  <template v-else>
    {{ label }}
  </template>
</template>
