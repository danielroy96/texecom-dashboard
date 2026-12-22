<script setup lang="ts">
import type { PowerMeasurement } from '~/utils/homeAssistant'
import type { TrendSeries } from '~/utils/trend'
import { useQuery } from '@pinia/colada'

// Home Assistant keeps short-term and long-term power statistics in
// different intervals. Leave a gap whenever a whole interval is missing.

const HOUR = 3_600_000
const RANGES = {
  day: {
    label: '24 hours',
    hours: 24,
    period: '5minute',
    gap: HOUR / 24,
  },
  week: {
    label: '7 days',
    hours: 7 * 24,
    period: 'hour',
    gap: HOUR / 2,
  },
  month: {
    label: '30 days',
    hours: 30 * 24,
    period: 'hour',
    gap: HOUR / 2,
  },
  year: {
    label: '1 year',
    hours: 365 * 24,
    period: 'day',
    gap: 12 * HOUR,
  },
} as const
type Range = keyof typeof RANGES
interface Trend {
  from: number
  to: number
  gap: number
  series: TrendSeries[]
}
const range = ref<Range>('week')
const ranges = Object.entries(RANGES).map(([value, r]) => ({ value: value as Range, label: r.label }))

const { statistics } = useHomeAssistant()
const entities = useAlarmEntities()
const measurements = computed(() => powerMeasurements(entities.data.value))
const options = computed(() => measurements.value.map(({ value, label }) => ({ value, label })))
const preferred = ref<PowerMeasurement>('voltage')
const measurement = computed(() => measurements.value.find(m => m.value === preferred.value) ?? measurements.value[0])

const query = useQuery(() => {
  const chosen = range.value
  const selected = measurement.value
  const ids = selected?.channels.map(c => c.id) ?? []
  return {
    key: [
      CONFIG_KEY,
      'ha',
      'power',
      chosen,
      selected?.value ?? '',
      ...ids,
    ],
    query: async (): Promise<Trend> => {
      const to = Date.now()
      const from = to - RANGES[chosen].hours * HOUR
      const found = await statistics(ids, from, to, RANGES[chosen].period, selected!.value)
      const series = selected!.channels.map(({ key, label, tone, id }) => ({
        key,
        label,
        tone,
        points: powerPoints(found[id] ?? [], from, to),
      }))
      return {
        from,
        to,
        gap: RANGES[chosen].gap,
        series,
      }
    },
    staleTime: 5 * 60_000,
    enabled: !!selected,
  }
})
const shown = computed(() => query.data.value)
// Current is non-negative on this panel. Include zero and allow at
// least ten 9 mA steps so small changes don't fill the whole plot.
const scale = computed<[number, number] | undefined>(() => {
  if (measurement.value?.value !== 'current' || !shown.value)
    return
  return valueRange(shown.value.series, 0, [0, 90])
})
const empty = computed(() => shown.value && !shown.value.series.some(s => s.points.length))
const error = computed(() => entities.error.value ?? query.error.value)
const loading = computed(() => entities.isLoading.value || query.isLoading.value)

function refetch() {
  if (!entities.available)
    return
  void (entities.error.value || !measurement.value
    ? entities.refetch()
    : query.refetch())
}
defineExpose({ refetch })
</script>

<template>
  <UCard id="Power-history" tabindex="-1" class="jump-target">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <CardTitle icon="i-lucide-chart-line">
          Power over time
        </CardTitle>
        <div v-if="measurement" class="flex flex-wrap items-center gap-2">
          <URadioGroup
            v-if="options.length > 1" :model-value="measurement.value" :items="options" aria-label="Power measurement" size="sm"
            orientation="horizontal" variant="table" indicator="hidden" :ui="{ item: 'px-2.5 py-1.5' }"
            @update:model-value="value => { if (value) preferred = value }"
          />
          <USelect v-model="range" :items="ranges" size="sm" aria-label="Time to show" class="w-25" />
        </div>
      </div>
    </template>
    <UEmpty
      v-if="!entities.available" icon="i-lucide-chart-line" variant="naked" size="sm" title="Power history needs Home Assistant"
      description="Sign in with Home Assistant to see recorded voltages and currents."
    />
    <UEmpty
      v-else-if="error && (!shown || empty)" icon="i-lucide-chart-line" variant="naked" size="sm" title="No history to show" :description="error.message"
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading, onClick: refetch }]"
    />
    <UEmpty
      v-else-if="entities.data.value && !measurement" icon="i-lucide-chart-line" variant="naked" size="sm" title="No history to show"
      description="Home Assistant doesn’t have the panel’s voltage or current sensors enabled."
    />
    <UEmpty
      v-else-if="empty" icon="i-lucide-chart-line" variant="naked" size="sm" :title="`No ${measurement?.value} readings for this period`"
      description="Try a different time range or check the panel’s sensors in Home Assistant."
    />
    <USkeleton v-else-if="!shown || !measurement" class="h-52" />
    <div v-else class="space-y-2">
      <TrendChart
        :label="`${measurement.channels.map(c => c.label).join(' and ')} (${measurement.unit})`"
        :unit="measurement.unit" :digits="measurement.digits" :range="scale" :height="200" v-bind="shown"
      />
      <p class="text-xs text-muted">
        Lines show averages. Shading shows the lowest and highest readings.
        <template v-if="measurement.value === 'current'">
          The panel reports current in 9 mA steps.
        </template>
        Select a time or use the arrow keys to inspect a reading.
      </p>
      <UAlert v-if="error" icon="i-lucide-triangle-alert" color="warning" variant="subtle" :title="`Couldn’t refresh ${measurement.value} history`" description="Showing the last readings for this period." />
    </div>
  </UCard>
</template>
