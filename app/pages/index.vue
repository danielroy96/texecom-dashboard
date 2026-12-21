<script setup lang="ts">
import type { LiveEvent } from '~/utils/types'
import { useLocalStorage } from '@vueuse/core'

const { info, state, recent, streaming } = usePanel()

const live = useLivePanel()
const keypadOpen = useLocalStorage('texecom-show-keypad', true)
// Keep the shortcuts in the Areas header. Detector activity must not move the keypad.
const zoneLinks = computed(() => Object.entries(state.value?.zones ?? {}).flatMap(([n, z]) => {
  const status = zoneLiveBadge(z)
  if (status.color === 'success')
    return []
  const name = z.name || `Zone ${n}`
  return [
    {
      name,
      status: status.label,
      label: `${name} · ${status.label}`,
      target: `zone-${n}`,
    },
  ]
}))

function showZone() {
  const link = zoneLinks.value[0]
  if (!link)
    return
  const target = document.getElementById(link.target)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}
// The sidebar's name for the page (the Panel card shows the model).
useHead({ title: 'Overview · Texecom Dashboard' })

const conditions = computed(() => state.value?.conditions)

function describe(ev: LiveEvent) {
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

const EVENT_ICONS: Record<LiveEvent['type'], string> = {
  zone: viewFor('zones').icon,
  area: viewFor('areas').icon,
  user: 'i-lucide-user',
  log: 'i-lucide-scroll-text',
  power: 'i-lucide-plug-zap',
  output: viewFor('outputs').icon,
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
    icon: (ev.type === 'area' && AREA_STATES[ev.state]?.icon) || EVENT_ICONS[ev.type],
  })))
const faultCount = computed(() => (conditions.value?.tampers.length ?? 0) + (conditions.value?.faults.length ?? 0))
</script>

<template>
  <PagePanel id="overview" requires="state" title="Overview" icon="i-lucide-gauge">
    <div class="grid gap-4 @min-[46rem]/panel:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <template v-if="!state">
        <div class="min-w-0 space-y-4">
          <USkeleton class="h-24" />
          <USkeleton class="h-80" />
        </div>
        <USkeleton class="h-64" />
      </template>
      <template v-else>
        <div class="min-w-0 space-y-4">
          <SystemAlerts />

          <AreaControls>
            <UButton
              v-if="zoneLinks.length === 1"
              size="sm" color="neutral" variant="ghost"
              class="-me-2 min-w-0" trailing-icon="i-lucide-arrow-down"
              :aria-label="zoneLinks[0]!.label" @click="showZone"
            >
              <span class="truncate">{{ zoneLinks[0]!.name }}</span>
              <span class="shrink-0">· {{ zoneLinks[0]!.status }}</span>
            </UButton>
            <JumpMenu v-else-if="zoneLinks.length" :links="zoneLinks" align="end">
              <UButton
                size="sm" color="neutral" variant="ghost" class="-me-2 min-w-0"
                :label="`${zoneLinks.length} zones to check`" trailing-icon="i-lucide-chevron-down"
              />
            </JumpMenu>
          </AreaControls>

          <UCard as="section" aria-label="Keypad" :ui="{ body: 'p-0 sm:p-0' }">
            <UCollapsible v-model:open="keypadOpen" :ui="{ content: 'motion-reduce:animate-none' }">
              <UButton
                block color="neutral" variant="ghost"
                class="group min-h-14 justify-between rounded-none px-4 focus-visible:-outline-offset-3 sm:px-6"
                :aria-controls="keypadOpen ? 'overview-keypad' : undefined"
                :aria-label="keypadOpen ? 'Hide keypad' : 'Show keypad'"
              >
                <span class="flex items-center gap-1.5 text-sm text-muted group-hover:text-highlighted">
                  {{ keypadOpen ? 'Hide' : 'Show' }}
                  <UIcon name="i-lucide-chevron-down" class="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
                </span>
                <span class="order-first flex items-center gap-2 text-base font-semibold text-highlighted">
                  <UIcon :name="viewFor('keypads').icon" class="size-5 shrink-0 text-muted" />
                  Keypad
                </span>
              </UButton>
              <template #content>
                <KeypadCard id="overview-keypad" />
              </template>
            </UCollapsible>
          </UCard>

          <ZonesCard />
        </div>

        <div class="min-w-0 space-y-4">
          <UCard>
            <template #header>
              <CardTitle icon="i-lucide-server">
                Panel
              </CardTitle>
            </template>
            <dl class="space-y-2 text-sm">
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Model
                </dt><dd>{{ info?.panel?.model }}</dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Firmware
                </dt><dd>{{ info?.panel?.firmware }}</dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Mains
                </dt>
                <dd>
                  <UBadge v-if="conditions?.mains == null" color="neutral" label="Unknown" />
                  <UBadge v-else :color="conditions?.mains === false ? 'error' : 'success'" variant="subtle" :label="conditions?.mains === false ? 'Off: on battery' : 'On'" />
                </dd>
              </div>
              <div v-if="state.power" class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Supply / battery
                </dt><dd class="whitespace-nowrap tabular-nums">
                  {{ state.power.panel_voltage }} V / {{ state.power.battery_voltage }} V
                </dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Settings changes
                </dt>
                <dd>
                  <StatusDetails
                    v-if="info" title="Settings changes" :color="info.writes ? 'primary' : 'neutral'"
                    :label="info.writes ? 'Allowed' : 'Off'"
                    :description="info.writes
                      ? 'You can review changes and send them to the panel.'
                      : 'The alarm service lets you read settings and prepare changes. Sending changes is turned off.'"
                  />
                  <UBadge v-else color="neutral" variant="subtle" label="Unknown" />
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
                <CardTitle icon="i-lucide-rss">
                  Live
                </CardTitle>
                <UBadge :color="live ? 'success' : 'neutral'" variant="subtle" :label="live ? 'Connected' : streaming ? 'Last known' : 'Reconnecting'" />
              </div>
            </template>
            <UEmpty
              v-if="!events.length"
              icon="i-lucide-rss"
              description="Events appear here as they happen."
              variant="naked"
              size="sm"
            />
            <UTimeline
              v-else
              :items="events"
              size="2xs"
              class="w-full"
              :ui="{ title: 'text-sm font-normal text-default break-words', date: 'tabular-nums', wrapper: 'min-w-0 pb-2' }"
            />
            <template #footer>
              <UButton to="/log" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Full event log" class="-ms-2" />
            </template>
          </UCard>
        </div>
      </template>
    </div>
  </PagePanel>
</template>
