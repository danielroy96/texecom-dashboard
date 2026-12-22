<script setup lang="ts">
// One wireless device's signal and temperature over time, in its drawer.

const props = defineProps<{ zone: number, days: number }>()

const MOST = 160
const { query, points, gap } = useWirelessHistory(() => props.days)
const signal = computed(() => points(props.zone, 'signal', MOST))
const temperature = computed(() => points(props.zone, 'temperature_c', MOST))
</script>

<template>
  <USkeleton v-if="!query.data.value && query.isLoading.value" class="h-32" />
  <p v-else-if="!query.data.value" class="text-sm text-muted">
    The readings over time are unavailable.
  </p>
  <p v-else-if="!signal.length && !temperature.length" class="text-sm text-muted">
    Nothing kept for this device in the last {{ days }} days.
  </p>
  <div v-else class="space-y-5">
    <TrendChart
      v-if="signal.length" label="Signal over time" unit="%" :from="query.data.value.from" :to="query.data.value.to" :gap="gap(MOST)" :range="[0, 100]" :height="140"
      :level="{ value: WEAK_SIGNAL, label: 'Weak' }" :series="[{ key: 'signal', label: 'Signal', tone: 1, points: signal }]"
    />
    <TrendChart
      v-if="temperature.length" label="Temperature over time" unit="°C" :from="query.data.value.from" :to="query.data.value.to" :gap="gap(MOST)" :least="8" :height="140"
      :series="[{ key: 'temperature', label: 'Temperature', tone: 2, points: temperature }]"
    />
  </div>
</template>
