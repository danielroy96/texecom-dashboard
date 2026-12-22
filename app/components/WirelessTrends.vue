<script setup lang="ts">
import type { WirelessKind } from '~/composables/useWirelessHistory'

// Every wireless device's signal or temperature over time, side by side on the same scale: a
// device drifting out of range, or a room getting damp and cold, stands out from the others.

const props = defineProps<{ devices: { zone: number, name: string }[] }>()
const emit = defineEmits<{ select: [zone: number] }>()
const days = defineModel<number>('days', { required: true })

const MOST = 80
const { query, points, gap } = useWirelessHistory(() => days.value)
const kind = ref<WirelessKind>('signal')
const kinds = [
  { label: 'Signal', value: 'signal' },
  { label: 'Temperature', value: 'temperature_c' },
]
const ranges = [
  { label: '7 days', value: 7 },
  { label: '30 days', value: 30 },
  { label: '1 year', value: 365 },
]

const charts = computed(() => props.devices.map(d => ({
  zone: d.zone,
  name: d.name || `Zone ${d.zone}`,
  series: [
    {
      key: kind.value,
      label: kind.value === 'signal'
        ? 'Signal'
        : 'Temperature',
      tone: (kind.value === 'signal'
        ? 1
        : 2) as 1 | 2,
      points: points(d.zone, kind.value, MOST),
    },
  ],
})))
// One scale for all, so the charts can be compared.
const range = computed<[number, number]>(() => kind.value === 'signal'
  ? [0, 100]
  : valueRange(charts.value.flatMap(c => c.series), 8))
const samples = computed(() => query.data.value?.samples.length ?? 0)
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <CardTitle icon="i-lucide-chart-line">
          Signal and temperature
        </CardTitle>
        <div class="flex flex-wrap items-center gap-2">
          <USelect v-model="kind" :items="kinds" size="sm" aria-label="Reading to show" class="w-32" />
          <USelect v-model="days" :items="ranges" size="sm" aria-label="Time to show" class="w-24" />
        </div>
      </div>
    </template>
    <div v-if="!query.data.value && query.isLoading.value" class="grid gap-6 @min-[40rem]/panel:grid-cols-2">
      <USkeleton v-for="n in 4" :key="n" class="h-28" />
    </div>
    <UEmpty
      v-else-if="!query.data.value" icon="i-lucide-chart-line" variant="naked" size="sm" title="No history to show" :description="query.error.value?.message"
      :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: () => { query.refetch() } }]"
    />
    <UEmpty
      v-else-if="!query.data.value.kept" icon="i-lucide-chart-line" variant="naked" size="sm" title="No history to show"
      description="The alarm service isn’t keeping any history."
    />
    <UEmpty
      v-else-if="samples < 2" icon="i-lucide-chart-line" variant="naked" size="sm" title="The graphs have just started"
      description="The alarm service notes each device’s readings every few hours. Check back tomorrow."
    />
    <div v-else class="grid gap-x-8 gap-y-6 @min-[40rem]/panel:grid-cols-2 @min-[72rem]/panel:grid-cols-3">
      <section v-for="c in charts" :key="c.zone" class="min-w-0 space-y-1">
        <UButton :label="c.name" variant="link" color="neutral" class="max-w-full px-0 font-semibold text-highlighted" :ui="{ label: 'whitespace-normal wrap-anywhere text-start' }" @click="emit('select', c.zone)" />
        <TrendChart
          v-if="c.series[0]!.points.length"
          :label="`${c.name}: ${c.series[0]!.label.toLowerCase()} over time`" :unit="kind === 'signal' ? '%' : '°C'"
          :series="c.series" :from="query.data.value.from" :to="query.data.value.to" :gap="gap(MOST)" :range="range" :height="104"
          :level="kind === 'signal' ? { value: WEAK_SIGNAL, label: 'Weak' } : undefined"
        />
        <p v-else class="text-sm text-muted">
          Nothing kept in this time. A device is left out while it hasn’t been heard from for over an hour.
        </p>
      </section>
    </div>
    <template v-if="samples >= 2 && kind === 'temperature_c'" #footer>
      <p class="text-xs text-muted">
        Temperatures haven’t been checked against a thermometer, so treat them as a guide.
      </p>
    </template>
  </UCard>
</template>
