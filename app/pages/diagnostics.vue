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

/** Below this, a wireless link is worth a look (the keypad's own scale, 0-100). */
const WEAK_SIGNAL = 30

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

function lowBattery(z: WirelessZone) {
  return z.low_battery || !!z.radio?.low_battery
}

function signalTitle(z: WirelessZone) {
  const r = z.radio
  if (!r?.signal?.length)
    return 'No message on record since the panel started'
  const hops = r.signal.map(s => `${s}%`).join(' → ')
  if (!r.repeaters)
    return `Straight to the receiver: ${hops}`
  const plural = r.repeaters > 1
    ? 's'
    : ''
  return `Through ${r.repeaters} repeater${plural}: ${hops}`
}

/** Signal bars out of 4, at the keypad scale's 0, 30, 50 and 75%. */
function bars(pct: number) {
  return [0, 30, 50, 75].filter(t => pct > t || (t > 0 && pct >= t)).length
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
  return zones.value.since
    ? `Not since counting began, ${ago(zones.value.since)}`
    : 'Not yet'
}

const countingFor = computed(() => zones.value?.since
  ? ago(zones.value.since).replace(' ago', '')
  : '')

const zoneColumn = {
  id: 'zone',
  header: 'Zone',
  meta: {
    class: { td: 'min-w-36 max-w-60 wrap-break-word @max-md/table:max-w-36' },
  },
}
const wirelessColumns: TableColumn<WirelessZone>[] = [
  zoneColumn,
  {
    id: 'mode',
    header: 'Mode',
    meta: {
      class: { td: 'min-w-28' },
    },
  },
  { id: 'message', header: 'Last message' },
  { id: 'supervision', header: 'Supervision' },
  { id: 'battery', header: 'Battery' },
  { id: 'signal', header: 'Signal' },
]
const zoneColumns: TableColumn<ZoneDiagnostics>[] = [
  zoneColumn,
  { id: 'now', header: 'Now' },
  {
    accessorKey: 'activations',
    header: 'Activations',
    meta: {
      class: { th: 'text-right', td: 'text-right tabular-nums' },
    },
  },
  { id: 'active', header: 'Last active' },
  { id: 'alarm', header: 'Last alarm' },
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
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" aria-label="Read again" :ui="{ label: 'hidden @md/panel:inline' }" :loading="loading" @click="load" />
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
        <UTable
          tabindex="0" role="region" aria-label="Wireless zones"
          :data="attentionOnly ? wireless.zones.filter(z => z.supervision_fault || lowBattery(z) || z.radio?.tamper) : wireless.zones"
          :columns="wirelessColumns" :column-pinning="{ left: ['zone'] }" :ui="cardTableUI"
          @scroll.passive="updatePinnedDivider"
        >
          <template #empty>
            <UEmpty icon="i-lucide-radio" :title="attentionOnly ? 'No wireless zones need attention' : 'No wireless zones'" variant="naked" size="sm" />
          </template>
          <template #zone-cell="{ row: { original: z } }">
            <span class="font-medium text-highlighted">{{ z.name || `Zone ${z.zone}` }}</span>
            <span v-if="z.name" class="text-muted"> · {{ z.zone }}</span>
            <span v-if="z.radio?.type_name" class="block text-xs text-muted">{{ z.radio.type_name }}</span>
            <UBadge v-if="z.radio?.tamper" class="mt-1" color="error" variant="subtle" size="sm" label="Tamper" />
          </template>
          <template #mode-cell="{ row: { original: z } }">
            {{ deviceMode(z.device_mode) }}
          </template>
          <template #message-cell="{ row: { original: z } }">
            <span :class="z.radio?.over_an_hour ? 'text-warning' : ''">{{ lastMessage(z) }}</span>
          </template>
          <template #supervision-cell="{ row: { original: z } }">
            <UBadge :color="z.supervision_fault ? 'error' : 'success'" variant="subtle" :label="z.supervision_fault ? 'Fault' : 'OK'" />
          </template>
          <template #battery-cell="{ row: { original: z } }">
            <UBadge :color="lowBattery(z) ? 'warning' : 'success'" variant="subtle" :label="lowBattery(z) ? 'Low' : 'OK'" />
          </template>
          <template #signal-cell="{ row: { original: z } }">
            <UTooltip v-if="z.signal !== null" :text="signalTitle(z)" :disabled="!signalTitle(z)">
              <span class="inline-flex items-center gap-1.5 whitespace-nowrap" :class="z.signal < WEAK_SIGNAL ? 'text-warning' : ''">
                <span class="inline-flex items-end gap-px" aria-hidden="true">
                  <span
                    v-for="b in 4"
                    :key="b"
                    class="w-1 rounded-sm"
                    :class="b <= bars(z.signal) ? 'bg-current' : 'bg-accented'"
                    :style="{ height: `${3 + b * 3}px` }"
                  />
                </span>
                {{ z.signal }}%<template v-if="z.radio?.repeaters">
                  <span class="text-muted"> · via {{ z.radio.repeaters }}</span>
                </template>
              </span>
            </UTooltip>
            <span v-else class="text-muted">—</span>
          </template>
        </UTable>
        <p class="text-xs text-muted">
          "Last message" is the last time the device sent the panel anything, check-ins included, as the panel counts it (to 15 seconds); when each zone last saw something is under Zone activity. Signal is the weakest link into the receiver on the keypad's own 0–100 scale (point at it for each hop). Supervision comes from the panel's event log; battery is low if the log says so or the device's status says so<template v-if="!wireless.archive">
            (the log as the service last saw it; with its archive it would survive restarts)
          </template>.
        </p>
        <p v-if="wireless.live_error" class="text-xs text-warning">
          Couldn't read the devices' live state: {{ wireless.live_error }}
        </p>
        <UCollapsible v-if="wireless.devices.length">
          <UButton
            color="neutral" variant="ghost" size="sm" class="group -ms-2"
            trailing-icon="i-lucide-chevron-down" :ui="{ trailingIcon: 'transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none' }"
            label="Learned devices and reports"
          />
          <template #content>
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
            <p class="text-xs text-muted">
              For installers: what the receiver's report means isn't known yet.
            </p>
          </template>
        </UCollapsible>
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
        <UTable
          tabindex="0" role="region" aria-label="Zone activity"
          :data="attentionOnly ? zones.zones.filter(z => quiet(z.last_active) || zoneNow(z).color !== 'success') : zones.zones"
          :columns="zoneColumns" :column-pinning="{ left: ['zone'] }" :ui="cardTableUI"
          @scroll.passive="updatePinnedDivider"
        >
          <template #empty>
            <UEmpty icon="i-lucide-scan-eye" :title="attentionOnly ? 'No zones need attention' : 'No zone activity reported'" variant="naked" size="sm" />
          </template>
          <template #zone-cell="{ row: { original: z } }">
            <span class="font-medium text-highlighted">{{ z.name || `Zone ${z.zone}` }}</span>
            <span v-if="z.name" class="text-muted"> · {{ z.zone }}</span>
            <span class="block text-xs text-muted">{{ z.type_name }}{{ z.wireless ? ' · wireless' : '' }}</span>
          </template>
          <template #now-cell="{ row: { original: z } }">
            <UBadge :color="zoneNow(z).color" variant="subtle" :label="zoneNow(z).label" />
          </template>
          <template #activations-cell="{ row: { original: z } }">
            {{ z.activations ?? '—' }}
          </template>
          <template #active-cell="{ row: { original: z } }">
            <span :class="quiet(z.last_active) ? 'text-warning' : ''">
              {{ lastActive(z) }}
              <UTooltip v-if="quiet(z.last_active)" :text="`Not active for over ${QUIET_DAYS} days: check the detector`">
                <UIcon name="i-lucide-triangle-alert" class="size-3.5 align-[-2px]" />
              </UTooltip>
            </span>
          </template>
          <template #alarm-cell="{ row: { original: z } }">
            <span class="text-muted">{{ z.last_alarm ? `${z.last_alarm.name}, ${formatTime(z.last_alarm.panel_time)}` : '—' }}</span>
          </template>
        </UTable>
        <p class="text-xs text-muted">
          <template v-if="zones.counting">
            Counted by the alarm service from the panel's live zone events, for {{ countingFor }}{{ zones.persisted ? '' : ' (since it last started)' }}. A zone not active for over {{ QUIET_DAYS }} days is marked: a detector that never sees anything may be dead.
          </template>
          <template v-else>
            The alarm service isn't counting activations.
          </template>
          The panel's own activation counts (the keypad's View Act. Counts) aren't read yet.
        </p>
      </div>
    </UCard>

    <OutputsCard id="Outputs" tabindex="-1" class="scroll-mt-4" />
  </PagePanel>
</template>
