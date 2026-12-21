<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ArchivedEntry, DeviceDiagnostics, DeviceStatus, DiagError, WirelessDiagnostics, ZoneDiagnostics, ZonesDiagnostics } from '~/utils/types'
import { useQuery } from '@pinia/colada'

// What the keypad's engineer utilities and Wintex's diagnostics show, as far as the alarm
// service can read it: the panel's power, the devices on its network, the wireless devices, how
// often each zone has been active, and which outputs are on. Wireless signal, battery and check-ins
// come from the records the keypad's Ricochet diagnostics read (decoded from the panel firmware).
// Network devices' live status (fitted, missing, tamper, errors, outputs, supply) comes from the
// panel's RAM, where the keypad's View RKP Status and View Exp. Status read it.

const { api } = useApi()
const { state, schema, recent, onConfigRead } = usePanel()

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
const wirelessQuery = part<WirelessDiagnostics>('wireless')
const zoneQuery = part<ZonesDiagnostics>('zones')
const queries = [deviceQuery, wirelessQuery, zoneQuery]
const devices = computed(() => deviceQuery.data.value ?? null)
const wireless = computed(() => wirelessQuery.data.value ?? null)
const zones = computed(() => zoneQuery.data.value ?? null)
const error = computed(() => queries.map(q => q.error.value).find(Boolean)?.message ?? null)
const attentionOnly = ref(false)
const clearAttention = [
  {
    label: 'Show all zones',
    color: 'neutral' as const,
    variant: 'outline' as const,
    onClick: () => { attentionOnly.value = false },
  },
]
function jump(section: string) {
  const target = document.getElementById(section.replace(' ', '-'))
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}
const outputs = useTemplateRef('outputs')
const loading = computed((): boolean => queries.some(q => q.isLoading.value) || !!outputs.value?.loading)

// Output states arrive live. Only a manual refresh needs to re-read
// output settings, PC control outputs and control timers too.
function readAll() {
  load()
  void outputs.value?.refresh()
}

function load() {
  for (const q of queries)
    void q.refetch()
}

