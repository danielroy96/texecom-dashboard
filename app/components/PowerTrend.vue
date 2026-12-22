<script setup lang="ts">
import type { TrendSeries } from '~/utils/trend'
import { useQuery } from '@pinia/colada'

// The panel's supply and battery voltage over time, from Home Assistant: how a power cut ran the
// battery down, how it recharged, and whether it holds less than it did. A slow fall over months
// is the sign of a battery to replace, which one reading can't show.

const HOUR = 3_600_000
const RANGES = {
  day: {
    label: '24 hours',
    hours: 24,
    period: '5minute',
    gap: HOUR / 2,
  },
  week: {
    label: '7 days',
    hours: 7 * 24,
    period: 'hour',
    gap: 3 * HOUR,
  },
  month: {
    label: '30 days',
    hours: 30 * 24,
    period: 'hour',
    gap: 3 * HOUR,
  },
  year: {
    label: '1 year',
    hours: 365 * 24,
    period: 'day',
    gap: 3 * 24 * HOUR,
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
const ids = computed(() => ({
  supply: entities.data.value?.panel_voltage,
  battery: entities.data.value?.battery_voltage,
}))
const known = computed(() => !!ids.value.supply || !!ids.value.battery)

const query = useQuery(() => {
  const chosen = range.value
  const { supply, battery } = ids.value
  return {
    key: [
      CONFIG_KEY,
      'ha',
      'power',
      chosen,
      supply ?? '',
      battery ?? '',
    ],
    query: async (): Promise<Trend> => {
      const to = Date.now()
      const from = to - RANGES[chosen].hours * HOUR
      const found = await statistics([supply, battery].filter(id => id !== undefined), from, to, RANGES[chosen].period)
      const points = (id?: string) => ((id && found[id]) || []).flatMap(s => typeof s.mean === 'number'
        ? [
            {
              t: (s.start + s.end) / 2,
              v: s.mean,
              low: s.min ?? undefined,
              high: s.max ?? undefined,
            },
          ]
        : [])
      const series: TrendSeries[] = [
        {
          key: 'supply',
          label: 'Panel supply',
          tone: 1,
          points: points(supply),
        },
        {
          key: 'battery',
          label: 'Battery',
          tone: 2,
          points: points(battery),
        },
      ]
      return {
        from,
        to,
        gap: RANGES[chosen].gap,
        series,
      }
    },
    staleTime: 5 * 60_000,
    enabled: known.value,
    placeholderData: (last?: Trend) => last,
  }
})
const shown = computed(() => query.data.value)
const empty = computed(() => shown.value && !shown.value.series.some(s => s.points.length))
const error = computed(() => entities.error.value ?? query.error.value)
const loading = computed(() => entities.isLoading.value || query.isLoading.value)

function refetch() {
  if (!entities.available)
    return
  void (known.value
    ? query.refetch()
    : entities.refetch())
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
        <USelect v-if="entities.available" v-model="range" :items="ranges" size="sm" aria-label="Time to show" class="w-28" />
      </div>
    </template>
    <UEmpty
      v-if="!entities.available" icon="i-lucide-chart-line" variant="naked" size="sm" title="Voltage history needs Home Assistant"
      description="Sign in with Home Assistant to see recorded panel supply and battery voltages."
    />
    <UEmpty
      v-else-if="error && !shown" icon="i-lucide-chart-line" variant="naked" size="sm" title="No history to show" :description="error.message"
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading, onClick: refetch }]"
    />
    <UEmpty
      v-else-if="entities.data.value && !known" icon="i-lucide-chart-line" variant="naked" size="sm" title="No history to show"
      description="Home Assistant doesn’t have the panel’s voltage sensors."
    />
    <UEmpty
      v-else-if="empty" icon="i-lucide-chart-line" variant="naked" size="sm" title="No readings yet"
      description="Home Assistant has kept nothing for this time."
    />
    <USkeleton v-else-if="!shown" class="h-52" />
    <div v-else class="space-y-2 transition-opacity" :class="{ 'opacity-60': query.asyncStatus.value === 'loading' && query.isPlaceholderData.value }">
      <TrendChart label="Panel supply and battery voltage" unit="V" :digits="2" :least="1" :height="200" v-bind="shown" />
      <p class="text-xs text-muted">
        The shading is the lowest and highest around each average.
      </p>
      <p v-if="error" class="text-xs text-warning">
        Couldn’t refresh. Showing the last readings.
      </p>
    </div>
  </UCard>
</template>
