<script setup lang="ts">
import type { Clock } from '~/utils/types'

// The panel's clock and how far it's drifted from the alarm service's. "Set" is always there
// when the service allows it (gateway.clock); over a minute out, a warning offers it too. The
// service sets the clock to its own time (never the browser's), and only while every area is
// disarmed.

defineProps<{ settings?: boolean }>()
const { api } = useApi()
const toast = useToast()
const { data: clock, error: readError, current, loading, refetch, put } = usePanelRead('clock')
const error = computed(() => readError.value
  ? explainError(readError.value)
  : null)
const confirming = ref(false)
const setting = ref(false)
const showingDetails = ref(false)
const setError = ref<string | null>(null)

async function load() {
  if (!setting.value)
    await refetch()
}
watch(error, (problem) => {
  if (problem)
    showingDetails.value = false
})

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(load, 5 * 60_000)
})
onBeforeUnmount(() => clearInterval(timer))

defineExpose({ load })
const off = computed(() => !!clock.value && Math.abs(clock.value.drift_seconds) > 60)

const live = useLivePanel()
const disarmNotice = useDisarmNotice()
const canSet = computed(() => clock.value?.settable && live.value && !disarmNotice.value && current.value && !setting.value)
function confirmSet() {
  if (!canSet.value)
    return
  setError.value = null
  confirming.value = true
}
async function setNow() {
  if (!canSet.value)
    return
  setting.value = true
  setError.value = null
  try {
    const c = await api<Clock>('clock', { method: 'POST', body: {} })
    put(c) // a read that went out before must not replace it
    confirming.value = false
    toast.add({
      title: 'Panel clock set',
      description: `Previously ${formatDrift(c.drift_before_seconds ?? 0)}. Now ${formatDrift(c.drift_seconds)}.`,
      color: 'success',
      icon: 'i-lucide-check',
    })
  }
  catch (err) {
    setError.value = explainError(err)
  }
  finally {
    setting.value = false
  }
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span v-if="settings" class="inline-flex items-center gap-2 font-medium text-highlighted"><UIcon name="i-lucide-clock" class="size-4" />Panel clock</span>
      <span v-else class="text-muted">Clock</span>
      <div v-if="clock" class="ms-auto flex flex-wrap items-center justify-end gap-1 tabular-nums">
        <UPopover v-model:open="showingDetails" :content="{ align: 'end', collisionPadding: 12 }">
          <UButton
            size="sm" color="neutral" variant="ghost" trailing-icon="i-lucide-chevron-down"
            class="group -my-0.5 gap-1 px-1 text-sm font-normal" :class="{ '-me-1': !clock.settable || off || error }"
            :ui="{ trailingIcon: 'size-3 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none' }"
          >
            <span class="sr-only">Panel clock details</span>
            <UIcon v-if="loading" name="i-lucide-refresh-cw" class="size-3 motion-safe:animate-spin" aria-label="Checking the clock" />
            {{ settings ? formatTime(clock.panel_time, { date: true }) : clock.panel_time.slice(11, 16) }}
            <span :class="off ? 'text-warning' : 'text-muted'">· {{ formatDrift(clock.drift_seconds) }}</span>
          </UButton>
          <template #content>
            <div class="w-76 max-w-[calc(100vw-2rem)] space-y-3 p-3 text-sm wrap-anywhere">
              <p class="font-medium text-highlighted">
                Last clock reading
              </p>
              <dl class="space-y-2 tabular-nums">
                <div>
                  <dt class="text-xs text-muted">
                    Panel
                  </dt>
                  <dd>{{ formatTime(clock.panel_time, { seconds: true }) }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Alarm service · {{ clock.time_zone }}
                  </dt>
                  <dd>{{ formatTime(clock.server_time, { seconds: true }) }}</dd>
                </div>
              </dl>
              <p v-if="live && clock.settable && disarmNotice" class="text-xs text-muted">
                The clock can be set when all areas are disarmed.
              </p>
              <UButton v-if="!error" :loading="loading" size="sm" variant="outline" color="neutral" icon="i-lucide-refresh-cw" label="Read clock again" @click="load" />
            </div>
          </template>
        </UPopover>
        <UButton
          v-if="clock.settable && !off && !error"
          size="xs" color="neutral" variant="ghost" icon="i-lucide-clock"
          class="-me-2" label="Set" aria-label="Set the panel's clock to now"
          :disabled="!canSet" @click="confirmSet"
        />
      </div>
      <UBadge v-else-if="error" color="neutral" variant="subtle" label="Unavailable" />
      <USkeleton v-else class="h-5 w-28" />
    </div>
    <UAlert
      v-if="error" color="warning" variant="subtle" icon="i-lucide-clock-alert"
      :title="clock ? 'Couldn\'t refresh the panel clock' : 'Couldn\'t read the panel clock'"
      :description="clock ? `${error} Showing the last reading.` : error"
      :actions="[{ label: 'Read clock again', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading, onClick: load }]"
    />
    <UAlert
      v-else-if="clock && off"
      color="warning" variant="subtle" icon="i-lucide-clock-alert"
      :title="`The panel's clock is ${formatDrift(clock.drift_seconds)}`"
      :description="clock.settable
        ? 'Event logs use the panel clock. Check the time before relying on the timestamps.'
        : 'Setting the clock from the dashboard is off. At a keypad, enter your code, press Menu and open the date and time menu.'"
      :actions="clock.settable ? [{ label: 'Set to now', color: 'neutral', variant: 'outline', icon: 'i-lucide-clock', disabled: !canSet, onClick: confirmSet }] : []"
    />

    <UModal
      v-model:open="confirming" title="Set the panel's clock?" :dismissible="!setting" :close="!setting"
      :description="`This sets the panel to the alarm service’s current time (${clock?.time_zone ?? ''}).`"
    >
      <template #body>
        <div class="space-y-3 text-sm">
          <p>It can only be set while every area is disarmed. The panel notes the change in its event log.</p>
          <UAlert v-if="!live || !current" color="warning" variant="subtle" :icon="live ? 'i-lucide-hourglass' : 'i-lucide-unplug'" title="Waiting for a current panel reading" :description="error ?? undefined" />
          <UAlert v-else-if="disarmNotice" color="warning" variant="subtle" icon="i-lucide-lock" :title="disarmNotice" />
          <UAlert v-else-if="setError" color="error" variant="subtle" icon="i-lucide-circle-x" :description="setError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :disabled="setting" @click="confirming = false" />
          <UButton color="primary" icon="i-lucide-clock" label="Set to now" :disabled="!canSet" :loading="setting" @click="setNow" />
        </div>
      </template>
    </UModal>
  </div>
</template>
