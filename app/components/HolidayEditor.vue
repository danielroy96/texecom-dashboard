<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { Item, Resource } from '~/utils/types'
import { CalendarDate } from '@internationalized/date'

const props = defineProps<{ item: Item, resource: Resource }>()
const { stageHoliday, effective, find, discard } = useChanges()
const min = new CalendarDate(2000, 1, 1)
const max = new CalendarDate(2099, 12, 31)
const values = computed(() => effective(props.resource.key, props.item))
const pending = computed(() => find(props.resource.key, props.item.number))
const date = computed(() => holidayDate(values.value))
const display = computed(() => holidayReading(values.value))
const { cachedItems } = useConfig()
const duplicate = computed(() => {
  const iso = display.value.iso
  if (!iso)
    return undefined
  return cachedItems('holidays')?.find(other => other.number !== props.item.number
    && holidayDate(effective('holidays', other))?.toString() === iso)
})
const writable = computed(() => props.resource.fields.every(f => f.writable))
function undo() {
  if (pending.value)
    discard(pending.value)
}

function update(d?: DateValue) {
  if (d && (d.compare(min) < 0 || d.compare(max) > 0))
    return
  stageHoliday(props.resource, props.item, {
    day: d?.day ?? 0,
    month: d?.month ?? 0,
    year: d
      ? d.year - 2000
      : 0,
  })
}
</script>

<template>
  <div class="@container/holiday space-y-4">
    <UFormField
      label="Holiday date"
      description="Control timers skip this date unless Holidays is selected for that time."
      :error="hasHoliday(values) && !date ? 'Choose a valid date or clear this slot.' : undefined"
    >
      <template #hint>
        <UButton v-if="pending" size="xs" color="neutral" variant="link" class="p-0" icon="i-lucide-undo-2" label="Undo" @click="undo" />
      </template>
      <div v-if="writable" class="mt-2 flex flex-wrap items-center gap-2">
        <UInputDate
          aria-label="Holiday date" locale="en-GB" :model-value="date" :min-value="min" :max-value="max"
          @update:model-value="d => d && 'day' in d && update(d)"
        />
        <UButton :disabled="!hasHoliday(values)" label="Clear date" color="neutral" variant="outline" icon="i-lucide-x" @click="update()" />
      </div>
      <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted" role="status">
        <UBadge v-if="pending" label="Changed" color="warning" variant="subtle" size="sm" />
        {{ display.iso ? `${display.weekday}, ${display.long}` : display.label }}
      </p>
    </UFormField>
    <UCalendar
      v-if="writable"
      locale="en-GB" weekday-format="short" :week-starts-on="1" view-control
      :model-value="date" :min-value="min" :max-value="max"
      class="max-w-sm" :ui="{ cellTrigger: 'mx-auto', headingLabel: 'text-sm @max-[20rem]/holiday:text-xs' }"
      @update:model-value="d => d && 'day' in d && update(d)"
    />
    <UAlert
      v-if="duplicate" color="warning" variant="subtle" icon="i-lucide-calendar-days"
      :title="`Holiday ${duplicate.number} already uses this date`"
      description="One entry covers the whole date."
    />
    <ULink to="/settings/control_timers" class="inline-flex items-center gap-1 text-sm text-primary">
      View control timers
      <UIcon name="i-lucide-arrow-right" />
    </ULink>
  </div>
</template>
