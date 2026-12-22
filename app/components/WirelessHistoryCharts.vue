<script setup lang="ts">
import type { TrendSeries, WirelessKind } from '~/utils/trend'

// Compare one reading across the filtered devices, or both readings in a
// device's drawer. One query and the same time range serve both views.
const props = defineProps<{
  devices: { zone: number, name: string }[]
  days: number
  kind?: WirelessKind
}>()
const emit = defineEmits<{ select: [zone: number] }>()
const { data, error, isLoading, refetch, points } = useWirelessHistory(() => props.days)
const charts = computed(() => {
  const kinds: WirelessKind[] = props.kind
    ? [props.kind]
    : ['signal', 'temperature_c']
  return props.devices.flatMap(d => kinds.map((kind) => {
    const signal = kind === 'signal'
    const series: TrendSeries = {
      key: kind,
      label: signal ? 'Signal' : 'Temperature',
      tone: signal ? 1 : 2,
      points: points(d.zone, kind, props.kind ? 80 : 160),
    }
    return {
      zone: d.zone,
      name: d.name
        ? `${d.name} · Zone ${d.zone}`
        : `Zone ${d.zone}`,
      signal,
      series,
      first: series.points[0],
    }
  }))
})
const temperatureRange = computed(() => valueRange(charts.value.filter(c => !c.signal).map(c => c.series), 8))
const hasReadings = computed(() => charts.value.some(c => c.first))
const hasLines = computed(() => charts.value.some(c => c.series.points.length > 1))
const hasAverages = computed(() => charts.value.some(c => c.series.points.some(p => p.start !== undefined)))
const emptyTitle = computed(() => props.kind === 'temperature_c'
  ? 'No temperature readings for this period'
  : props.kind ? 'No signal readings for this period' : 'No readings for this period')
</script>

<template>
  <USkeleton v-if="!data && isLoading" class="h-40" />
  <UEmpty
    v-else-if="!data" icon="i-lucide-chart-line" variant="naked" size="sm" title="Wireless history unavailable" :description="error?.message"
    :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: () => refetch() }]"
  />
  <UEmpty
    v-else-if="!data.kept" icon="i-lucide-chart-line" variant="naked" size="sm" title="Wireless history is off"
    description="The alarm service isn’t keeping wireless readings."
  />
  <div v-else class="space-y-4">
    <UAlert v-if="error" icon="i-lucide-triangle-alert" color="warning" variant="subtle" title="Couldn’t refresh wireless history" description="Showing the last readings for this period." />
    <UEmpty
      v-if="!hasReadings" icon="i-lucide-chart-line" variant="naked" size="sm" :title="emptyTitle"
      :description="data.samples.length ? 'Only readings reported by the receiver are recorded. Try a different time range.' : 'The service records readings every one to six hours.'"
    />
    <template v-else>
      <p v-if="!hasLines" class="text-sm text-muted">
        Trends appear after two readings. The service records them every one to six hours.
      </p>
      <div v-else class="space-y-1 text-xs text-muted">
        <p v-if="kind !== 'temperature_c'" class="flex items-center gap-2">
          <span class="w-5 shrink-0 border-t-2 border-dashed border-warning" aria-hidden="true" />
          Signal is weak below {{ WEAK_SIGNAL }}%.
        </p>
        <p>
          Select a time or use the arrow keys to inspect a reading.
          <template v-if="hasAverages">
            Shading shows the lowest and highest readings around each average.
          </template>
        </p>
      </div>
      <div class="grid gap-x-8 gap-y-5" :class="kind && '@min-[40rem]/panel:grid-cols-2 @min-[72rem]/panel:grid-cols-3'">
        <section v-for="c in charts" :key="`${c.zone}-${c.series.key}`" class="min-w-0 space-y-1">
          <UButton
            v-if="kind" :label="c.name" variant="link" color="neutral" trailing-icon="i-lucide-chevron-right"
            class="max-w-full px-0 font-semibold text-highlighted" :ui="{ label: 'whitespace-normal wrap-anywhere text-start', trailingIcon: 'size-4 text-muted' }"
            @click="emit('select', c.zone)"
          />
          <p v-if="!c.first" class="text-sm text-muted">
            No {{ c.series.label.toLowerCase() }} readings for this period.
          </p>
          <div v-else-if="c.series.points.length === 1" class="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm tabular-nums">
            <span class="text-muted">{{ c.series.label }}</span>
            <span class="font-medium text-highlighted">{{ c.first.v }}{{ c.signal ? '%' : ' °C' }}</span>
            <UBadge v-if="c.signal && c.first.v < WEAK_SIGNAL" label="Weak" color="warning" variant="subtle" size="sm" />
            <span class="text-xs text-muted">{{ formatTime(new Date(c.first.t)) }}</span>
          </div>
          <TrendChart
            v-else :label="`${c.name}, ${c.series.label.toLowerCase()} over time`" :unit="c.signal ? '%' : '°C'"
            :series="[c.series]" :from="data.from" :to="data.to" :gap="WIRELESS_GAP" :range="c.signal ? [0, 100] : temperatureRange"
            :height="kind ? 114 : 140" :level="c.signal ? { value: WEAK_SIGNAL, label: 'Weak' } : undefined"
          />
        </section>
      </div>
      <p v-if="kind !== 'signal'" class="text-xs text-muted">
        Temperatures haven’t been checked against a thermometer, so treat them as a guide.
      </p>
    </template>
  </div>
</template>
