<script setup lang="ts">
import type { Alerts, LogEntry } from '~/utils/types'

// What the keypad shows under SYSTEM ALERTS: alarms since the last reset, faults and tampers,
// areas waiting for a reset, a failed arm. Shown only when there's something, with what each
// means and what to do. Reset is offered when the service allows it (gateway.reset) and the
// area is unset.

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
const when = (e: LogEntry) => e.panel_time.slice(0, 16)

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

// ------------------------------------------------------------------------------- reset

const confirming = ref<number | null>(null)
const resetting = ref(false)
const resetError = ref<string | null>(null)

async function reset() {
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
    resetError.value = explainError(err, {
      refused: 'The panel refused. This area needs an engineer reset or an anti-code (Area options decide which); the keypad will say which when you try there.',
    })
  }
  finally {
    resetting.value = false
  }
}
</script>

<template>
  <UCard v-if="anything" :ui="{ root: 'ring-error/40' }">
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <h2 class="flex items-center gap-2 font-semibold text-highlighted">
          <UIcon name="i-lucide-bell-ring" class="size-5 text-error" />
          System alerts
        </h2>
        <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-refresh-cw" aria-label="Check again" @click="load" />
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
        description="Unset it with a code to silence the bells. Then find what set it off before resetting."
      />

      <div v-if="alerts!.alarms.length" class="rounded-md bg-elevated/50 px-3 py-2">
        <p class="text-sm font-medium text-highlighted">
          Alarms since the last reset<span v-if="alerts!.last_reset" class="font-normal text-muted"> ({{ alerts!.last_reset.slice(0, 16) }})</span>
        </p>
        <ul class="mt-1 space-y-0.5 text-sm">
          <li v-for="(e, i) in alerts!.alarms" :key="i" class="flex justify-between gap-2">
            <span>{{ alarmText(e) }}</span>
            <span class="shrink-0 text-xs text-muted tabular-nums">{{ when(e) }}</span>
          </li>
        </ul>
      </div>
      <p v-else-if="alerts!.alarms_error && (inAlarm.length || needReset.length)" class="text-sm text-muted">
        {{ alerts!.alarms_error_code === 'udl_busy'
          ? 'Which zones caused it can\'t be read just now: the panel ignores reads for about a minute after a keypad is used. Checking again shortly.'
          : `Couldn't read which zones caused it: ${alerts!.alarms_error}` }}
      </p>

      <div v-for="a in needReset" :key="`reset${a.area}`" class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 px-3 py-2">
        <div class="min-w-0">
          <p class="text-sm font-medium text-highlighted">
            {{ areaName(a.area) }} needs a reset
          </p>
          <p class="text-sm text-muted">
            After an alarm the panel won't set this area again until it's reset.
            <template v-if="!alerts!.reset">
              Resetting from this app is turned off in the alarm service's settings, so use a keypad.
            </template>
            <template v-else-if="!a.resettable">
              Unset it first.
            </template>
          </p>
        </div>
        <UButton
          v-if="alerts!.reset && a.resettable"
          color="warning"
          variant="subtle"
          icon="i-lucide-rotate-ccw"
          label="Reset"
          @click="confirming = a.area; resetError = null"
        />
      </div>

      <UAlert
        v-if="alerts!.arm_failed"
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-x"
        title="The last attempt to set failed"
        :description="`${alerts!.arm_failed.name}, ${when(alerts!.arm_failed)}. Usually a door or detector was still open when the exit time ran out: check the zones, then set again.`"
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
      description="This clears the alarm memory, as a reset at the keypad would, so the area can be set again."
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
          <UButton color="warning" icon="i-lucide-rotate-ccw" label="Reset" :loading="resetting" @click="reset" />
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
