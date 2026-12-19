<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Alerts, LogEntry } from '~/utils/types'

// What the keypad shows under SYSTEM ALERTS: alarms since the last reset, faults and tampers,
// areas waiting for a reset, a failed arm. Shown only when there's something, with what each
// means and what to do. Reset is offered when the service allows it (gateway.reset) and the
// area is disarmed.

const { api } = useApi()
const { state, recent } = usePanel()
const toast = useToast()
const alerts = ref<Alerts | null>(null)
const error = ref<string | null>(null)

async function load() {
  try {
    alerts.value = await api<Alerts>('alerts')
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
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
// Look again shortly after the panel reports an area change or logs something.
watch(() => recent.value[0], (ev) => {
  if (ev && (ev.type === 'area' || ev.type === 'log')) {
    clearTimeout(soon)
    soon = setTimeout(load, 1500)
  }
})

const zoneName = (n: number) => state.value?.zones[n]?.name || `Zone ${n}`
const areaName = (n: number) => `Area ${areaLetter(n)}`
const when = (e: LogEntry) => formatTime(e.panel_time)

function alarmText(e: LogEntry) {
  return ZONE_EVENTS.has(e.code)
    ? `${zoneName(e.parameter)} (${e.name})`
    : e.name
}

const inAlarm = computed(() => alerts.value?.areas.filter(a => a.alarm) ?? [])
const needReset = computed(() => alerts.value?.areas.filter(a => a.reset_required && !a.alarm) ?? [])
const conditions = computed(() => alerts.value?.conditions ?? state.value?.conditions)
// The panel's own system flags (faults, service due...) that the conditions don't already show.
const systemFlags = computed(() => systemAlerts(alerts.value?.system, conditions.value))
const anything = computed(() => !!alerts.value && (
  inAlarm.value.length || needReset.value.length || alerts.value.alarms.length || alerts.value.arm_failed
  || conditions.value?.faults.length || conditions.value?.tampers.length || systemFlags.value.length
))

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
const BELL = { error: 'text-error', warning: 'text-warning', info: 'text-muted' }

const alarmColumns: TableColumn<LogEntry>[] = [
  {
    id: 'zone',
    header: 'Zone',
    cell: ({ row }) => alarmText(row.original),
  },
  {
    id: 'when',
    header: 'When',
    cell: ({ row }) => when(row.original),
    meta: {
      class: { th: 'w-0', td: 'whitespace-nowrap text-muted tabular-nums' },
    },
  },
]

// ------------------------------------------------------------------------------- reset

const confirming = ref<number | null>(null)
const resetting = ref(false)
const resetError = ref<string | null>(null)

const live = useLivePanel()
async function reset() {
  if (!live.value)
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
          <UIcon name="i-lucide-bell-ring" class="size-5" :class="BELL[severity]" />
          System alerts
        </h2>
        <UTooltip text="Read again">
          <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-refresh-cw" aria-label="Read again" @click="load" />
        </UTooltip>
      </div>
    </template>
    <div class="space-y-3">
      <UAlert
        v-for="a in inAlarm"
        :key="`alarm${a.area}`"
        color="error"
        variant="subtle"
        icon="i-lucide-siren"
        :title="`${areaName(a.area)} is in alarm`"
        :description="a.resettable && alerts!.reset
          ? 'Find what set it off, then reset it here or with a code at a keypad.'
          : 'Disarm it with a code to silence the bells. Then find what set it off before resetting.'"
        :actions="a.resettable && alerts!.reset
          ? [{ label: 'Reset', icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => { confirming = a.area; resetError = null } }]
          : undefined"
      />

      <div v-if="alerts!.alarms.length" class="rounded-md bg-elevated/50 px-3 py-2">
        <p class="text-sm font-medium text-highlighted">
          Alarms since the last reset<span v-if="alerts!.last_reset" class="font-normal text-muted"> ({{ formatTime(alerts!.last_reset) }})</span>
        </p>
        <UTable
          :data="alerts!.alarms"
          :columns="alarmColumns"
          class="-mx-3 mt-1"
          :ui="{ th: 'px-3 py-1.5', td: 'px-3 py-1.5 text-default' }"
        />
      </div>
      <p v-else-if="alerts!.alarms_error && (inAlarm.length || needReset.length)" class="text-sm text-muted">
        {{ alerts!.alarms_error_code === 'udl_busy'
          ? 'Which zones caused it can\'t be read just now: the panel ignores reads for about a minute after a keypad is used. Checking again shortly.'
          : `Couldn't read which zones caused it: ${alerts!.alarms_error}` }}
      </p>

      <div v-for="a in needReset" :key="`reset${a.area}`" class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 px-3 py-2">
        <div class="min-w-0">
          <p class="text-sm font-medium text-highlighted">
            {{ areaName(a.area) }} needs an engineer reset
          </p>
          <p class="text-sm text-muted">
            After this alarm the panel won't arm the area again until an engineer code, or the anti-code if allowed, is entered at a keypad. The app doesn't reset it: the panel would let it, but that would skip the engineer reset.
          </p>
        </div>
      </div>

      <UAlert
        v-if="alerts!.arm_failed"
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-x"
        title="The last attempt to arm failed"
        :description="`${alerts!.arm_failed.name}, ${when(alerts!.arm_failed)}. Usually a door or detector was still open when the exit time ran out: check the zones, then arm again.`"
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
      :open="confirming !== null"
      :title="`Reset ${confirming ? areaName(confirming) : ''}?`"
      description="This clears the alarm memory, as a reset at the keypad would, so the area can be armed again."
      @update:open="v => { if (!v) confirming = null }"
    >
      <template #body>
        <div class="space-y-3 text-sm">
          <p>Make sure you know what set the alarm off first: the list above, or the event log.</p>
          <UAlert v-if="resetError" color="error" variant="subtle" icon="i-lucide-circle-x" :description="resetError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = null" />
          <UButton color="primary" icon="i-lucide-rotate-ccw" label="Reset" :disabled="!live" :loading="resetting" @click="reset" />
        </div>
      </template>
    </UModal>
  </UCard>
  <UAlert
    v-else-if="error && !alerts"
    color="neutral"
    variant="subtle"
    icon="i-lucide-bell-off"
    title="Couldn't check for system alerts"
    :description="error"
  />
</template>
