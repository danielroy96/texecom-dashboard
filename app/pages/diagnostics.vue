<script setup lang="ts">
import type { DeviceDiagnostics, DiagError, WirelessDiagnostics, ZonesDiagnostics } from '~/utils/types'

// What the keypad's engineer utilities and Wintex's diagnostics show, as far as the alarm
// service can read it: the panel's power, the devices on its network, the wireless devices, how
// often each zone has been active, and which outputs are on. Where the panel keeps live device
// status and wireless signal isn't mapped yet; this says so rather than guessing, and shows what's
// known instead.

const { api } = useApi()
const { state, schema, recent } = usePanel()

const devices = ref<DeviceDiagnostics | null>(null)
const wireless = ref<WirelessDiagnostics | null>(null)
const zones = ref<ZonesDiagnostics | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const [d, w, z] = await Promise.all([
      api<DeviceDiagnostics>('diagnostics/devices'),
      api<WirelessDiagnostics>('diagnostics/wireless'),
      api<ZonesDiagnostics>('diagnostics/zones'),
    ])
    devices.value = d
    wireless.value = w
    zones.value = z
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}

let timer: ReturnType<typeof setInterval> | undefined
let soon: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  void load()
  timer = setInterval(load, 60_000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(soon)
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

const knownKeypads = computed(() => devices.value?.keypads.filter(k => k.known) ?? [])
const otherKeypads = computed(() => devices.value?.keypads.filter(k => !k.known) ?? [])

/** A zone that hasn't been active in this long is worth a look (a dead detector, or a flat battery). */
const QUIET_DAYS = 14

function quiet(lastActive: string | null) {
  if (!zones.value?.counting || !zones.value.since)
    return false
  const since = lastActive ?? zones.value.since
  return Date.now() - new Date(since).getTime() > QUIET_DAYS * 86_400_000
}

const countingFor = computed(() => zones.value?.since
  ? ago(zones.value.since).replace(' ago', '')
  : '')
</script>

<template>
  <div class="space-y-4">
    <PageHeader
      title="Diagnostics"
      icon="i-lucide-activity"
      description="The panel's power, the devices on its network, the wireless devices and how often each zone is active. Live status for each device and wireless signal levels aren't read yet: where the panel keeps them is still being mapped."
    >
      <template #actions>
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load" />
      </template>
    </PageHeader>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the diagnostics" :description="error" />
    <UAlert
      v-else-if="configError"
      color="warning"
      variant="subtle"
      icon="i-lucide-hourglass"
      title="Some of the panel's settings couldn't be read"
      :description="configError.code === 'udl_busy'
        ? 'The panel ignores reads for about a minute after someone uses a keypad. Device settings will show when it answers; check again shortly.'
        : configError.error"
    />

    <div class="grid gap-4 lg:grid-cols-3">
      <UCard>
        <template #header>
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-plug-zap" class="size-5 text-muted" />
            Power
          </h2>
        </template>
        <div v-if="!power" class="text-sm text-muted">
          No reading yet.
        </div>
        <dl v-else class="space-y-2 text-sm">
          <div class="flex justify-between">
            <dt class="text-muted">
              Mains
            </dt>
            <dd><UBadge :color="mains === false ? 'error' : 'success'" variant="subtle" :label="mains === false ? 'Off: on battery' : mains === null ? 'Unknown' : 'On'" /></dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Panel supply
            </dt><dd class="tabular-nums">
              {{ power.panel_voltage.toFixed(2) }} V
            </dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Panel current
            </dt><dd class="tabular-nums">
              {{ power.panel_current_ma }} mA
            </dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Battery
            </dt><dd class="tabular-nums">
              {{ power.battery_voltage.toFixed(2) }} V
            </dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">
              Battery charging
            </dt><dd class="tabular-nums">
              {{ power.battery_current_ma }} mA
            </dd>
          </div>
        </dl>
        <template v-if="devices?.power" #footer>
          <p class="text-xs text-muted">
            Read {{ ago(devices.power.read_at) }}, every minute. Currents come in 9 mA steps. Raw reply <span class="font-mono">{{ devices.power.raw.match(/../g)?.join(' ') }}</span>.
          </p>
        </template>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="flex items-center gap-2 font-semibold text-highlighted">
              <UIcon name="i-lucide-network" class="size-5 text-muted" />
              Network devices
            </h2>
            <UBadge v-if="devices && !devices.status_mapped" color="neutral" variant="outline" label="Live status not mapped yet" />
          </div>
        </template>
        <div v-if="devices" class="space-y-3">
          <div class="grid gap-2 sm:grid-cols-2">
            <div v-for="k in knownKeypads" :key="`k${k.number}`" class="rounded-md bg-elevated/50 px-3 py-2">
              <p class="text-sm font-medium text-highlighted">
                Keypad {{ k.number }}<span v-if="k.name" class="font-normal text-muted"> · {{ k.name }}</span>
              </p>
              <p class="text-xs text-muted">
                Areas {{ areaList(k.areas) }} · volume {{ k.volume }}{{ k.screen ? ' · screen on the overview' : '' }}
              </p>
            </div>
            <div v-for="e in devices.expanders" :key="`e${e.number}`" class="rounded-md bg-elevated/50 px-3 py-2">
              <p class="text-sm font-medium text-highlighted">
                Expander {{ e.number }}<span v-if="e.name" class="font-normal text-muted"> · {{ e.name }}</span>
              </p>
              <p class="text-xs text-muted">
                Areas {{ areaList(e.areas) }} · volume {{ e.volume }}
              </p>
            </div>
          </div>
          <p v-if="otherKeypads.length" class="text-xs text-muted">
            Keypads {{ otherKeypads.map(k => k.number).join(', ') }} have settings, but whether they're fitted isn't known: the panel's own list of devices on its network isn't mapped yet. The same goes for the expanders.
          </p>
          <div>
            <p class="text-sm font-medium text-highlighted">
              Recent tampers and trouble
            </p>
            <p v-if="!devices.archive" class="text-sm text-muted">
              Needs the service's log archive (data_dir).
            </p>
            <p v-else-if="!devices.events?.length" class="text-sm text-muted">
              None in the event log.
            </p>
            <ul v-else class="mt-1 space-y-0.5 text-sm">
              <li v-for="e in devices.events" :key="e.id" class="flex justify-between gap-2">
                <span>{{ e.name }} <span class="text-muted">· device {{ e.parameter }}</span></span>
                <span class="shrink-0 text-xs text-muted tabular-nums">{{ e.panel_time.slice(0, 16) }}</span>
              </li>
            </ul>
          </div>
        </div>
      </UCard>
    </div>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-radio" class="size-5 text-muted" />
            Wireless
          </h2>
          <div class="flex gap-2">
            <UBadge v-if="wireless?.jamming" color="error" variant="subtle" icon="i-lucide-radio-tower" label="Radio jamming" />
            <UBadge v-if="wireless && !wireless.signal_mapped" color="neutral" variant="outline" label="Signal not mapped yet" />
          </div>
        </div>
      </template>
      <div v-if="wireless" class="space-y-3">
        <p v-if="!wireless.zones.length" class="text-sm text-muted">
          No wireless zones.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr>
                <th class="py-1 pr-3 font-medium">
                  Zone
                </th>
                <th class="py-1 pr-3 font-medium">
                  Mode
                </th>
                <th class="py-1 pr-3 font-medium">
                  Last heard
                </th>
                <th class="py-1 pr-3 font-medium">
                  Supervision
                </th>
                <th class="py-1 pr-3 font-medium">
                  Battery
                </th>
                <th class="py-1 font-medium">
                  Signal
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="z in wireless.zones" :key="z.zone">
                <td class="py-1.5 pr-3">
                  <span class="font-medium">{{ z.name || `Zone ${z.zone}` }}</span>
                  <span class="text-muted"> · {{ z.zone }}</span>
                </td>
                <td class="py-1.5 pr-3 text-muted">
                  {{ deviceMode(z.device_mode) }}
                </td>
                <td class="py-1.5 pr-3 whitespace-nowrap" :class="quiet(z.last_active) ? 'text-warning' : ''">
                  {{ z.last_active ? ago(z.last_active) : zones?.counting ? `Not since ${countingFor} ago` : '—' }}
                </td>
                <td class="py-1.5 pr-3">
                  <UBadge :color="z.supervision_fault ? 'error' : 'success'" variant="subtle" :label="z.supervision_fault ? 'Fault' : 'OK'" />
                </td>
                <td class="py-1.5 pr-3">
                  <UBadge :color="z.low_battery ? 'warning' : 'success'" variant="subtle" :label="z.low_battery ? 'Low' : 'OK'" />
                </td>
                <td class="py-1.5 text-muted">
                  —
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-xs text-muted">
          "Last heard" counts the device's detections as the alarm service sees them, not its check-ins. Supervision and battery come from the panel's event log<template v-if="!wireless.archive">
            (as the service last saw them; with its archive they'd survive restarts)
          </template>.
        </p>
        <details v-if="wireless.devices.length" class="text-xs text-muted">
          <summary class="cursor-pointer">
            Learned devices, with their raw diagnostic bytes (for mapping)
          </summary>
          <ul class="mt-2 space-y-0.5 font-mono">
            <li v-for="d in wireless.devices" :key="d.number">
              {{ String(d.number).padStart(2, ' ') }} · {{ d.device_id }}<template v-if="d.raw">
                · {{ d.raw_address?.toString(16) }}: {{ d.raw.match(/../g)?.join(' ') }}
              </template>
            </li>
          </ul>
        </details>
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="flex items-center gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-scan-eye" class="size-5 text-muted" />
            Zone activity
          </h2>
          <UButton to="/walk-test" color="neutral" variant="ghost" size="sm" icon="i-lucide-footprints" label="Walk test" />
        </div>
      </template>
      <div v-if="zones" class="space-y-3">
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr>
                <th class="py-1 pr-3 font-medium">
                  Zone
                </th>
                <th class="py-1 pr-3 font-medium">
                  Now
                </th>
                <th class="py-1 pr-3 text-right font-medium">
                  Activations
                </th>
                <th class="py-1 pr-3 font-medium">
                  Last active
                </th>
                <th class="py-1 font-medium">
                  Last alarm
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="z in zones.zones" :key="z.zone">
                <td class="py-1.5 pr-3">
                  <span class="font-medium">{{ z.name || `Zone ${z.zone}` }}</span>
                  <span class="text-muted"> · {{ z.zone }} · {{ z.type_name }}{{ z.wireless ? ' · wireless' : '' }}</span>
                </td>
                <td class="py-1.5 pr-3">
                  <UBadge
                    :color="z.condition === 'tamper' || z.condition === 'short' ? 'error' : z.active ? 'warning' : 'success'"
                    variant="subtle"
                    :label="z.condition === 'tamper' || z.condition === 'short' ? 'Tamper' : z.active ? 'Active' : 'Clear'"
                  />
                </td>
                <td class="py-1.5 pr-3 text-right tabular-nums">
                  {{ z.activations ?? '—' }}
                </td>
                <td class="py-1.5 pr-3 whitespace-nowrap" :class="quiet(z.last_active) ? 'text-warning' : ''">
                  {{ z.last_active ? ago(z.last_active) : zones.counting ? 'Not yet' : '—' }}
                  <UIcon v-if="quiet(z.last_active)" name="i-lucide-triangle-alert" class="size-3.5 align-[-2px]" :title="`Not active for over ${QUIET_DAYS} days: check the detector`" />
                </td>
                <td class="py-1.5 whitespace-nowrap text-muted">
                  {{ z.last_alarm ? `${z.last_alarm.name}, ${z.last_alarm.panel_time.slice(0, 16)}` : '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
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

    <OutputsCard />
  </div>
</template>