// The settings shown here (keypads, expanders, wireless devices, zones) come from the service's
// cache, checked behind when old: read again when a check finds a change.
const SHOWN = new Set([
  'keypads',
  'expanders',
  'wireless',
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

const modeField = computed(() => schema.value?.resources.find(r => r.key === 'zones')?.fields.find(f => f.key === 'device_mode'))
function deviceMode(v: number | null) {
  if (v === null)
    return '—'
  return modeField.value?.options?.find(o => o.value === v)?.label ?? String(v)
}

type WirelessZone = WirelessDiagnostics['zones'][number]

const wirelessRows = computed(() => (wireless.value?.zones ?? [])
  .map(zone => ({
    ...zone,
    warnings: wirelessWarnings(zone),
  }))
  .filter(zone => !attentionOnly.value || zone.warnings.needsAttention))

const wirelessSections = computed(() => [
  {
    label: 'About wireless readings',
    icon: 'i-lucide-circle-help',
    value: 'readings',
    slot: 'readings' as const,
    show: wireless.value?.zones.length,
  },
  {
    label: 'Learned devices and reports',
    icon: 'i-lucide-binary',
    value: 'reports',
    slot: 'reports' as const,
    show: wireless.value?.devices.length,
  },
].filter(item => item.show))

function lastMessage(z: WirelessZone) {
  const r = z.radio
  if (!r)
    return '—'
  if (r.over_an_hour)
    return 'Over an hour ago'
  if (r.last_message_seconds === null)
    return 'Not since the panel started'
  const m = Math.round(r.last_message_seconds / 60)
  return m < 1
    ? 'Under a minute ago'
    : `${m} min ago`
}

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
const wirelessColumns: TableColumn<(typeof wirelessRows.value)[number]>[] = [
  zoneColumn,
  {
    id: 'mode',
    header: 'Mode',
    meta: {
      class: { th: '@max-2xl/table:hidden', td: 'min-w-24 @max-2xl/table:hidden' },
    },
  },
  { id: 'message', header: 'Last message', meta: detail },
  { id: 'supervision', header: 'Supervision' },
  {
    id: 'battery',
    header: 'Battery',
    meta: {
      class: { td: '@max-2xl/table:text-right' },
    },
  },
  { id: 'signal', header: 'Signal', meta: summary },
]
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
type LearnedDevice = WirelessDiagnostics['devices'][number]
const learnedColumns: TableColumn<LearnedDevice>[] = [
  {
    accessorKey: 'number',
    header: '#',
    meta: {
      class: { td: 'w-12 tabular-nums' },
    },
  },
  { accessorKey: 'device_id', header: 'Device ID' },
  { id: 'address', header: 'Address' },
  { id: 'report', header: 'Receiver\'s report' },
]
</script>

<template>
  <PagePanel
    id="diagnostics"
    title="Diagnostics"
    icon="i-lucide-activity"
    description="Check power, network devices, wireless signals, zone activity and output states."
  >
    <template #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Refresh all diagnostic readings" :loading="loading" @click="readAll" />
    </template>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <nav class="flex flex-wrap gap-2" aria-label="Diagnostics sections">
        <UButton v-for="section in ['Wireless', 'Zone activity', 'Outputs']" :key="section" :label="section" variant="soft" @click="jump(section)" />
      </nav>
      <USwitch v-model="attentionOnly" label="Needs attention" description="Wireless and zone activity" />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Some diagnostic readings are unavailable" :description="error" />
    <UAlert
      v-else-if="configError"
      color="warning"
      variant="subtle"
      icon="i-lucide-hourglass"
      title="Some of the panel's settings couldn't be read"
      :description="configError.code === 'udl_busy'
        ? 'The panel ignores reads for about a minute after someone uses a keypad. Device settings will show when it answers; read again shortly.'
        : configError.error"
    />

    <div class="grid gap-4 @min-[46rem]/panel:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="flex items-center gap-2 font-semibold text-highlighted">
              <UIcon name="i-lucide-plug-zap" class="size-5 text-muted" />
              Power
            </h2>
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

      <UCard>
        <template #header>
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-network" class="size-5 text-muted" />
            Network devices
          </h2>
        </template>
        <div v-if="!devices && loading" class="grid gap-2 sm:grid-cols-2">
          <USkeleton v-for="n in 4" :key="n" class="h-16" />
        </div>
        <div v-else-if="devices" class="space-y-3">
          <UAlert v-if="deviceQuery.error.value" color="warning" variant="subtle" icon="i-lucide-history" title="Showing the last device readings" />
          <UAlert
            v-else-if="!devices.status_mapped"
            :color="devices.status_error ? 'warning' : 'neutral'"
            variant="subtle" icon="i-lucide-info"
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
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-radio" class="size-5 text-muted" />
            Wireless
          </h2>
          <div class="flex flex-wrap gap-2">
            <UBadge v-if="wireless?.jamming" color="error" variant="subtle" icon="i-lucide-radio-tower" label="Radio jamming" />
            <UBadge v-if="wireless && !wireless.signal_mapped && !wireless.live_error" color="neutral" variant="outline" label="Signal readings unavailable" />
          </div>
        </div>
      </template>
      <div v-if="!wireless && loading" class="space-y-2">
        <USkeleton v-for="n in 3" :key="n" class="h-8" />
      </div>
      <div v-else-if="wireless" class="space-y-3">
        <UAlert v-if="wirelessQuery.error.value" color="warning" variant="subtle" icon="i-lucide-history" title="Showing the last wireless readings" />
        <UAlert
          v-else-if="wireless.live_error" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
          title="Live wireless readings unavailable"
          :description="wireless.live_error.code === 'udl_busy' ? 'The panel is busy. Try reading again in a minute.' : wireless.live_error.error"
        />
        <UEmpty
          v-if="!wirelessRows.length" icon="i-lucide-radio" variant="naked" size="sm"
          :title="!wireless.zones.length ? 'No wireless zones' : (wireless.live_error || wirelessQuery.error.value) ? 'No warnings in the available readings' : 'No wireless zones need attention'"
          :actions="attentionOnly && wireless.zones.length ? clearAttention : undefined"
        />
        <UTable
          v-else
          role="region" aria-label="Wireless zones"
          :data="wirelessRows" :columns="wirelessColumns" :ui="readingTableUI"
          :get-row-id="z => String(z.zone)"
        >
          <template #zone-cell="{ row: { original: z } }">
            <span class="font-medium text-highlighted">{{ z.name || `Zone ${z.zone}` }}</span>
            <span v-if="z.name" class="whitespace-nowrap text-muted"> · {{ z.zone }}</span>
            <span class="block text-xs text-muted">
              {{ z.radio?.type_name }}
              <span v-if="z.device_mode !== null" class="@2xl/table:hidden">{{ z.radio?.type_name ? ' · ' : '' }}<span class="sr-only">Mode </span>{{ deviceMode(z.device_mode) }}</span>
            </span>
            <UBadge v-if="z.warnings.tamper" class="mt-1" color="error" variant="subtle" size="sm" label="Tamper" />
          </template>
          <template #mode-cell="{ row: { original: z } }">
            {{ deviceMode(z.device_mode) }}
          </template>
          <template #message-cell="{ row: { original: z } }">
            <span class="shrink-0 @2xl/table:hidden" aria-hidden="true">Last message</span>
            <span :class="{ 'text-warning': z.warnings.late }">{{ lastMessage(z) }}</span>
          </template>
          <template #supervision-cell="{ row: { original: z } }">
            <UBadge :color="z.warnings.supervision ? 'error' : 'success'" variant="subtle">
              <span class="@2xl/table:hidden" aria-hidden="true">Supervision</span>{{ z.warnings.supervision ? 'Fault' : 'OK' }}
            </UBadge>
          </template>
          <template #battery-cell="{ row: { original: z } }">
            <UBadge :color="z.warnings.battery ? 'warning' : 'success'" variant="subtle">
              <span class="@2xl/table:hidden" aria-hidden="true">Battery</span>{{ z.warnings.battery ? 'Low' : 'OK' }}
            </UBadge>
          </template>
          <template #signal-cell="{ row: { original: z } }">
            <WirelessSignal v-if="z.signal !== null" :zone="z.zone" :signal="z.signal" :radio="z.radio" :weak="z.warnings.weak" />
            <span v-else class="text-muted"><span class="@2xl/table:hidden">Signal </span>—</span>
          </template>
        </UTable>
        <UAccordion
          v-if="wirelessSections.length" :items="wirelessSections" type="multiple"
          :ui="{ trigger: 'py-2.5 text-sm', leadingIcon: 'size-4 text-muted', body: 'pb-2', content: 'motion-reduce:animate-none' }"
        >
          <template #readings-body>
            <div class="max-w-prose space-y-2 py-2 text-sm text-muted">
              <p><strong>Last message</strong> includes check-ins. The panel counts in 15-second steps up to one hour. See Zone activity for the last detection.</p>
              <p><strong>Signal</strong> is the weakest hop to the receiver on the keypad’s Ricochet scale. Select the percentage to see each hop. The dashboard highlights signals below {{ WEAK_SIGNAL }}% and messages over an hour old.</p>
              <p><strong>Supervision</strong> comes from the event log. A <strong>low battery</strong> can be reported by the log or by the device.</p>
              <p v-if="!wireless.archive">
                The event log archive is off. The service loses its record of previous events when it restarts.
              </p>
            </div>
          </template>
          <template #reports-body>
            <UTable
              tabindex="0" role="region" aria-label="Learned devices"
              :data="wireless.devices"
              :columns="learnedColumns" class="mt-2" :ui="{ ...cardTableUI, td: `${cardTableUI.td} font-mono text-xs text-muted`, th: `${cardTableUI.th} text-xs` }"
            >
              <template #address-cell="{ row: { original: d } }">
                {{ d.raw && d.raw_address !== undefined ? d.raw_address.toString(16) : '—' }}
              </template>
              <template #report-cell="{ row: { original: d } }">
                {{ d.raw ? d.raw.match(/../g)?.join(' ') : '—' }}
              </template>
            </UTable>
            <p class="mt-2 text-xs text-muted">
              The receiver’s report is shown in hexadecimal. Its contents haven’t been decoded yet.
            </p>
          </template>
        </UAccordion>
      </div>
      <UEmpty v-else icon="i-lucide-radio" description="Wireless readings unavailable." variant="naked" size="sm" />
    </UCard>

    <UCard id="Zone-activity" tabindex="-1" class="scroll-mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-scan-eye" class="size-5 text-muted" />
            Zone activity
          </h2>
          <UButton to="/walk-test" color="neutral" variant="ghost" size="sm" icon="i-lucide-footprints" label="Walk test" />
        </div>
      </template>
      <div v-if="!zones && loading" class="space-y-2">
        <USkeleton v-for="n in 4" :key="n" class="h-8" />
      </div>
      <div v-else-if="zones" class="space-y-3">
        <UAlert v-if="zoneQuery.error.value" color="warning" variant="subtle" icon="i-lucide-history" title="Showing the last activity counts" />
        <UEmpty
          v-if="!activityRows.length" icon="i-lucide-scan-eye" variant="naked" size="sm"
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
      <UEmpty v-else icon="i-lucide-scan-eye" description="Zone activity unavailable." variant="naked" size="sm" />
    </UCard>

    <OutputsCard id="Outputs" ref="outputs" tabindex="-1" class="scroll-mt-4" />
  </PagePanel>
</template>
