<script setup lang="ts">
import type { Field, Values } from '~/utils/types'

const props = defineProps<{
  title: string
  columns: { field: Field, header: string }[]
  values: Values
  draft?: Values
  target?: string
}>()
const codes = computed(() => props.columns.map(({ field, header }) => ({
  key: field.key,
  header,
  label: formatValue(field, props.values[field.key]),
  changed: props.draft?.[field.key] !== undefined,
})))
const unassigned = computed(() => !props.target && !props.draft && codes.value.every(c => props.values[c.key] === 0))
</script>

<template>
  <div class="@container/summary">
    <div class="flex flex-wrap items-center gap-1.5 font-medium text-highlighted">
      {{ title }}
      <UBadge v-if="draft" label="Pending" size="sm" color="warning" variant="subtle" />
    </div>
    <p v-if="unassigned" class="mt-1 text-xs text-muted">
      Not reported
    </p>
    <dl v-else class="mt-2 grid gap-x-4 gap-y-2 text-xs @min-[28rem]/summary:grid-cols-2">
      <div v-for="code in codes" :key="code.key" class="grid grid-cols-[minmax(0,5.25rem)_minmax(0,1fr)] items-baseline gap-1">
        <dt :class="target === code.key ? 'font-medium text-primary' : 'text-muted'">
          {{ code.header }}
        </dt>
        <dd class="min-w-0 text-default">
          <ReportCode :label="code.label" />
          <UBadge v-if="code.changed" class="mt-0.5 block w-fit" size="sm" color="warning" variant="subtle" label="Changed" />
        </dd>
      </div>
    </dl>
  </div>
</template>
