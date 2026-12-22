<script setup lang="ts">
import type { Item } from '~/utils/types'
import { CalendarDate, getLocalTimeZone, today } from '@internationalized/date'

// The holiday dates on a year's calendar, to spot a gap or a wrong month at a glance. Staged
// dates show before they're sent.

const props = defineProps<{ items: Item[] }>()
const emit = defineEmits<{ select: [number: number] }>()
const { effective, find } = useChanges()

const now = today(getLocalTimeZone())
const holidays = computed(() => props.items.flatMap((i) => {
  const date = holidayDate(effective('holidays', i))
  return date
    ? [
        { number: i.number, date, staged: !!find('holidays', i.number) },
      ]
    : []
}))
const years = computed(() => [
  ...new Set([
    now.year,
    ...holidays.value.map(h => h.date.year),
  ]),
].sort())
const picked = ref<number>()
const year = computed(() => picked.value ?? (holidays.value.some(h => h.date.compare(now) >= 0 && h.date.year === now.year)
  ? now.year
  : holidays.value.find(h => h.date.compare(now) >= 0)?.date.year ?? now.year))

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' })
const months = computed(() => Array.from({ length: 12 }, (_, m) => {
  const first = new CalendarDate(year.value, m + 1, 1)
  const length = first.calendar.getDaysInMonth(first)
  return {
    name: monthName.format(first.toDate('UTC')),
    blank: (first.toDate('UTC').getUTCDay() + 6) % 7, // Monday first
    days: Array.from({ length }, (_, d) => {
      const date = first.set({ day: d + 1 })
      return {
        day: d + 1,
        today: date.compare(now) === 0,
        past: date.compare(now) < 0,
        holiday: holidays.value.find(h => h.date.compare(date) === 0),
      }
    }),
  }
}))
const count = computed(() => holidays.value.filter(h => h.date.year === year.value).length)
</script>

<template>
  <UCard v-if="holidays.length" class="shrink-0" :ui="{ body: 'space-y-4' }">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-highlighted">
        {{ year }} <span class="font-normal text-muted">· {{ count === 1 ? '1 holiday' : `${count || 'No'} holidays` }}</span>
      </h2>
      <UFieldGroup v-if="years.length > 1" size="sm" role="group" aria-label="Year">
        <UButton
          v-for="y in years" :key="y" :label="String(y)" :aria-pressed="y === year"
          :color="y === year ? 'primary' : 'neutral'" :variant="y === year ? 'soft' : 'outline'" @click="picked = y"
        />
      </UFieldGroup>
    </div>
    <div class="grid grid-cols-2 gap-x-6 gap-y-4 @min-[34rem]/panel:grid-cols-3 @min-[50rem]/panel:grid-cols-4 @min-[80rem]/panel:grid-cols-6">
      <section v-for="m in months" :key="m.name" class="min-w-0">
        <h3 class="pb-1 text-xs font-medium" :class="m.days.some(d => d.holiday) ? 'text-highlighted' : 'text-muted'">
          {{ m.name }}
        </h3>
        <div class="grid grid-cols-7 text-center text-[0.6875rem]/5 tabular-nums">
          <span v-for="n in m.blank" :key="`b${n}`" />
          <template v-for="d in m.days" :key="d.day">
            <button
              v-if="d.holiday" type="button"
              class="cursor-pointer rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              :class="d.holiday.staged ? 'bg-warning text-inverted' : d.past ? 'bg-primary/20 text-primary' : 'bg-primary text-inverted'"
              :aria-label="`Holiday ${d.holiday.number}, ${d.day} ${m.name}${d.holiday.staged ? ', not sent yet' : ''}`"
              @click="emit('select', d.holiday.number)"
            >
              {{ d.day }}
            </button>
            <span v-else aria-hidden="true" class="rounded-sm" :class="[d.past ? 'text-dimmed' : 'text-muted', { 'ring ring-inset ring-accented': d.today }]">{{ d.day }}</span>
          </template>
        </div>
      </section>
    </div>
  </UCard>
</template>
