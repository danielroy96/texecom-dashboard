<script setup lang="ts">
import type { PanelEvent } from '~/utils/types'

const { info, state, recent, streaming } = usePanel()

// Only areas with zones in them: an empty area never reads "ready", which says nothing useful.
const areas = computed(() => {
  const used = Object.values(state.value?.zones ?? {}).reduce((mask, z) => mask | z.areas, 0)
  return Object.entries(state.value?.areas ?? {})
    .map(([n, a]) => ({
      n: Number(n),
      ...a,
    }))
    .filter(a => used & (1 << (a.n - 1)))
})
const zones = computed(() => Object.entries(state.value?.zones ?? {}).map(([n, z]) => ({
  n: Number(n),
  ...z,
})))
const conditions = computed(() => state.value?.conditions)

function zoneBadge(z: (typeof zones.value)[number]) {
  if (z.condition === 'tamper' || z.condition === 'short')
    return { label: 'Tamper', color: 'error' as const }
  if (z.fault || z.masked || z.failed_test)
    return { label: 'Fault', color: 'warning' as const }
  if (z.bypassed)
    return { label: 'Omitted', color: 'neutral' as const }
  if (z.active) {
    return {
      label: z.type_name?.startsWith('Entry')
        ? 'Open'
        : 'Movement',
      color: 'warning' as const,
    }
  }
  return {
    label: z.type_name?.startsWith('Entry')
      ? 'Closed'
      : 'Clear',
    color: 'success' as const,
  }
}

function describe(ev: PanelEvent) {
  const zoneName = (n: number) => state.value?.zones[n]?.name ?? `Zone ${n}`
  switch (ev.type) {
    case 'zone': return `${zoneName(ev.zone)}: ${ev.active
      ? 'active'
      : (ev.condition ?? 'clear')}`
    case 'area': return `Area ${areaLetter(ev.area)}: ${AREA_STATES[ev.state]?.label ?? ev.state}`
    case 'user': return `${ev.name ?? `User ${ev.user}`} by ${ev.method}`
    case 'log': return ev.name
    case 'power': return `Power ${ev.panel_voltage} V`
  }
}
</script>

<template>
  <div v-if="!state" class="flex justify-center py-24">
    <UIcon name="i-lucide-loader" class="size-8 animate-spin text-dimmed" />
  </div>
  <div v-else class="grid gap-4 lg:grid-cols-3">
    <div class="space-y-4 lg:col-span-2">
      <KeypadCard />

      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">
            Areas
          </h2>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <div v-for="a in areas" :key="a.n" class="flex items-center justify-between rounded-md bg-elevated/50 px-3 py-2">
            <span class="text-sm font-medium whitespace-nowrap">Area {{ areaLetter(a.n) }}</span>
            <span class="flex items-center gap-2">
              <UBadge v-if="a.state && AREA_STATES[a.state]" :color="AREA_STATES[a.state]!.color" variant="subtle" :icon="AREA_STATES[a.state]!.icon" :label="AREA_STATES[a.state]!.label" />
              <UBadge v-if="a.ready === false" color="neutral" variant="outline" label="Not ready" />
            </span>
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="font-semibold text-highlighted">
              Zones in use
            </h2>
            <UButton to="/settings/zones" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Settings" />
          </div>
        </template>
        <div class="grid gap-2 sm:grid-cols-2">
          <div v-for="z in zones" :key="z.n" class="flex items-center justify-between gap-2 rounded-md bg-elevated/50 px-3 py-2">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">
                {{ z.name || `Zone ${z.n}` }}
              </p>
              <p class="text-xs text-muted">
                Zone {{ z.n }} · {{ z.type_name }}
              </p>
            </div>
            <UBadge :color="zoneBadge(z).color" variant="subtle" :label="zoneBadge(z).label" />
          </div>
        </div>
      </UCard>
    </div>

    <div class="space-y-4">
      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">
            Panel
          </h2>
        </template>
        <dl class="space-y-2 text-sm">
          <div class="flex justify-between">
            <dt class="text-muted">
              Model
            </dt><dd>{{ info?.panel?.model }}</dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Firmware
            </dt><dd>{{ info?.panel?.firmware }}</dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Mains
            </dt>
            <dd>
              <UBadge :color="conditions?.mains === false ? 'error' : 'success'" variant="subtle" :label="conditions?.mains === false ? 'On battery' : 'On'" />
            </dd>
          </div>
          <div v-if="state.power" class="flex justify-between">
            <dt class="text-muted">
              Supply / battery
            </dt><dd class="whitespace-nowrap">
              {{ state.power.panel_voltage }} V / {{ state.power.battery_voltage }} V
            </dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Settings changes
            </dt>
            <dd>
              <UBadge :color="info?.writes ? 'warning' : 'neutral'" variant="subtle" :label="info?.writes ? 'On' : 'Off'" />
            </dd>
          </div>
        </dl>
        <div v-if="conditions && (conditions.tampers.length || conditions.faults.length)" class="mt-4 space-y-2">
          <UAlert v-for="t in conditions.tampers" :key="t" color="error" variant="subtle" icon="i-lucide-shield-alert" :title="t" />
          <UAlert v-for="f in conditions.faults" :key="f" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="f" />
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="font-semibold text-highlighted">
              Live
            </h2>
            <UBadge :color="streaming ? 'success' : 'neutral'" variant="subtle" :label="streaming ? 'Connected' : 'Reconnecting'" />
          </div>
        </template>
        <p v-if="!recent.length" class="text-sm text-muted">
          Events appear here as they happen.
        </p>
        <ul v-else class="space-y-1 text-sm">
          <li v-for="(ev, i) in recent.slice(0, 12)" :key="i" class="flex justify-between gap-2">
            <span class="truncate">{{ describe(ev) }}</span>
            <span class="shrink-0 text-xs text-muted tabular-nums">{{ ev.at.toLocaleTimeString('en-GB') }}</span>
          </li>
        </ul>
        <template #footer>
          <UButton to="/log" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Full event log" />
        </template>
      </UCard>
    </div>
  </div>
</template>
