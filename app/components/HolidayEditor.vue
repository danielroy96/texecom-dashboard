<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { Item, Resource } from '~/utils/types'
import { CalendarDate } from '@internationalized/date'

const props = defineProps<{ item: Item, resource: Resource }>()
const { stage, effective, find, discard } = useChanges()
const min = new CalendarDate(2000, 1, 1)
const max = new CalendarDate(2099, 12, 31)
const values = computed(() => effective(props.resource.key, props.item))
const pending = computed(() => find(props.resource.key, props.item.number))
const date = computed(() => {
  const { year, month, day } = values.value
  if (!day)
    return undefined
  const v = new CalendarDate(2000 + Number(year), Number(month), Number(day))
  return v.month === month && v.day === day
    ? v
    : undefined
})
function undo() {
  if (pending.value)
    discard(pending.value)
}

function update(d?: DateValue, close?: () => void) {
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
  close?.()
}
</script>

<template>
  <UFormField label="Holiday date" description="Control timers skip this date unless Holidays is selected for that time." :error="values.day && !date ? 'Choose a complete calendar date' : undefined">
    <template v-if="pending" #hint>
      <UBadge label="Changed" color="warning" variant="subtle" size="sm" />
    </template>
    <div v-if="resource.fields.every(f => f.writable)" class="flex flex-wrap items-center gap-2">
      <UFieldGroup>
        <CalendarPopover v-slot="{ close }" label="Choose holiday date">
          <UCalendar
            locale="en-GB" weekday-format="short" :model-value="date" :min-value="min" :max-value="max"
            @update:model-value="d => d && 'day' in d && update(d, close)"
          />
        </CalendarPopover>
        <UInputDate locale="en-GB" :model-value="date" :min-value="min" :max-value="max" @update:model-value="d => d && 'day' in d && update(d)" />
        <UButton v-if="values.day" color="neutral" variant="outline" icon="i-lucide-x" aria-label="Clear date" title="Clear date" @click="update()" />
      </UFieldGroup>
      <UButton v-if="pending" size="xs" color="neutral" variant="link" icon="i-lucide-undo-2" label="Undo" class="p-0" @click="undo" />
    </div>
    <p v-else>
      {{ date?.toString() ?? 'No date' }}
    </p>
  </UFormField>
</template>
