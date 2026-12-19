<script setup lang="ts">
import type { PanelEvent } from '~/utils/types'
import { useLocalStorage } from '@vueuse/core'

const { info, state, recent, streaming } = usePanel()

const live = useLivePanel()
const keypadOpen = useLocalStorage('texecom-show-keypad', true)
const attention = computed(() => Object.entries(state.value?.zones ?? {}).filter(([,z]) => z.active || z.bypassed || z.fault || z.masked || z.condition === 'tamper' || z.condition === 'short'))
function showZone(n: string) {
  document.getElementById(`zone-${n}`)?.focus()
}
// The sidebar's name for the page (the Panel card shows the model).
useHead({ title: 'Overview · Texecom Dashboard' })

const conditions = computed(() => state.value?.conditions)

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
    case 'output': {
      const on = bitsOn(ev.state, 8)
      return `${ev.name}: ${on.length
        ? `${on.join(', ')} on`
        : 'all off'}`
    }
    case 'security': return `Codes locked out for ${Math.round(ev.seconds / 60) || 1} min: too many wrong codes from ${ev.source === 'app'
      ? 'this app'
      : 'Home Assistant'}`
  }
}

const EVENT_ICONS: Record<PanelEvent['type'], string> = {
  zone: 'i-lucide-door-open',
  area: 'i-lucide-shield',
  user: 'i-lucide-user',
  log: 'i-lucide-scroll-text',
  power: 'i-lucide-plug-zap',
  output: 'i-lucide-toggle-right',
  security: 'i-lucide-shield-alert',
}
// Log entries that say again what an area's change already says: its group's Armed or Disarmed
// (Open/Close, Part Armed, User Code...), and the exit or entry starting.
const AREA_LOG_GROUPS = new Set([5, 6]) // Disarmed, Armed
const AREA_LOG_CODES = new Set([32, 34]) // Exit Started, Entry Started
type RecentEvent = (typeof recent.value)[number]

/** A log entry that repeats an area change for one of its areas, a few seconds either side. */
function repeatsAreaChange(ev: RecentEvent, all: RecentEvent[]) {
  if (ev.type !== 'log' || !(AREA_LOG_GROUPS.has(ev.group) || AREA_LOG_CODES.has(ev.code)))
    return false
  return all.some(o => o.type === 'area'
    && (!ev.areas || ev.areas & (1 << (o.area - 1)))
    && Math.abs(o.at.getTime() - ev.at.getTime()) < 15_000)
}

// The Live feed: what happens, without the periodic power readings (on Diagnostics) or a log
// entry for an arming or disarming the area's own line already shows.
const events = computed(() => recent.value
  .filter(ev => ev.type !== 'power' && !repeatsAreaChange(ev, recent.value))
  .slice(0, 12)
  .map((ev, i) => ({
    value: i,
    title: describe(ev),
    date: formatTime(ev.at, { date: false, seconds: true }),
    icon: EVENT_ICONS[ev.type],
  })))
const faultCount = computed(() => (conditions.value?.tampers.length ?? 0) + (conditions.value?.faults.length ?? 0))
</script>

<template>
  <PagePanel id="overview" title="Overview" icon="i-lucide-gauge">
    <div v-if="!state" class="grid gap-4 lg:grid-cols-3">
      <div class="space-y-4 lg:col-span-2">
        <USkeleton class="h-24" />
        <USkeleton class="h-80" />
      </div>
      <USkeleton class="h-64" />
    </div>
    <div v-else class="grid gap-4 lg:grid-cols-3">
      <div class="space-y-4 lg:col-span-2">
        <SystemAlerts />

        <AreaControls />

        <div v-if="attention.length" class="flex flex-wrap gap-2">
          <UButton v-for="[n, z] in attention" :key="n" :label="`${z.name || `Zone ${n}`} · ${zoneLiveBadge(z).label}`" variant="subtle" color="neutral" @click="showZone(n)" />
        </div>
        <UCollapsible v-model:open="keypadOpen">
          <UButton variant="ghost" icon="i-lucide-keyboard" :label="keypadOpen ? 'Hide keypad' : 'Show keypad'" :trailing-icon="keypadOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" />
          <template #content>
            <KeypadCard />
          </template>
        </UCollapsible>

        <ZonesCard />
      </div>

      <div class="space-y-4">
        <UCard>
          <template #header>
            <h2 class="font-semibold text-highlighted">
              Panel
            </h2>
          </template>
          <dl class="space-y-2 text-sm">
            <div class="flex justify-between gap-2">
              <dt class="text-muted">
                Model
              </dt><dd>{{ info?.panel?.model }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-muted">
                Firmware
              </dt><dd>{{ info?.panel?.firmware }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-muted">
                Mains
              </dt>
              <dd>
                <UBadge v-if="conditions?.mains == null" color="neutral" label="Unknown" />
                <UBadge v-else :color="conditions?.mains === false ? 'error' : 'success'" variant="subtle" :label="conditions?.mains === false ? 'Off: on battery' : 'On'" />
              </dd>
            </div>
            <div v-if="state.power" class="flex justify-between gap-2">
              <dt class="text-muted">
                Panel supply / battery
              </dt><dd class="whitespace-nowrap tabular-nums">
                {{ state.power.panel_voltage }} V / {{ state.power.battery_voltage }} V
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-muted">
                Settings changes from this app
              </dt>
              <dd>
                <UTooltip :text="info?.writes ? 'Changes reviewed here can be sent to the panel.' : 'Turned off in the alarm service\'s settings: settings can be read and staged, but not sent.'">
                  <UBadge :color="info?.writes ? 'primary' : 'neutral'" variant="subtle" :label="info?.writes ? 'Allowed' : 'Off'" />
                </UTooltip>
              </dd>
            </div>
          </dl>
          <PanelClock class="mt-2" />
          <p v-if="faultCount" class="mt-3 text-sm text-warning">
            {{ faultCount === 1 ? 'One fault or tamper' : `${faultCount} faults or tampers` }}: see System alerts.
          </p>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="font-semibold text-highlighted">
                Live
              </h2>
              <UBadge :color="live ? 'success' : 'neutral'" variant="subtle" :label="live ? 'Connected' : streaming ? 'Last known' : 'Reconnecting'" />
            </div>
          </template>
          <UEmpty
            v-if="!events.length"
            icon="i-lucide-radio"
            description="Events appear here as they happen."
            variant="naked"
            size="sm"
          />
          <UTimeline
            v-else
            :items="events"
            size="2xs"
            class="w-full"
            :ui="{ title: 'truncate text-sm font-normal text-default', date: 'tabular-nums', wrapper: 'min-w-0 pb-2' }"
          />
          <template #footer>
            <UButton to="/log" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Full event log" />
          </template>
        </UCard>
      </div>
    </div>
  </PagePanel>
</template>
