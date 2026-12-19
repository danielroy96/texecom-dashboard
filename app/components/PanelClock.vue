<script setup lang="ts">
import type { Clock } from '~/utils/types'

// The panel's clock and how far it's drifted from the alarm service's. "Set" is always there
// when the service allows it (gateway.clock); over a minute out, a warning offers it too. The
// service sets the clock to its own time (never the browser's), and only while every area is
// disarmed.

const { api } = useApi()
const toast = useToast()
const clock = ref<Clock | null>(null)
const error = ref<string | null>(null)
const confirming = ref(false)
const setting = ref(false)
const setError = ref<string | null>(null)

async function load() {
  try {
    clock.value = await api<Clock>('clock')
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
  }
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  timer = setInterval(load, 5 * 60_000)
})
onBeforeUnmount(() => clearInterval(timer))

const off = computed(() => !!clock.value && Math.abs(clock.value.drift_seconds) > 60)

const live = useLivePanel()
async function setNow() {
  if (!live.value)
    return
  setting.value = true
  setError.value = null
  try {
    const c = await api<Clock>('clock', { method: 'POST', body: {} })
    clock.value = c
    confirming.value = false
    toast.add({
      title: 'Panel clock set',
      description: `It was ${formatDrift(c.drift_before_seconds ?? 0)}; now ${formatDrift(c.drift_seconds)}.`,
      color: 'success',
      icon: 'i-lucide-check',
    })
  }
  catch (err) {
    setError.value = (err as Error).message
  }
  finally {
    setting.value = false
  }
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span class="text-muted">Clock</span>
      <span v-if="clock" class="ms-auto flex flex-wrap items-center justify-end gap-1 whitespace-nowrap tabular-nums">
        <UTooltip :text="`Panel ${formatTime(clock.panel_time, { seconds: true })}, alarm service ${formatTime(clock.server_time, { seconds: true })} (${clock.time_zone})`">
          <span>{{ clock.panel_time.slice(11, 16) }} · <span :class="off ? 'text-warning' : 'text-muted'">{{ formatDrift(clock.drift_seconds) }}</span></span>
        </UTooltip>
        <UButton
          v-if="clock.settable && !off"
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-clock"
          class="-me-2"
          label="Set"
          aria-label="Set the panel's clock to now"
          @click="confirming = true; setError = null"
        />
      </span>
      <UTooltip v-else-if="error" :text="error">
        <span class="text-muted">Couldn't read</span>
      </UTooltip>
      <span v-else class="text-muted">…</span>
    </div>
    <UAlert
      v-if="off"
      color="warning"
      variant="subtle"
      icon="i-lucide-clock-alert"
      :title="`The panel's clock is ${formatDrift(clock!.drift_seconds)}`"
      :description="clock!.settable
        ? 'Event times in the logs are only as good as this clock.'
        : 'Setting it from this app is turned off in the alarm service\'s settings. At a keypad: code, Menu, then the date and time menu.'"
      :actions="clock!.settable ? [{ label: 'Set to now', color: 'neutral', variant: 'outline', icon: 'i-lucide-clock', onClick: () => { confirming = true; setError = null } }] : []"
    />

    <UModal v-model:open="confirming" title="Set the panel's clock?" :description="`To the alarm service's time (${clock?.time_zone ?? ''}), to the second.`">
      <template #body>
        <div class="space-y-3 text-sm">
          <p>It can only be set while every area is disarmed. The panel notes the change in its event log.</p>
          <UAlert v-if="setError" color="error" variant="subtle" icon="i-lucide-circle-x" :description="setError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = false" />
          <UButton color="primary" icon="i-lucide-clock" label="Set to now" :disabled="!live" :loading="setting" @click="setNow" />
        </div>
      </template>
    </UModal>
  </div>
</template>
