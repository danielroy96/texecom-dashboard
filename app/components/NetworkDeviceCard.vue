<script setup lang="ts">
import type { DeviceDiagnostics, DeviceStatus } from '~/utils/types'

type Device = DeviceDiagnostics['keypads' | 'expanders'][number]
const props = defineProps<{ device: Device, kind: 'keypads' | 'expanders' }>()
const { schema } = usePanel()
const title = computed(() => props.kind === 'keypads'
  ? `Keypad ${props.device.number}`
  : `Expander ${props.device.number}`)
const badge = computed(() => deviceBadge(props.device.status))
const settings = computed(() => {
  const resource = schema.value?.resources.find(r => r.key === props.kind)
  const n = props.device.number
  if (!resource || n < resource.first || n >= resource.first + resource.count)
    return undefined
  return {
    path: `/settings/${props.kind}`,
    query: {
      item: String(n),
    },
  }
})

function deviceBadge(s: DeviceStatus | null): { color: 'error' | 'warning' | 'success' | 'neutral', label: string } | null {
  if (!s)
    return null
  if (s.missing)
    return { color: 'error', label: 'Missing' }
  if (s.tamper)
    return { color: 'error', label: 'Tamper' }
  if (!s.present)
    return { color: 'warning', label: 'Not confirmed' }
  return { color: 'success', label: 'Online' }
}

/** The status line: where it is on the network, errors, outputs, supply. */
function deviceDetail(s: DeviceStatus) {
  const parts = [`Network ${s.network}, device ${s.device}`, `${s.errors} comms error${s.errors === 1
    ? ''
    : 's'}`]
  if (s.output !== undefined)
    parts.push(`output ${s.output ? 'on' : 'off'}`)
  if (s.outputs) {
    parts.push(s.outputs.length
      ? `outputs ${s.outputs.join(', ')} on`
      : 'outputs off')
  }
  if (s.volts !== undefined)
    parts.push(`${s.volts.toFixed(1)} V`)
  if (s.aux_input_low !== undefined)
    parts.push(`aux input ${s.aux_input_low ? 'low' : 'high'}`)
  if (s.psu)
    parts.push(`power supply ${s.psu.volts.toFixed(1)} V, ${s.psu.current_ma} mA`)
  return parts.join(' · ')
}
</script>

<template>
  <UPageCard
    variant="soft"
    :to="settings"
    :aria-label="settings ? `${title}${device.name ? ` · ${device.name}` : ''} settings` : undefined"
    :ui="{
      root: '[&>a]:absolute [&>a]:inset-0',
      container: 'min-w-0 p-3 sm:p-3 lg:flex',
      wrapper: 'items-stretch',
      title: 'flex flex-wrap items-center justify-between gap-1 text-sm font-medium',
      description: 'space-y-1 text-xs text-muted tabular-nums',
    }"
  >
    <template #title>
      <span class="inline-flex items-center gap-1" :class="{ 'text-primary': settings }">
        <UIcon :name="viewFor(kind).icon" class="size-4 shrink-0" :class="{ 'text-muted': !settings }" />
        {{ title }}
        <UIcon v-if="settings" name="i-lucide-chevron-right" class="size-3.5" />
      </span>
      <UBadge v-if="badge" :color="badge.color" variant="subtle" :label="badge.label" />
    </template>
    <template #description>
      <p v-if="device.name" class="text-sm wrap-anywhere text-highlighted">
        {{ device.name }}
      </p>
      <p>{{ areaList(device.areas) }} · Volume {{ device.volume }}</p>
      <p v-if="device.status">
        {{ deviceDetail(device.status) }}
      </p>
      <p v-if="device.status?.psu">
        Power supply flags <code>{{ device.status.psu.flags }}</code>
      </p>
      <p v-if="'screen' in device && device.screen">
        Screen on Overview
      </p>
    </template>
  </UPageCard>
</template>
