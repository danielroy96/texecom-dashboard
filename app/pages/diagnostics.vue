<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ArchivedEntry, DeviceDiagnostics, DeviceStatus, DiagError, ZoneDiagnostics, ZonesDiagnostics } from '~/utils/types'
import { useQuery } from '@pinia/colada'

// What the keypad's engineer utilities and Wintex's diagnostics show, as far as the alarm
// service can read it: the panel's power, the devices on its network, the wireless devices, how
// often each zone has been active, and which outputs are on. Wireless devices have a page of their own
// (settings/wireless.vue): here, how they reach the receiver, a summary, and those that need attention.
// Network devices' live status (fitted, missing, tamper, errors, outputs, supply) comes from the
// panel's RAM, where the keypad's View RKP Status and View Exp. Status read it.

const { api } = useApi()
const { state, recent, onConfigRead } = usePanel()

// Each part is kept for the sign-in (so coming back shows the last read at once) and shown as
// soon as it arrives, not when the slowest is in. Under the config key: signing out forgets them
// and a send reads them again.
function part<T>(name: string) {
  return useQuery({
    key: [CONFIG_KEY, 'diagnostics', name],
    query: ({ signal }) => api<T>(`diagnostics/${name}`, { signal }),
    staleTime: 0,
  })
}
const deviceQuery = part<DeviceDiagnostics>('devices')
const zoneQuery = part<ZonesDiagnostics>('zones')
const queries = [deviceQuery, zoneQuery]
const wirelessRead = useWireless()
const { wireless, rows: wirelessRows, notice: wirelessNotice, receiverStatus } = wirelessRead
const devices = computed(() => deviceQuery.data.value ?? null)
const zones = computed(() => zoneQuery.data.value ?? null)
const error = computed(() => [
  ...queries.map(q => q.error.value),
  wirelessRead.error.value,
].find(Boolean)?.message ?? null)
const attentionOnly = ref(false)
const clearAttention = [
  {
    label: 'Show all zones',
    icon: 'i-lucide-eye',
    color: 'neutral' as const,
    variant: 'outline' as const,
    onClick: () => { attentionOnly.value = false },
  },
]
const sections = [
  { label: 'Power', target: 'Power', icon: 'i-lucide-plug-zap' },
  { label: 'Network devices', target: 'Network-devices', icon: 'i-lucide-network' },
  { label: 'Wireless', target: 'Wireless', icon: viewFor('wireless').icon },
  { label: 'Zone activity', target: 'Zone-activity', icon: viewFor('zones').icon },
  { label: 'Outputs', target: 'Outputs', icon: viewFor('outputs').icon },
]
function jump(section: string) {
  const target = document.getElementById(section)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}
const outputs = useTemplateRef('outputs')
const loading = computed((): boolean => queries.some(q => q.isLoading.value) || wirelessRead.loading.value || !!outputs.value?.loading)

// Output states arrive live. Only a manual refresh needs to re-read
// output settings, PC control outputs and control timers too.
function readAll() {
  load()
  void wirelessRead.refetch()
  void outputs.value?.refresh()
}

function load() {
  for (const q of queries)
    void q.refetch()
}

// The settings shown here (keypads, expanders, zones; wireless devices are useWireless's) come from the service's
// cache, checked behind when old: read again when a check finds a change.
const SHOWN = new Set([
  'keypads',
  'expanders',
  'zones',
])
const stopConfig = onConfigRead((resource, changed) => {
  if ((!resource || SHOWN.has(resource)) && (!changed || changed.length))
    load()
})

let timer: ReturnType<typeof setInterval> | undefined
let soon: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  timer = setInterval(load, 60_000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(soon)
  stopConfig()
})
// Zone activity and device events change with what the panel reports: look again shortly after.
watch(() => recent.value[0], (ev) => {
  if (ev && (ev.type === 'zone' || ev.type === 'log')) {
    clearTimeout(soon)
    soon = setTimeout(load, 2000)
  }
})

/** Live power from the event stream, falling back to the diagnostics' reading. */
const power = computed(() => state.value?.power ?? devices.value?.power ?? null)
const mains = computed(() => state.value?.conditions.mains ?? devices.value?.power?.mains ?? null)

