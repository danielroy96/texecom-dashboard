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
const loading = computed(() => queries.some(q => q.isLoading.value))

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

function areaList(a: number[] | undefined) {
  return a?.length
    ? a.map(areaLetter).join(', ')
    : 'none'
}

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
function deviceDetail(s: DeviceStatus | null) {
  if (!s)
    return ''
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

/** When a zone was last active, or that it hasn't been since the service began counting. */
function lastActive(z: ZoneDiagnostics) {
  if (z.last_active)
    return ago(z.last_active)
  if (!zones.value?.counting)
    return '—'
  return 'None since counting began'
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
    description="The panel's power, the devices on its network and their live status, the wireless devices and how often each zone is active."
  >
    <template #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Refresh device and zone readings" :loading="loading" @click="load" />
    </template>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <nav class="flex flex-wrap gap-2" aria-label="Diagnostics sections">
        <UButton v-for="section in ['Wireless', 'Zone activity', 'Outputs']" :key="section" :label="section" variant="soft" @click="jump(section)" />
      </nav>
      <USwitch v-model="attentionOnly" label="Needs attention" description="Wireless and zone activity" />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the diagnostics" :description="error" />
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
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-plug-zap" class="size-5 text-muted" />
            Power
          </h2>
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
            Read {{ ago(devices.power.read_at) }}, every minute. Currents come in 9 mA steps.
            <UTooltip :text="`The panel's raw reply: ${devices.power.raw.match(/../g)?.join(' ')}`">
              <UIcon name="i-lucide-binary" class="size-3.5 align-[-2px]" />
            </UTooltip>
          </p>
        </template>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="flex items-center gap-2 font-semibold text-highlighted">
              <UIcon name="i-lucide-network" class="size-5 text-muted" />
              Network devices
            </h2>
            <UTooltip
              v-if="devices && !devices.status_mapped"
              :text="devices.status_error ? `The panel's answer: ${devices.status_error.error}` : 'Where this panel keeps each device\'s live status hasn\'t been worked out yet, so only their settings show.'"
            >
              <UBadge color="neutral" variant="outline" :label="devices.status_error ? 'Couldn\'t read live status' : 'Live status not known yet'" />
            </UTooltip>
          </div>
        </template>
        <div v-if="!devices && loading" class="grid gap-2 sm:grid-cols-2">
          <USkeleton v-for="n in 4" :key="n" class="h-16" />
        </div>
        <div v-else-if="devices" class="space-y-3">
          <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
            <div v-for="k in knownKeypads" :key="`k${k.number}`" class="rounded-md bg-elevated/50 px-3 py-2">
              <div class="flex items-center justify-between gap-2">
                <p class="text-sm font-medium text-highlighted">
                  Keypad {{ k.number }}<span v-if="k.name" class="font-normal text-muted"> · {{ k.name }}</span>
                </p>
                <UBadge v-if="deviceBadge(k.status)" :color="deviceBadge(k.status)!.color" variant="subtle" :label="deviceBadge(k.status)!.label" />
              </div>
              <p class="text-xs text-muted">
                Areas {{ areaList(k.areas) }} · volume {{ k.volume }}{{ k.screen ? ' · screen on the overview' : '' }}
              </p>
              <p v-if="k.status" class="text-xs text-muted tabular-nums">
                {{ deviceDetail(k.status) }}
              </p>
            </div>
            <div v-for="e in fittedExpanders" :key="`e${e.number}`" class="rounded-md bg-elevated/50 px-3 py-2">
              <div class="flex items-center justify-between gap-2">
                <p class="text-sm font-medium text-highlighted">
                  Expander {{ e.number }}<span v-if="e.name" class="font-normal text-muted"> · {{ e.name }}</span>
                </p>
                <UBadge v-if="deviceBadge(e.status)" :color="deviceBadge(e.status)!.color" variant="subtle" :label="deviceBadge(e.status)!.label" />
              </div>
              <p class="text-xs text-muted">
                Areas {{ areaList(e.areas) }} · volume {{ e.volume }}
              </p>
              <UTooltip v-if="e.status" :text="e.status.psu ? `The power supply's flags, as the keypad's expander status shows them: ${e.status.psu.flags}` : ''" :disabled="!e.status.psu">
                <p class="text-xs text-muted tabular-nums">
                  {{ deviceDetail(e.status) }}
                </p>
              </UTooltip>
            </div>
          </div>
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
            <p class="text-sm font-medium text-highlighted">
              Recent tampers and trouble
            </p>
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
            <UTooltip v-if="wireless && !wireless.signal_mapped" text="Where this panel keeps each device's signal strength hasn't been worked out yet.">
              <UBadge color="neutral" variant="outline" label="Signal not known yet" />
            </UTooltip>
          </div>
        </div>
      </template>
      <div v-if="!wireless && loading" class="space-y-2">
        <USkeleton v-for="n in 3" :key="n" class="h-8" />
      </div>
      <div v-else-if="wireless" class="space-y-3">
        <UAlert
          v-if="wireless.live_error" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
          title="Live wireless readings unavailable"
          :description="wireless.live_error.code === 'udl_busy' ? 'The panel is busy. Try reading again in a minute.' : wireless.live_error.error"
        />
        <UEmpty
          v-if="!wirelessRows.length" icon="i-lucide-radio" variant="naked" size="sm"
          :title="!wireless.zones.length ? 'No wireless zones' : wireless.live_error ? 'No warnings in the available readings' : 'No wireless zones need attention'"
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
        <UEmpty
          v-if="!activityRows.length" icon="i-lucide-scan-eye" variant="naked" size="sm"
          :title="zones.zones.length ? 'No zones need attention' : 'No zone activity reported'"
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
              {{ lastActive(z) }}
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
            The alarm service counts live zone events{{ zones.since ? ` (started ${ago(zones.since)})` : '' }}.{{ zones.persisted ? '' : ' Counts reset when it restarts.' }}
            Check detectors with no activity for over {{ QUIET_DAYS }} days.
          </template>
          <template v-else>
            The alarm service isn't counting activations.
          </template>
          The keypad’s View Act. Counts uses the panel’s own counters, which the dashboard can’t read yet.
        </p>
      </div>
    </UCard>

    <OutputsCard id="Outputs" tabindex="-1" class="scroll-mt-4" />
  </PagePanel>
</template>
