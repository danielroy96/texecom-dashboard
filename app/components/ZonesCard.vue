<script setup lang="ts">
// The zones in use and what each sees right now. When the service allows it (gateway.control),
// zones with the Omittable attribute can be omitted and reinstated while their area is unset,
// with a panel user's code, as at a keypad.

const { info, state } = usePanel()
const { omittable, load, setOmitted, explain } = useOmit()
const toast = useToast()

const control = computed(() => !!info.value?.controls?.control)
watch(control, (on) => {
  if (on)
    void load()
}, { immediate: true })

const zones = computed(() => Object.entries(state.value?.zones ?? {}).map(([n, z]) => ({
  n: Number(n),
  ...z,
})))
type Zone = (typeof zones.value)[number]

function zoneBadge(z: Zone) {
  if (z.condition === 'tamper' || z.condition === 'short')
    return { label: 'Tamper', color: 'error' as const }
  if (z.fault || z.masked || z.failed_test)
    return { label: 'Fault', color: 'warning' as const }
  if (z.bypassed)
    return { label: 'Omitted', color: 'neutral' as const }
  if (z.active) {
    return {
      label: z.type_name?.startsWith('Entry')
        ? 'Open'
        : 'Movement',
      color: 'warning' as const,
    }
  }
  return {
    label: z.type_name?.startsWith('Entry')
      ? 'Closed'
      : 'Clear',
    color: 'success' as const,
  }
}

/** Whether every area the zone is in is unset. */
function unset(z: Zone) {
  return Object.entries(state.value?.areas ?? {})
    .filter(([n]) => z.areas & (1 << (Number(n) - 1)))
    .every(([, a]) => a.state === 'disarmed')
}
function canOmit(z: Zone) {
  return control.value && !!omittable.value?.has(z.n) && unset(z)
}

// ------------------------------------------------------------------ the code

const target = ref<{ n: number, name: string, omit: boolean } | null>(null)
const code = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
const lockout = useCodeLockout()

function start(z: Zone) {
  target.value = {
    n: z.n,
    name: z.name || `Zone ${z.n}`,
    omit: !z.bypassed,
  }
  code.value = ''
  error.value = null
}

async function submit() {
  const t = target.value
  if (!t || !/^\d{4,6}$/.test(code.value))
    return
  busy.value = true
  error.value = null
  try {
    const res = await setOmitted(t.n, t.omit, code.value)
    target.value = null
    toast.add({
      title: `${t.name} ${t.omit ? 'omitted' : 'reinstated'}`,
      description: `With ${res.user}'s code.`,
      color: 'success',
      icon: t.omit ? 'i-lucide-eye-off' : 'i-lucide-eye',
    })
  }
  catch (err) {
    lockout.note(err)
    error.value = explain(err)
  }
  finally {
    code.value = ''
    busy.value = false
  }
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between">
        <h2 class="font-semibold text-highlighted">
          Zones in use
        </h2>
        <UButton to="/settings/zones" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Settings" />
      </div>
    </template>
    <div class="grid gap-2 sm:grid-cols-2">
      <div v-for="z in zones" :key="z.n" class="flex items-center justify-between gap-2 rounded-md bg-elevated/50 px-3 py-2">
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium" :title="z.name || `Zone ${z.n}`">
            {{ z.name || `Zone ${z.n}` }}
          </p>
          <p class="truncate text-xs text-muted">
            Zone {{ z.n }} · {{ z.type_name }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <UTooltip v-if="canOmit(z)" :text="z.bypassed ? 'Reinstate' : 'Omit'">
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              square
              :icon="z.bypassed ? 'i-lucide-eye' : 'i-lucide-eye-off'"
              :aria-label="`${z.bypassed ? 'Reinstate' : 'Omit'} ${z.name || `zone ${z.n}`}`"
              @click="start(z)"
            />
          </UTooltip>
          <UBadge :color="zoneBadge(z).color" variant="subtle" :label="zoneBadge(z).label" />
        </div>
      </div>
    </div>

    <UModal
      :open="target !== null"
      :title="target ? `${target.omit ? 'Omit' : 'Reinstate'} ${target.name}` : ''"
      :description="target?.omit
        ? 'Enter a user\'s code, as at a keypad. The zone is left out when its area is next set, until it\'s unset again (unless the panel is set to keep omits).'
        : 'Enter a user\'s code, as at a keypad. The zone takes part in arming again.'"
      @update:open="v => { if (!v) target = null }"
    >
      <template #body>
        <form class="space-y-3" @submit.prevent="submit">
          <CodeInput v-model="code" autofocus />
          <UAlert
            v-if="error"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="error"
          />
          <p class="text-xs text-muted">
            The alarm service checks the code against the panel's users, then types it on the panel's own keypad and waits for the panel to show the change. It never sends the code anywhere else.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="target = null" />
          <UButton
            color="primary"
            :icon="target?.omit ? 'i-lucide-eye-off' : 'i-lucide-eye'"
            :label="target?.omit ? 'Omit' : 'Reinstate'"
            :loading="busy"
            :disabled="code.length < 4 || lockout.left.value > 0"
            @click="submit"
          />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