const configError = computed<DiagError | null>(() => devices.value?.config_error ?? wireless.value?.config_error ?? zones.value?.config_error ?? null)

const receiverWarnings = computed(() => {
  const found = (wireless.value?.receivers ?? []).flatMap(receiverProblems)
  if (wireless.value?.jamming)
    found.push({ label: 'Radio jamming', color: 'error' })
  return [
    ...new Map(found.map(p => [p.label, p])).values(),
  ]
    .map(p => p.label === 'Tamper'
      ? { ...p, label: 'Receiver tamper' }
      : p)
})
const wirelessAttention = computed(() => wirelessRows.value.filter(z => z.warnings.needsAttention))
const wirelessGlance = computed(() => wirelessSummary(wirelessRows.value))
function wirelessLink(zone: number) {
  return {
    path: '/settings/wireless',
    query: {
      item: String(wirelessDevice(zone)),
    },
  }
}
function deviceLink(z: { name: string, zone: number }) {
  return {
    to: wirelessLink(z.zone),
    label: z.name
      ? `${z.name} · ${z.zone}`
      : `Zone ${z.zone}`,
    variant: 'link' as const,
    trailingIcon: 'i-lucide-arrow-right',
    class: 'min-w-0 max-w-full gap-1 p-0 text-start',
    ui: { label: 'whitespace-normal wrap-anywhere', trailingIcon: 'size-3.5' },
  }
}
// A map for each receiver with devices to draw.
const wirelessMaps = computed(() => (wireless.value?.receivers ?? []).map(r => ({
  key: r.expander,
  title: r.name || `Expander ${r.expander}`,
  devices: wirelessRows.value.filter(z => z.zone >= r.first_zone && z.zone <= r.last_zone),
})).filter(m => m.devices.some(z => z.radio)))

/** Fitted by the live status when it's read, else known from the service's config. */
function isFitted(s: DeviceStatus | null, known = false) {
  return s
    ? s.fitted || s.confirmed
    : known
}
const knownKeypads = computed(() => devices.value?.keypads.filter(k => isFitted(k.status, k.known)) ?? [])
const otherKeypads = computed(() => devices.value?.keypads.filter(k => !isFitted(k.status, k.known)) ?? [])
const fittedExpanders = computed(() => devices.value?.expanders.filter(e => isFitted(e.status, true)) ?? [])
const otherExpanders = computed(() => devices.value?.expanders.filter(e => !isFitted(e.status, true)) ?? [])

/** A zone that hasn't been active in this long is worth a look (a dead detector, or a flat battery). */
const QUIET_DAYS = 14

function quiet(lastActive: string | null) {
  if (!zones.value?.counting || !zones.value.since)
    return false
  const since = lastActive ?? zones.value.since
  return Date.now() - new Date(since).getTime() > QUIET_DAYS * 86_400_000
}

/** A zone's state now, named and coloured as on the overview: the live state, else the diagnostics' own. */
function zoneNow(z: ZoneDiagnostics) {
  return zoneLiveBadge(state.value?.zones[String(z.zone)] ?? { ...z, active: z.active ?? null })
}

const activityRows = computed(() => (zones.value?.zones ?? [])
  .filter(zone => !attentionOnly.value || quiet(zone.last_active) || zoneNow(zone).color !== 'success'))

