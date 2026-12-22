<script setup lang="ts">
import type { WirelessKind } from '~/utils/trend'

defineProps<{ devices: { zone: number, name: string }[] }>()
const emit = defineEmits<{ select: [zone: number] }>()
const days = defineModel<number>('days', { required: true })

const kind = ref<WirelessKind>('signal')
const kinds = [
  { label: 'Signal', value: 'signal' },
  { label: 'Temperature', value: 'temperature_c' },
]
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
          <USelect v-model="days" :items="WIRELESS_RANGES" size="sm" aria-label="Time to show" class="w-24" />
        </div>
      </div>
    </template>
    <WirelessHistoryCharts :devices="devices" :kind="kind" :days="days" @select="emit('select', $event)" />
  </UCard>
</template>
