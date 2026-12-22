<script setup lang="ts">
import type { Item } from '~/utils/types'
import { CalendarDate, getLocalTimeZone, today } from '@internationalized/date'

const props = defineProps<{ items: Item[] }>()
const emit = defineEmits<{ select: [number: number] }>()
const { effective, find } = useChanges()
const now = today(getLocalTimeZone())
const picked = ref<number>()
const full = ref(false)
const staged = computed(() => props.items.some(i => find('holidays', i.number)))

// Multiple slots can describe a single date. Keep them all reachable from that day.
const holidays = computed(() => props.items.flatMap((i) => {
  const date = holidayDate(effective('holidays', i))
  return date
    ? [
        { number: i.number, date, staged: !!find('holidays', i.number) },
      ]
    : []
}))
const view = computed(() => holidayYear(holidays.value.map(h => h.date), now, picked.value))
const years = computed(() => view.value.years.map(y => ({
  label: String(y),
  value: y,
})))
const dates = computed(() => {
  const byDate = new Map<string, typeof holidays.value>()
  for (const slot of holidays.value) {
    if (slot.date.year !== view.value.year)
      continue
    const key = slot.date.toString()
    byDate.set(key, [
      ...(byDate.get(key) ?? []),
      slot,
    ])
  }
  return byDate
})
const duplicates = computed(() => [
  ...dates.value.values(),
].some(slots => slots.length > 1))
const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' })
const weekdays = [
  'Mo',
  'Tu',
  'We',
  'Th',
  'Fr',
  'Sa',
  'Su',
]
const months = computed(() => Array.from({ length: 12 }, (_, m) => {
  const first = new CalendarDate(view.value.year, m + 1, 1)
  const name = monthName.format(first.toDate('UTC'))
  const days = Array.from({
    length: first.calendar.getDaysInMonth(first),
  }, (_, d) => {
    const date = first.set({ day: d + 1 })
    const slots = dates.value.get(date.toString()) ?? []
    const changed = slots.some(slot => slot.staged)
    return {
      day: date.day,
      label: `${date.day} ${name} ${date.year}${changed ? ', unsent changes' : ''}`,
      today: date.compare(now) === 0,
      past: date.compare(now) < 0,
      slots,
      changed,
    }
  })
  return {
    name,
    blank: (first.toDate('UTC').getUTCDay() + 6) % 7,
    active: days.some(d => d.slots.length),
    days,
  }
}))
const dayClass = 'relative mx-auto flex size-7 cursor-pointer items-center justify-center rounded-md font-medium hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary'
</script>

<template>
  <UCard v-if="holidays.length" class="@container/year shrink-0" :ui="{ body: 'space-y-4' }">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="me-auto text-sm font-semibold text-highlighted">
        {{ dates.size === 1 ? '1 holiday' : `${dates.size} holidays` }}
        <span v-if="years.length === 1" class="font-normal text-muted"> · {{ view.year }}</span>
      </h2>
      <USelect
        v-if="years.length > 1" :model-value="view.year" :items="years" size="sm" aria-label="Holiday year" class="w-24"
        @update:model-value="y => { picked = y as number }"
      />
      <USwitch v-if="months.some(m => !m.active)" v-model="full" class="@min-[58rem]/year:hidden" label="Show all months" size="sm" />
    </div>
    <div v-if="staged || duplicates" class="flex flex-wrap items-center gap-2">
      <UBadge v-if="staged" color="warning" variant="subtle" label="Includes unsent changes" />
      <span v-if="duplicates" class="inline-flex items-center gap-1 text-xs text-toned">
        <UIcon name="i-lucide-layers" class="size-4 shrink-0" /> Multiple slots for one date
      </span>
    </div>
    <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-x-6 gap-y-4">
      <section v-for="m in months" :key="m.name" class="min-w-0" :class="{ 'hidden @min-[58rem]/year:block': !full && !m.active }">
        <h3 class="pb-1 text-sm font-medium" :class="m.active ? 'text-highlighted' : 'text-muted'">
          {{ m.name }}
        </h3>
        <div class="grid grid-cols-7 text-center text-xs/7 tabular-nums">
          <span v-for="day in weekdays" :key="day" class="text-muted" aria-hidden="true">{{ day }}</span>
          <span v-for="n in m.blank" :key="`b${n}`" />
          <template v-for="d in m.days" :key="d.day">
            <UDropdownMenu
              v-if="d.slots.length > 1" :content="{ collisionPadding: 12 }"
              :items="d.slots.map(slot => ({ label: `Holiday ${slot.number}${slot.staged ? ' · Unsent' : ''}`, onSelect: () => emit('select', slot.number) }))"
            >
              <button
                type="button" :class="[dayClass, d.changed ? 'bg-warning text-inverted underline' : 'bg-primary text-inverted']"
                :aria-label="`${d.label}, ${d.slots.length} slots`"
              >
                {{ d.day }}
                <span class="absolute -end-1 -top-1 grid size-3.5 place-items-center rounded-sm bg-default">
                  <UIcon name="i-lucide-layers" class="size-3 text-highlighted" />
                </span>
              </button>
            </UDropdownMenu>
            <button
              v-else-if="d.slots.length" type="button"
              :class="[dayClass, d.changed ? 'bg-warning text-inverted underline' : d.past ? 'bg-primary/15 text-primary' : 'bg-primary text-inverted']"
              :aria-label="`Holiday ${d.slots[0]!.number}, ${d.label}`"
              @click="emit('select', d.slots[0]!.number)"
            >
              {{ d.day }}
            </button>
            <span v-else aria-hidden="true" class="mx-auto size-7 rounded-md text-muted" :class="{ 'ring ring-inset ring-accented': d.today }">{{ d.day }}</span>
          </template>
        </div>
      </section>
    </div>
  </UCard>
</template>
