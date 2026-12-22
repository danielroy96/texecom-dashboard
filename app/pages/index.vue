<script setup lang="ts">
import type { LiveEvent } from '~/utils/types'
import { useLocalStorage } from '@vueuse/core'

const { info, state, recent, streaming, connecting, updatedAt, refreshing, loadError, retry } = usePanel()

const live = useLivePanel()
const disarmNotice = useDisarmNotice()
const receiving = computed(() => streaming.value && info.value?.link && state.value?.link)
const connection = computed(() => {
  if (live.value)
    return { label: 'Connected', text: 'Live events update the dashboard between full status readings.', color: 'success' as const }
  if (connecting.value)
    return { label: 'Connecting', text: 'Waiting for live events from the alarm service.', color: 'neutral' as const }
  if (loadError.value)
    return { label: 'Last known', text: loadError.value, color: 'warning' as const }
  if (!info.value?.link || !state.value?.link)
    return { label: 'Offline', text: 'The alarm service has lost its connection to the panel.', color: 'warning' as const }
  return {
    label: 'Last known',
    text: streaming.value ? 'Waiting for a fresh status reading.' : 'Reconnecting to live events.',
    color: 'warning' as const,
  }
})
const keypadOpen = useLocalStorage('texecom-show-keypad', true)
// Keep the shortcuts in the Areas header. Detector activity must not move the keypad.
const zoneLinks = computed(() => Object.entries(state.value?.zones ?? {}).flatMap(([n, z]) => {
  const status = zoneLiveBadge(z)
  if (status.color === 'success')
    return []
  const number = `Zone ${n}`
  const name = z.name || number
  const detail = name === number
    ? status.label
    : `${number} · ${status.label}`
  return [
    {
      name,
      detail,
      status: status.label,
      label: `${name} · ${detail}`,
      target: `zone-${n}`,
    },
  ]
}))

function showZone() {
  const link = zoneLinks.value[0]
  if (link)
    jumpTo(link.target)
}

function jumpTo(id: string) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}
// The sidebar's name for the page (the Panel card shows the model).
useHead({ title: 'Overview · Texecom Dashboard' })

const conditions = computed(() => state.value?.conditions)

function describe(ev: LiveEvent) {
  const zoneName = (n: number) => state.value?.zones[n]?.name ?? `Zone ${n}`
  switch (ev.type) {
    case 'zone': {
      const status = zoneLiveBadge({ ...ev, type_name: state.value?.zones[ev.zone]?.type_name ?? '' })
      return `${zoneName(ev.zone)} · ${status.label}`
    }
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
const alertsCard = useTemplateRef('alertsCard')
</script>

<template>
  <PagePanel id="overview" requires="state" title="Overview" icon="i-lucide-gauge">
    <div class="grid gap-4 @min-[46rem]/panel:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <template v-if="!state">
        <div class="min-w-0 space-y-4">
          <span class="sr-only" role="status">Reading panel status…</span>
          <USkeleton class="h-24" />
          <USkeleton class="h-80" />
        </div>
        <USkeleton class="h-64" />
      </template>
      <template v-else>
        <div class="min-w-0 space-y-4">
          <SystemAlerts id="system-alerts" ref="alertsCard" class="jump-target" tabindex="-1" />

          <AreaControls>
            <UButton
              v-if="zoneLinks.length === 1"
              size="sm" color="neutral" variant="ghost"
              class="-me-2 min-w-0" trailing-icon="i-lucide-arrow-down"
              @click="showZone"
            >
              <span class="flex min-w-0 flex-col items-end @md/panel:flex-row @md/panel:items-center @md/panel:gap-1.5">
                <span class="max-w-full truncate">{{ zoneLinks[0]!.name }}</span>
                <span class="font-normal whitespace-nowrap text-muted @md/panel:hidden">{{ zoneLinks[0]!.detail }}</span>
                <span class="hidden shrink-0 @md/panel:inline">· {{ zoneLinks[0]!.status }}</span>
              </span>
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
          <UCard as="section" aria-label="Panel">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <CardTitle icon="i-lucide-server">
                  Panel
                </CardTitle>
                <StatusDetails title="Panel connection" :color="connection.color" :label="connection.label" :description="connection.text">
                  <p v-if="updatedAt" class="text-xs text-muted tabular-nums">
                    Last full update · {{ formatTime(new Date(updatedAt), { seconds: true }) }}
                  </p>
                  <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read status again" :loading="refreshing || connecting" @click="retry" />
                </StatusDetails>
              </div>
            </template>
            <dl class="space-y-2 text-sm">
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Model
                </dt><dd class="text-end wrap-anywhere">
                  {{ info?.panel?.model || state.panel?.model || 'Unknown' }}
                </dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Firmware
                </dt><dd class="text-end wrap-anywhere">
                  {{ info?.panel?.firmware || state.panel?.firmware || 'Unknown' }}
                </dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-muted">
                  Mains
                </dt>
                <dd>
                  <UBadge v-if="conditions?.mains === false" color="warning" variant="subtle" label="Off · on battery" />
                  <UBadge v-else-if="alertsCard?.mainsOff" color="warning" variant="subtle" label="Failure reported" />
                  <UBadge v-else-if="conditions?.mains == null" color="neutral" variant="subtle" label="Unknown" />
                  <UBadge v-else color="success" variant="subtle" label="On" />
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
                    v-if="info?.writes && (!live || disarmNotice)" title="Settings changes" color="neutral"
                    :label="live ? 'Review only' : 'Waiting'"
                    :description="live ? `${disarmNotice} You can review changes and send them once all areas are disarmed.` : 'You can prepare changes. Sending them requires current panel status.'"
                  />
                  <StatusDetails
                    v-else-if="info" title="Settings changes" :color="info.writes ? 'primary' : 'neutral'"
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
            <UButton
              v-if="alertsCard?.anything" color="neutral" variant="outline" size="sm" class="mt-3"
              icon="i-lucide-triangle-alert" label="View system alerts" aria-controls="system-alerts" @click="jumpTo('system-alerts')"
            />
          </UCard>

          <UCard>
            <template #header>
              <div class="flex items-center justify-between">
                <CardTitle icon="i-lucide-rss">
                  Live events
                </CardTitle>
                <UBadge v-if="!receiving" color="neutral" variant="subtle" :label="connecting ? 'Connecting' : 'Paused'" />
              </div>
            </template>
            <UEmpty
              v-if="!events.length"
              icon="i-lucide-rss"
              :description="receiving ? 'Events appear here as they happen.' : 'Events will appear when the panel reconnects.'"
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
