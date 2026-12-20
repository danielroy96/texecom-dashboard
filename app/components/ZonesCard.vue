<script setup lang="ts">
// The zones in use and what each sees right now. When the service allows it (gateway.control),
// zones with the Omittable attribute can be omitted and reinstated while their area is disarmed,
// with a panel user's code, as at a keypad.

const { info, state, schema } = usePanel()
const settings = computed(() => schema.value?.resources.find(r => r.key === 'zones'))
const { omittable, load, setOmitted, explain } = useOmit()
const toast = useToast()

const live = useLivePanel()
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

/** Whether every area the zone is in is disarmed. */
function disarmed(z: Zone) {
  return Object.entries(state.value?.areas ?? {})
    .filter(([n]) => z.areas & (1 << (Number(n) - 1)))
    .every(([, a]) => a.state === 'disarmed')
}
function canOmit(z: Zone) {
  return live.value && control.value && !!omittable.value?.has(z.n) && disarmed(z)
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
  if (!live.value || !t || !/^\d{4,6}$/.test(code.value))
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
  <UCard :ui="{ header: 'py-3.5', body: 'p-4 sm:p-4' }">
    <template #header>
      <div class="flex items-center justify-between">
        <h2 class="font-semibold text-highlighted">
          Zones in use
        </h2>
        <UButton v-if="settings" to="/settings/zones" class="-me-2" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Settings" />
      </div>
    </template>
    <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2">
      <div v-for="z in zones" :id="`zone-${z.n}`" :key="z.n" tabindex="-1" class="flex scroll-m-4 items-center justify-between gap-2 rounded-md bg-elevated/50 px-3 py-2">
        <div class="min-w-0 flex-1">
          <ULink
            v-if="settings"
            :to="zoneSettings(z.n)"
            :aria-label="`Settings for ${itemTitle(settings, z.n, { name: z.name })}`"
            class="block text-sm font-medium wrap-anywhere text-primary hover:underline"
          >
            {{ z.name || `Zone ${z.n}` }}
          </ULink>
          <p v-else class="text-sm font-medium wrap-anywhere">
            {{ z.name || `Zone ${z.n}` }}
          </p>
          <p class="text-xs wrap-anywhere text-muted">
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
          <UBadge :color="zoneLiveBadge(z).color" variant="subtle" :label="zoneLiveBadge(z).label" />
        </div>
      </div>
    </div>

    <UModal
      :open="target !== null"
      :title="target ? `${target.omit ? 'Omit' : 'Reinstate'} ${target.name}` : ''"
      :description="target?.omit
        ? 'Enter a user\'s code, as at a keypad. The zone is left out when its area is next armed, until it\'s disarmed again (unless the panel is set to keep omits).'
        : 'Enter a user\'s code, as at a keypad. The zone takes part in arming again.'"
      @update:open="v => { if (!v) target = null }"
    >
      <template #body>
        <form class="space-y-3" @submit.prevent="submit">
          <UFormField label="User code" hint="4 to 6 digits">
            <CodeInput v-model="code" autofocus />
          </UFormField>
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
            :disabled="!live || code.length < 4 || lockout.left.value > 0"
            @click="submit"
          />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
