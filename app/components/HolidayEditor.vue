<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { Item, Resource } from '~/utils/types'
import { CalendarDate } from '@internationalized/date'

const props = defineProps<{ item: Item, resource: Resource }>()
const { stage, effective, find } = useChanges()
const min = new CalendarDate(2000, 1, 1)
const max = new CalendarDate(2099, 12, 31)
const values = computed(() => effective(props.resource.key, props.item))
const date = computed(() => {
  const { year, month, day } = values.value
  if (!day)
    return undefined
  const v = new CalendarDate(2000 + Number(year), Number(month), Number(day))
  return v.month === month && v.day === day
    ? v
    : undefined
})
function update(d?: DateValue) {
  if (d && (d.compare(min) < 0 || d.compare(max) > 0))
    return
  for (const [key, v] of Object.entries({
    day: d?.day ?? 0,
    month: d?.month ?? 0,
    year: d
      ? d.year - 2000
      : 0,
  }))
    stage(props.resource, props.item, itemTitle(props.resource, props.item.number, props.item.values), key, v)
}
</script>

<template>
  <UFormField label="Holiday date" description="Control timers skip this date unless Holidays is selected for that time." :error="values.day && !date ? 'Choose a complete calendar date' : undefined">
    <div v-if="resource.fields.every(f => f.writable)" class="flex flex-wrap items-center gap-2">
      <UInputDate locale="en-GB" :model-value="date" :min-value="min" :max-value="max" @update:model-value="d => d && 'day' in d && update(d)" />
      <UPopover>
        <UButton icon="i-lucide-calendar" aria-label="Choose holiday date" variant="outline" />
        <template #content>
          <UCalendar class="p-2" :model-value="date" :min-value="min" :max-value="max" @update:model-value="d => d && 'day' in d && update(d)" />
        </template>
      </UPopover>
      <UButton label="Clear date" variant="ghost" @click="update()" />
      <UBadge v-if="find(resource.key, item.number)" label="Pending" color="warning" />
    </div>
    <p v-else>
      {{ date?.toString() ?? 'No date' }}
    </p>
  </UFormField>
</template>
