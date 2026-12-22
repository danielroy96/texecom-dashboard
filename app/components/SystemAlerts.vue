<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { LogEntry } from '~/utils/types'

// What the keypad shows under SYSTEM ALERTS: alarms since the last reset, faults and tampers,
// areas waiting for a reset, a failed arm. Shown only when there's something, with what each
// means and what to do. Reset is offered when the service allows it (gateway.reset) and the
// area is disarmed.

const { api } = useApi()
const { state, recent } = usePanel()
const toast = useToast()
const { data: alerts, error: readError, current, loading, refetch } = usePanelRead('alerts')
const error = computed(() => readError.value
  ? explainError(readError.value)
  : null)
const load = () => refetch()

let timer: ReturnType<typeof setInterval> | undefined
let soon: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  timer = setInterval(load, 60_000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(soon)
})
// A reset requirement can change without an arm or disarm event.
function readSoon() {
  clearTimeout(soon)
  soon = setTimeout(load, 1500)
}
watch(() => Object.values(state.value?.areas ?? {}).map(a => a.reset_required).join(), readSoon)
watch(() => recent.value[0], (ev) => {
  if (ev && (ev.type === 'area' || ev.type === 'log'))
    readSoon()
})

const areaName = useAreaName()
const when = (e: LogEntry) => formatTime(e.panel_time)
function alarmZone(e: LogEntry) {
  const name = state.value?.zones[e.parameter]?.name
  return name
    ? `Zone ${e.parameter} · ${name}`
    : `Zone ${e.parameter}`
}

const inAlarm = computed(() => alerts.value?.areas.filter(a => a.alarm) ?? [])
const needReset = computed(() => alerts.value?.areas.filter(a => a.reset_required && !a.alarm) ?? [])
const conditions = computed(() => state.value?.conditions ?? alerts.value?.conditions)
// The panel's own system flags (faults, service due...) that the conditions don't already show.
const systemFlags = computed(() => systemAlerts(alerts.value?.system, conditions.value))
const anything = computed(() => error.value || inAlarm.value.length || needReset.value.length
  || alerts.value?.alarms.length || alerts.value?.arm_failed || conditions.value?.faults.length
  || conditions.value?.tampers.length || systemFlags.value.length)
// Flag 1 is the panel's own Mains Power Off. It can precede the next power sample.
const mainsOff = computed(() => alerts.value?.system?.some(f => f.flag === 1) || conditions.value?.faults.includes('AC Fail'))
defineExpose({ anything, mainsOff })

// The card's border and bell follow the most serious alert in it: red for alarms and tampers,
// yellow for faults and what's waiting on someone, plain when it only holds notices (service due).
const severity = computed<'error' | 'warning' | 'info'>(() => {
  if (inAlarm.value.length || alerts.value?.alarms.length || conditions.value?.tampers.length)
    return 'error'
  if (needReset.value.length || alerts.value?.arm_failed || conditions.value?.faults.length
    || systemFlags.value.some(f => f.kind === 'fault')) {
    return 'warning'
  }
  return 'info'
})
const RING = { error: 'ring-error/40', warning: 'ring-warning/40', info: '' }
const ICON = { error: 'text-error', warning: 'text-warning', info: 'text-muted' }

const alarmColumns: TableColumn<LogEntry>[] = [
  { id: 'event', header: 'Event' },
  {
    id: 'when',
    header: 'Panel time',
    cell: ({ row }) => when(row.original),
    meta: {
      class: { th: 'w-0 @max-md/table:hidden', td: 'whitespace-nowrap text-muted tabular-nums @max-md/table:hidden' },
    },
  },
]

// ------------------------------------------------------------------------------- reset

const confirming = ref<number | null>(null)
const resetting = ref(false)
const resetError = ref<string | null>(null)

const live = useLivePanel()
const resetAvailable = computed(() => live.value && current.value && !resetting.value && alerts.value?.reset)
const canReset = computed(() => resetAvailable.value && inAlarm.value.some(a => a.area === confirming.value && a.resettable))

watch(inAlarm, (areas) => {
  if (!areas.some(a => a.area === confirming.value && a.resettable))
    confirming.value = null
})
async function reset() {
  if (!canReset.value)
    return
  const area = confirming.value
  if (area === null)
    return
  resetting.value = true
  resetError.value = null
  try {
    await api(`areas/${area}/reset`, { method: 'POST', body: {} })
    confirming.value = null
    toast.add({ title: `${areaName(area)} reset`, color: 'success', icon: 'i-lucide-check' })
    await load()
  }
  catch (err) {
    resetError.value = explainError(err)
  }
  finally {
    resetting.value = false
  }
}
</script>