// On narrow cards, lay each reading out over a few lines. Keep the same
// cells and headers, with visible labels for the values below the zone.
const readingTableUI = {
  root: '-mx-4 sm:-mx-6 focus-visible:-outline-offset-2',
  base: '@max-2xl/table:block',
  thead: '@max-2xl/table:sr-only',
  tbody: '@max-2xl/table:block',
  tr: '@max-2xl/table:grid @max-2xl/table:grid-cols-2 @max-2xl/table:items-center @max-2xl/table:gap-x-2 @max-2xl/table:gap-y-1.5 @max-2xl/table:px-4 sm:@max-2xl/table:px-6 @max-2xl/table:py-3',
  th: cardTableUI.th,
  td: 'p-0 whitespace-normal @2xl/table:p-2 @2xl/table:first:ps-6 @2xl/table:last:pe-6',
}
const zoneColumn = {
  id: 'zone',
  header: 'Zone',
  meta: {
    class: { td: 'wrap-anywhere @2xl/table:min-w-32 @2xl/table:max-w-60' },
  },
}
const summary = {
  class: { td: '@max-2xl/table:row-start-1 @max-2xl/table:col-start-2 @max-2xl/table:text-right' },
}
const detail = {
  class: { td: '@max-2xl/table:col-span-2 @max-2xl/table:flex @max-2xl/table:items-baseline @max-2xl/table:justify-between @max-2xl/table:gap-2 @max-2xl/table:text-right @max-2xl/table:text-xs' },
}
const zoneColumns: TableColumn<ZoneDiagnostics>[] = [
  zoneColumn,
  { id: 'now', header: 'Now', meta: summary },
  {
    accessorKey: 'activations',
    header: 'Activations',
    meta: {
      class: {
        th: 'text-right',
        td: `${detail.class.td} text-right tabular-nums`,
      },
    },
  },
  { id: 'active', header: 'Last active', meta: detail },
  { id: 'alarm', header: 'Last alarm', meta: detail },
]
const eventColumns: TableColumn<ArchivedEntry>[] = [
  { accessorKey: 'name', header: 'Event' },
  { id: 'device', header: 'Device' },
  {
    id: 'when',
    header: 'When',
    meta: {
      class: { th: 'text-right', td: 'text-right whitespace-nowrap tabular-nums text-muted' },
    },
  },
]
</script>

