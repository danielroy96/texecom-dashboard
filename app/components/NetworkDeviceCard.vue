<script setup lang="ts">
import type { DeviceDiagnostics } from '~/utils/types'

type Device = DeviceDiagnostics['keypads' | 'expanders'][number]
const props = defineProps<{ device: Device, kind: 'keypads' | 'expanders', stale: boolean }>()
const { schema } = usePanel()
const title = computed(() => props.kind === 'keypads'
  ? `Keypad ${props.device.number}`
  : `Expander ${props.device.number}`)
const status = computed(() => props.device.status)
const name = computed(() => props.device.name
  ? `${title.value} · ${props.device.name}`
  : title.value)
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

const hasScreen = computed(() => 'screen' in props.device && props.device.screen)
const readings = computed(() => {
  const s = status.value
  if (!s)
    return []
  const rows: { label: string, value: string, code?: boolean }[] = [
    {
      label: 'Comms errors',
      value: String(s.errors),
    },
  ]
  if (s.output !== undefined) {
    rows.push({
      label: 'Output',
      value: s.output ? 'On' : 'Off',
    })
  }
  if (s.outputs) {
    rows.push(s.outputs.length
      ? {
          label: 'Outputs on',
          value: s.outputs.join(', '),
        }
      : { label: 'Outputs', value: 'Off' })
  }
  if (s.volts !== undefined)
    rows.push({ label: 'Supply', value: `${s.volts.toFixed(1)} V` })
  if (s.aux_input_low !== undefined) {
    rows.push({
      label: 'Aux input',
      value: s.aux_input_low ? 'Low' : 'High',
    })
  }
  if (s.psu) {
    rows.push(
      { label: 'PSU voltage', value: `${s.psu.volts.toFixed(1)} V` },
      { label: 'PSU current', value: `${s.psu.current_ma} mA` },
      { label: 'PSU flags', value: s.psu.flags, code: true },
    )
  }
  return rows
})
</script>

<template>
  <UPageCard
    variant="soft"
    :to="settings"
    :aria-label="settings ? `${name} settings` : undefined"
    :ui="{
      root: 'row-span-2 grid grid-rows-subgrid gap-y-1 [&>a]:absolute [&>a]:inset-0',
      container: 'row-span-2 grid min-w-0 grid-rows-subgrid gap-y-1 p-3 sm:p-3',
    }"
  >
    <!-- Share the heading height across each row, even when one name or badge wraps. -->
    <div class="@container/device flex flex-wrap items-center justify-between gap-1 self-start text-sm font-medium text-highlighted">
      <span class="inline-flex min-w-0 items-center gap-1" :class="{ 'text-primary': settings }">
        <UIcon :name="viewFor(kind).icon" class="size-4 shrink-0" :class="{ 'text-muted': !settings }" />
        <span class="wrap-anywhere text-pretty">{{ name }}</span>
        <UIcon v-if="settings" name="i-lucide-arrow-right" class="size-3.5 shrink-0" />
      </span>
      <span v-if="status" class="inline-flex flex-wrap gap-1 @max-[12.5rem]/device:basis-full">
        <UBadge v-if="status.missing" color="error" variant="subtle" label="Lost" />
        <UBadge v-else-if="!status.present" color="warning" variant="subtle" label="Not present" />
        <UBadge v-else-if="!status.tamper" :color="stale ? 'neutral' : 'success'" variant="subtle" :label="stale ? 'Online at last read' : 'Online'" />
        <UBadge v-if="status.tamper" color="error" variant="subtle" label="Tamper" />
      </span>
    </div>
    <div class="space-y-1 text-xs text-muted tabular-nums">
      <p v-if="status">
        Network {{ status.network }} · Device {{ status.device }}
      </p>
      <p>{{ areaList(device.areas) }} · Volume {{ device.volume }}</p>
      <dl v-if="readings.length || hasScreen" class="space-y-1 pt-1">
        <div v-for="row in readings" :key="row.label" class="flex items-baseline justify-between gap-2">
          <dt class="shrink-0">
            {{ row.label }}
          </dt>
          <dd class="text-end text-highlighted">
            <code v-if="row.code">{{ row.value }}</code>
            <template v-else>
              {{ row.value }}
            </template>
          </dd>
        </div>
        <div v-if="hasScreen" class="flex items-baseline justify-between gap-2">
          <dt>Screen</dt>
          <dd class="text-end text-highlighted">
            On Overview
          </dd>
        </div>
      </dl>
      <p v-if="status?.missing" class="text-error">
        The panel can no longer see this confirmed device.
      </p>
      <p v-else-if="status?.present && !status.confirmed">
        Not confirmed
      </p>
    </div>
  </UPageCard>
</template>
