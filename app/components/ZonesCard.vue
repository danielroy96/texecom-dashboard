<script setup lang="ts">
// The zones in use and what each sees right now. When the service allows it (gateway.control),
// zones with the Omittable attribute can be omitted and reinstated while their area is disarmed,
// with a panel user's code, as at a keypad.

const { info, state, schema } = usePanel()
const settings = computed(() => schema.value?.resources.find(r => r.key === 'zones'))
const { omittable, error, isLoading, stale, checking, readAgain, setOmitted, explain } = useOmit()
const toast = useToast()

const live = useLivePanel()
const control = computed(() => !!info.value?.controls?.control)

const zones = computed(() => Object.entries(state.value?.zones ?? {}).map(([n, z]) => ({
  n: Number(n),
  ...z,
})))
type Zone = (typeof zones.value)[number]

/** Whether every area the zone is in is disarmed. */
function disarmed(z: Zone) {
  const assigned = bitsOn(z.areas)
  return assigned.length > 0 && assigned.every(n => state.value?.areas[n]?.state === 'disarmed')
}
function canOmit(z: Zone) {
  return live.value && control.value && omittable.value.has(z.n) && disarmed(z)
}

// ------------------------------------------------------------------ the code

const target = ref<{ n: number, name: string, omit: boolean } | null>(null)
const unavailable = computed(() => {
  const t = target.value
  if (!t)
    return undefined
  if (error.value || isLoading.value || stale.value || checking.value)
    return 'Waiting for current zone settings. Check which zones can be omitted before trying again.'
  const zone = zones.value.find(z => z.n === t.n)
  if (!zone || !canOmit(zone) || !!zone.bypassed === t.omit)
    return 'Zone status or permissions have changed. Check the zone again.'
  return undefined
})

function start(z: Zone) {
  target.value = {
    n: z.n,
    name: z.name || `Zone ${z.n}`,
    omit: !z.bypassed,
  }
}

async function submit(code: string) {
  const t = target.value
  if (!t || unavailable.value)
    return
  const res = await setOmitted(t.n, t.omit, code)
  toast.add({
    title: `${t.name} ${t.omit ? 'omitted' : 'reinstated'}`,
    description: `With ${res.user}'s code.`,
    color: 'success',
    icon: t.omit ? 'i-lucide-circle-minus' : 'i-lucide-circle-plus',
  })
}
</script>

<template>
  <UCard :ui="{ header: 'py-3.5', body: 'p-4 sm:p-4' }">
    <template #header>
      <div class="flex items-center justify-between">
        <CardTitle :icon="viewFor('zones').icon">
          Zones in use
        </CardTitle>
        <UButton v-if="settings" to="/settings/zones" class="-me-2" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Settings" />
      </div>
    </template>
    <UEmpty
      v-if="!zones.length" variant="naked" size="sm" :icon="viewFor('zones').icon"
      :title="live ? 'No zones in use' : 'Waiting for zone status'"
    />
    <div v-else class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2">
      <div v-for="z in zones" :id="`zone-${z.n}`" :key="z.n" tabindex="-1" class="jump-target flex scroll-mx-4 scroll-mb-4 items-center justify-between gap-2 rounded-md bg-elevated/50 px-3 py-2">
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
              :icon="z.bypassed ? 'i-lucide-circle-plus' : 'i-lucide-circle-minus'"
              :aria-label="`${z.bypassed ? 'Reinstate' : 'Omit'} ${z.name || `zone ${z.n}`}`"
              @click="start(z)"
            />
          </UTooltip>
          <UBadge :color="zoneLiveBadge(z).color" variant="subtle" :label="zoneLiveBadge(z).label" />
        </div>
      </div>
    </div>

    <UAlert
      v-if="control && (error || (stale && !checking))" class="mt-3" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      title="Couldn’t confirm which zones can be omitted" :description="error ? explainError(error) : 'The last zone settings may be out of date.'"
    >
      <template #actions>
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="isLoading" @click="readAgain" />
      </template>
    </UAlert>
    <p v-else-if="control && checking" role="status" class="mt-3 text-xs text-muted">
      Checking which zones can be omitted…
    </p>
    <CodePrompt
      :open="target !== null"
      :title="target ? `${target.omit ? 'Omit' : 'Reinstate'} ${target.name}` : ''"
      :description="target?.omit
        ? 'This zone will be omitted when you next arm the area. Disarming reinstates it unless the panel is set to keep omits.'
        : 'This zone will be included again when you arm its area.'"
      :label="target?.omit ? 'Omit' : 'Reinstate'"
      :icon="target?.omit ? 'i-lucide-circle-minus' : 'i-lucide-circle-plus'"
      :unavailable="unavailable" :send="submit" :explain="explain"
      @close="target = null"
    />
  </UCard>
</template>