<template>
  <PagePanel
    id="diagnostics"
    title="Diagnostics"
    icon="i-lucide-activity"
    description="Check power, network devices, wireless signals, zone activity and output states."
  >
    <template #filters>
      <nav aria-label="Diagnostics sections">
        <div class="hidden items-center gap-1 @min-[50rem]/panel:flex">
          <UButton
            v-for="section in sections" :key="section.target"
            :icon="section.icon" :label="section.label" :aria-controls="section.target"
            variant="ghost" color="neutral" @click="jump(section.target)"
          />
        </div>
        <div class="@min-[50rem]/panel:hidden">
          <JumpMenu :links="sections">
            <UButton color="neutral" variant="outline" label="Sections" icon="i-lucide-list" trailing-icon="i-lucide-chevron-down" />
          </JumpMenu>
        </div>
      </nav>
    </template>
    <template #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Refresh all diagnostic readings" :loading="loading" @click="readAll" />
    </template>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Some diagnostic readings are unavailable" :description="error" />
    <UAlert
      v-else-if="configError"
      color="warning"
      variant="subtle"
      :icon="configError.code === 'udl_busy' ? 'i-lucide-hourglass' : 'i-lucide-triangle-alert'"
      title="Some of the panel's settings couldn't be read"
      :description="configError.code === 'udl_busy'
        ? 'The panel ignores reads for about a minute after someone uses a keypad. Device settings will show when it answers; read again shortly.'
        : configError.error"
    />

    <div class="grid gap-4 @min-[46rem]/panel:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
      <UCard id="Power" tabindex="-1" class="scroll-mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <CardTitle icon="i-lucide-plug-zap">
              Power
            </CardTitle>
            <UPopover v-if="devices?.power?.raw" :content="{ align: 'end', collisionPadding: 12 }">
              <UButton class="-me-2 -my-1" color="neutral" variant="ghost" size="sm" icon="i-lucide-binary" label="Raw reply" />
              <template #content>
                <div class="w-64 max-w-[calc(100vw-2rem)] space-y-2 p-3 text-sm">
                  <p class="font-medium text-highlighted">
                    Panel power reply
                  </p>
                  <code class="block rounded-md bg-elevated p-2 text-xs select-all">{{ devices.power.raw.match(/../g)?.join(' ') }}</code>
                  <p class="text-xs text-muted">
                    Hexadecimal · {{ formatTime(devices.power.read_at, { seconds: true }) }}
                  </p>
                </div>
              </template>
            </UPopover>
          </div>
        </template>
        <div v-if="!power && loading" class="space-y-2">
          <USkeleton v-for="n in 5" :key="n" class="h-5" />
        </div>
        <UEmpty v-else-if="!power" icon="i-lucide-plug-zap" description="No reading yet." variant="naked" size="sm" />
        <dl v-else class="space-y-2 text-sm">
          <div class="flex items-center justify-between gap-2">
            <dt class="text-muted">
              Mains
            </dt>
            <dd><UBadge :color="mains === null ? 'neutral' : mains === false ? 'error' : 'success'" variant="subtle" :label="mains === false ? 'Off: on battery' : mains === null ? 'Unknown' : 'On'" /></dd>
          </div>
          <div class="flex items-center justify-between gap-2">
            <dt class="text-muted">
              Panel supply
            </dt><dd class="tabular-nums">
              {{ power.panel_voltage.toFixed(2) }} V
            </dd>
          </div>
          <div class="flex items-center justify-between gap-2">
            <dt class="text-muted">
              Panel current
            </dt><dd class="tabular-nums">
              {{ power.panel_current_ma }} mA
            </dd>
          </div>
          <div class="flex items-center justify-between gap-2">
            <dt class="text-muted">
              Battery
            </dt><dd class="tabular-nums">
              {{ power.battery_voltage.toFixed(2) }} V
            </dd>
          </div>
          <div class="flex items-center justify-between gap-2">
            <dt class="text-muted">
              Battery charging
            </dt><dd class="tabular-nums">
              {{ power.battery_current_ma }} mA
            </dd>
          </div>
        </dl>
        <template v-if="devices?.power" #footer>
          <p class="text-xs text-muted">
            Updated <RelativeTime :at="devices.power.read_at" />. Checked every minute. Current is measured in 9 mA steps.
          </p>
        </template>
      </UCard>

      <UCard id="Network-devices" tabindex="-1" class="scroll-mt-4">
        <template #header>
          <CardTitle icon="i-lucide-network">
            Network devices
          </CardTitle>
        </template>
        <div v-if="!devices && loading" class="grid gap-2 sm:grid-cols-2">
          <USkeleton v-for="n in 4" :key="n" class="h-16" />
        </div>
        <div v-else-if="devices" class="space-y-3">
          <UAlert v-if="deviceQuery.error.value" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Showing the last device readings" />
          <UAlert
            v-else-if="!devices.status_mapped"
            :color="devices.status_error ? 'warning' : 'neutral'"
            variant="subtle" :icon="devices.status_error ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
            title="Live device status unavailable"
            :description="devices.status_error?.error ?? 'Only settings are available for devices on this panel.'"
          />
          <div v-if="knownKeypads.length || fittedExpanders.length" class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
            <NetworkDeviceCard v-for="k in knownKeypads" :key="`k${k.number}`" kind="keypads" :device="k" />
            <NetworkDeviceCard v-for="e in fittedExpanders" :key="`e${e.number}`" kind="expanders" :device="e" />
          </div>
          <UEmpty v-else icon="i-lucide-network" description="No keypads or expanders to show." variant="naked" size="sm" />
          <p v-if="devices.status_mapped && (otherKeypads.length || otherExpanders.length)" class="text-xs text-muted">
            Not fitted, but with settings:
            <template v-if="otherKeypads.length">
              keypads {{ otherKeypads.map(k => k.number).join(', ') }}
            </template><template v-if="otherKeypads.length && otherExpanders.length">
              ·
            </template><template v-if="otherExpanders.length">
              expanders {{ otherExpanders.map(e => e.number).join(', ') }}
            </template>.
          </p>
          <p v-else-if="otherKeypads.length" class="text-xs text-muted">
            Keypads {{ otherKeypads.map(k => k.number).join(', ') }} have settings, but whether they're fitted couldn't be read.
          </p>
          <div>
            <h3 class="text-sm font-medium text-highlighted">
              Recent tampers and trouble
            </h3>
            <p v-if="!devices.archive" class="text-sm text-muted">
              Needs the alarm service to keep its log archive.
            </p>
            <p v-else-if="!devices.events?.length" class="text-sm text-muted">
              None in the event log.
            </p>
            <UTable
              v-else
              tabindex="0" role="region" aria-label="Recent tampers and trouble"
              :data="devices.events"
              :columns="eventColumns" :ui="cardTableUI"
            >
              <template #device-cell="{ row: { original: e } }">
                <span class="text-muted">Device {{ e.parameter }}</span>
              </template>
              <template #when-cell="{ row: { original: e } }">
                {{ formatTime(e.panel_time) }}
              </template>
            </UTable>
          </div>
        </div>
        <UEmpty v-else icon="i-lucide-network" description="Device readings unavailable." variant="naked" size="sm" />
      </UCard>
    </div>

    <UCard id="Wireless" tabindex="-1" class="scroll-mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle :icon="viewFor('wireless').icon">
            Wireless
          </CardTitle>
          <UButton to="/settings/wireless" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Wireless devices" />
        </div>
      </template>
      <USkeleton v-if="!wireless && wirelessRead.loading.value" class="h-96" />
      <div v-else class="space-y-5">
        <UAlert v-if="wirelessNotice" v-bind="wirelessNotice" variant="subtle" />
        <div v-if="!wirelessRows.length && receiverWarnings.length" class="flex flex-wrap items-center gap-2 text-sm">
          <UBadge v-for="p in receiverWarnings" :key="p.label" :color="p.color" variant="subtle" :label="p.label" />
        </div>
        <UEmpty
          v-if="!wirelessRows.length && !wirelessNotice"
          :icon="viewFor('wireless').icon" variant="naked" size="sm"
          :description="wireless ? 'No wireless zones.' : 'Wireless readings unavailable.'"
        />
        <section v-if="wirelessAttention.length" class="space-y-2">
          <h3 class="text-sm font-medium text-highlighted">
            Needs attention
          </h3>
          <ul class="space-y-2 text-sm">
            <li v-for="z in wirelessAttention" :key="z.zone" class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <UButton v-bind="deviceLink(z)" />
              <span class="flex min-w-0 flex-wrap gap-1">
                <UBadge
                  v-for="p in z.problems" :key="p.label" :color="p.color" variant="subtle" :label="p.label"
                  class="max-w-full" :ui="{ label: 'whitespace-normal wrap-anywhere' }"
                />
              </span>
            </li>
          </ul>
        </section>
        <div v-if="wireless && wirelessRows.length" class="grid gap-6" :class="{ '@min-[46rem]/panel:grid-cols-[minmax(0,1fr)_15rem]': wirelessMaps.length }">
          <div v-if="wirelessMaps.length" class="min-w-0 space-y-6">
            <section v-for="m in wirelessMaps" :key="m.key" :aria-label="`Signal map: ${m.title}`">
              <h3 v-if="wirelessMaps.length > 1" class="mb-3 text-sm font-medium wrap-anywhere text-highlighted">
                {{ m.title }}
              </h3>
              <WirelessMap :devices="m.devices" @select="navigateTo(wirelessLink($event))" />
            </section>
          </div>
          <dl class="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] content-start gap-x-6 gap-y-3 text-sm [&_dt]:text-muted">
            <div v-for="c in wirelessGlance.checks" :key="c.name" class="flex flex-wrap items-center justify-between gap-2">
              <dt>{{ c.name }}</dt>
              <dd><UBadge :color="c.color" variant="subtle" :label="c.value" /></dd>
            </div>
            <div class="flex items-start justify-between gap-2">
              <dt>{{ (wireless.receivers?.length ?? 0) > 1 ? 'Receivers' : 'Receiver' }}</dt>
              <dd class="flex min-w-0 flex-wrap justify-end gap-1">
                <UBadge
                  v-for="p in receiverWarnings" :key="p.label" :color="p.color" variant="subtle" :label="p.label"
                  class="max-w-full" :ui="{ label: 'whitespace-normal wrap-anywhere' }"
                />
                <UBadge v-if="!receiverWarnings.length" v-bind="receiverStatus" variant="subtle" />
              </dd>
            </div>
            <div v-if="wirelessGlance.weakest">
              <dt>Weakest signal</dt>
              <dd>
                <div class="flex items-baseline justify-between gap-2">
                  <UButton v-bind="deviceLink(wirelessGlance.weakest)" />
                  <span class="tabular-nums" :class="{ 'text-warning': wirelessGlance.weakest.warnings.weak }">{{ wirelessGlance.weakest.signal }}%</span>
                </div>
                <UProgress
                  class="mt-1.5" size="sm" :model-value="wirelessGlance.weakest.signal" :color="wirelessGlance.weakest.warnings.weak ? 'warning' : 'success'"
                  aria-label="Weakest signal"
                />
              </dd>
            </div>
            <div v-if="wirelessGlance.quietest">
              <dt>Longest since last message</dt>
              <dd>
                <UButton v-bind="deviceLink(wirelessGlance.quietest)" />
                <span class="block" :class="wirelessGlance.quietest.warnings.late ? 'text-warning' : 'text-muted'">
                  {{ lastMessage(wirelessGlance.quietest.radio) }}
                </span>
              </dd>
            </div>
            <div v-if="wireless.archive">
              <dt>Last radio jamming</dt>
              <dd>{{ wireless.jamming_events?.[0] ? formatTime(wireless.jamming_events[0].panel_time) : 'None in the event log' }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </UCard>

    <UCard id="Zone-activity" tabindex="-1" class="scroll-mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle :icon="viewFor('zones').icon">
            Zone activity
          </CardTitle>
          <UButton to="/walk-test" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Walk test" />
        </div>
      </template>
      <div v-if="!zones && loading" class="space-y-2">
        <USkeleton v-for="n in 4" :key="n" class="h-8" />
      </div>
      <div v-else-if="zones" class="space-y-3">
        <USwitch v-if="zones.zones.length" v-model="attentionOnly" label="Needs attention" />
        <UAlert v-if="zoneQuery.error.value" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Showing the last activity counts" />
        <UEmpty
          v-if="!activityRows.length" :icon="viewFor('zones').icon" variant="naked" size="sm"
          :title="!zones.zones.length ? 'No zone activity reported' : zoneQuery.error.value ? 'No warnings in the available readings' : 'No zones need attention'"
          :actions="attentionOnly && zones.zones.length ? clearAttention : undefined"
        />
        <UTable
          v-else
          role="region" aria-label="Zone activity"
          :data="activityRows" :columns="zoneColumns" :ui="readingTableUI"
          :get-row-id="z => String(z.zone)"
        >
          <template #zone-cell="{ row: { original: z } }">
            <span class="font-medium text-highlighted">{{ z.name || `Zone ${z.zone}` }}</span>
            <span v-if="z.name" class="whitespace-nowrap text-muted"> · {{ z.zone }}</span>
            <span class="block text-xs text-muted">{{ z.type_name }}{{ z.wireless ? ' · wireless' : '' }}</span>
          </template>
          <template #now-cell="{ row: { original: z } }">
            <UBadge :color="zoneNow(z).color" variant="subtle" :label="zoneNow(z).label" />
          </template>
          <template #activations-cell="{ row: { original: z } }">
            <span class="shrink-0 @2xl/table:hidden" aria-hidden="true">Activations</span>
            {{ z.activations ?? '—' }}
          </template>
          <template #active-cell="{ row: { original: z } }">
            <span class="shrink-0 @2xl/table:hidden" aria-hidden="true">Last active</span>
            <span :class="{ 'text-warning': quiet(z.last_active) }">
              <RelativeTime v-if="z.last_active" :at="z.last_active" />
              <template v-else>{{ zones.counting ? 'None since counting began' : '—' }}</template>
              <span v-if="quiet(z.last_active)" class="block text-xs font-medium">Check detector</span>
            </span>
          </template>
          <template #alarm-cell="{ row: { original: z } }">
            <span class="shrink-0 @2xl/table:hidden" aria-hidden="true">Last alarm</span>
            <span class="text-muted">{{ z.last_alarm ? `${z.last_alarm.name}, ${formatTime(z.last_alarm.panel_time)}` : '—' }}</span>
          </template>
        </UTable>
        <p class="text-xs text-muted">
          <template v-if="zones.counting">
            The alarm service counts live zone events.<span v-if="zones.since"> Counting started <RelativeTime :at="zones.since" />.</span>{{ zones.persisted ? '' : ' Counts reset when it restarts.' }}
            Check detectors with no activity for over {{ QUIET_DAYS }} days.
          </template>
          <template v-else>
            The alarm service isn't counting activations.
          </template>
          The keypad’s View Act. Counts uses the panel’s own counters, which the dashboard can’t read yet.
        </p>
      </div>
      <UEmpty v-else :icon="viewFor('zones').icon" description="Zone activity unavailable." variant="naked" size="sm" />
    </UCard>

    <OutputsCard id="Outputs" ref="outputs" tabindex="-1" class="scroll-mt-4" />
  </PagePanel>
</template>