<template>
  <UCard v-if="anything" :ui="{ root: RING[severity] }">
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <h2 class="flex items-center gap-2 font-semibold text-highlighted">
          <UIcon name="i-lucide-triangle-alert" class="size-5" :class="ICON[severity]" />
          System alerts
        </h2>
        <UTooltip text="Read system alerts again">
          <UButton color="neutral" variant="ghost" size="sm" square :loading="loading" icon="i-lucide-refresh-cw" aria-label="Read system alerts again" @click="load" />
        </UTooltip>
      </div>
    </template>
    <div class="space-y-3">
      <UAlert
        v-if="error" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
        :title="alerts ? 'Couldn\'t refresh system alerts' : 'Couldn\'t check for system alerts'"
        :description="alerts ? `${error} Previous readings may be out of date.` : error"
      />
      <UAlert
        v-for="a in inAlarm"
        :key="`alarm${a.area}`"
        color="error"
        variant="subtle"
        icon="i-lucide-siren"
        :title="`${areaName(a.area)} is in alarm`"
        :description="!a.resettable
          ? 'Disarm with a code to silence the bells. Check what caused the alarm before resetting.'
          : alerts?.reset
            ? 'Check what caused the alarm, then reset it here or with a code at a keypad.'
            : 'Check what caused the alarm, then reset it with a code at a keypad.'"
        :actions="a.resettable && alerts?.reset
          ? [{ label: 'Reset', icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', disabled: !resetAvailable, onClick: () => { confirming = a.area; resetError = null } }]
          : undefined"
      />

      <UAlert
        v-for="a in needReset" :key="`reset${a.area}`"
        color="warning" variant="subtle" icon="i-lucide-key-round"
        :title="`${areaName(a.area)} needs an engineer reset`"
        description="Before this area can arm again, enter an engineer code or an authorised anti-code at a keypad."
      />

      <div v-if="alerts?.alarms.length">
        <h3 class="text-sm font-medium text-highlighted">
          Alarms since the last reset
        </h3>
        <p v-if="alerts.last_reset" class="mt-1 text-xs text-muted">
          Last reset · {{ formatTime(alerts.last_reset) }}
        </p>
        <UTable
          tabindex="0" role="region" aria-label="Alarms since the last reset"
          :data="alerts.alarms" :columns="alarmColumns" class="mt-1"
          :ui="{ ...cardTableUI, thead: '@max-md/table:sr-only' }"
        >
          <template #event-cell="{ row: { original: event } }">
            <span class="block font-medium wrap-anywhere text-highlighted">{{ event.name }}</span>
            <span v-if="ZONE_EVENTS.has(event.code)" class="block wrap-anywhere">{{ alarmZone(event) }}</span>
            <span class="block text-xs tabular-nums @md/table:hidden">
              <span class="sr-only">Panel time</span>{{ when(event) }}
            </span>
          </template>
        </UTable>
      </div>
      <p v-else-if="alerts?.alarms_error && (inAlarm.length || needReset.length)" class="text-sm wrap-anywhere text-muted">
        {{ alerts.alarms_error_code === 'udl_busy'
          ? 'The panel pauses reads for about a minute after keypad use. Checking again shortly for the zones that caused the alarm.'
          : `Couldn't read which zones caused the alarm. ${alerts.alarms_error}` }}
      </p>

      <UAlert
        v-if="alerts?.arm_failed"
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-x"
        title="The last attempt to arm failed"
        :description="`${alerts.arm_failed.name}, ${when(alerts.arm_failed)}. Usually a door or detector was still open when the exit time ran out: check the zones, then arm again.`"
      />

      <UAlert
        v-for="t in conditions?.tampers ?? []"
        :key="`t${t}`"
        color="error"
        variant="subtle"
        icon="i-lucide-shield-alert"
        :title="t"
        :description="conditionHelp(t)"
      />
      <UAlert
        v-for="f in conditions?.faults ?? []"
        :key="`f${f}`"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="f"
        :description="conditionHelp(f)"
      />
      <UAlert
        v-for="s in systemFlags"
        :key="`s${s.flag}`"
        :color="s.kind === 'fault' ? 'warning' : 'info'"
        variant="subtle"
        :icon="s.kind === 'fault' ? 'i-lucide-triangle-alert' : 'i-lucide-wrench'"
        :title="s.title"
        :description="s.help"
      />
    </div>

    <UModal
      :open="confirming !== null" :dismissible="!resetting" :close="!resetting"
      :title="`Reset ${confirming ? areaName(confirming) : ''}?`"
      description="This clears the alarm memory, as a reset at the keypad would, so the area can be armed again."
      @update:open="v => { if (!v && !resetting) confirming = null }"
    >
      <template #body>
        <div class="space-y-3 text-sm">
          <p>Check what caused the alarm in System alerts or the event log before resetting.</p>
          <UAlert v-if="!live" color="warning" variant="subtle" icon="i-lucide-unplug" title="Waiting for current panel status" />
          <UAlert
            v-else-if="error" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Check system alerts again before resetting" :description="error"
            :actions="[{ label: 'Read again', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading, onClick: load }]"
          />
          <UAlert v-else-if="resetError" color="error" variant="subtle" icon="i-lucide-circle-x" :description="resetError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :disabled="resetting" @click="confirming = null" />
          <UButton color="primary" icon="i-lucide-rotate-ccw" label="Reset" :disabled="!canReset" :loading="resetting" @click="reset" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
