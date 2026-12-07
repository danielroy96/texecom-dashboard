<script setup lang="ts">
import type { Outputs } from '~/utils/types'

// The panel's outputs and which are on, as Wintex's "Zones & Outputs" status shows them. The
// alarm service reads the panel's own output locations when it connects, then follows the
// panel's output messages, live from the event stream. "Not reported" is a location it has
// neither read nor heard about.

const { api } = useApi()
const { state } = usePanel()

const data = ref<Outputs | null>(null)
const error = ref<string | null>(null)
const showAll = ref(false)

async function load() {
  try {
    data.value = await api<Outputs>('outputs')
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
  }
}
onMounted(load)

/** The newest state of a location: the event stream's, else what the page loaded. */
function location(n: number) {
  return state.value?.outputs?.find(l => l.location === n) ?? data.value?.locations.find(l => l.location === n) ?? null
}

const rows = computed(() => (data.value?.outputs ?? [])
  .map((o) => {
    const loc = o.location === null
      ? null
      : location(o.location)
    return {
      ...o,
      on: loc && o.bit !== null
        ? !!(loc.state & (1 << o.bit))
        : null,
      at: loc?.at ?? null,
    }
  })
  // Outputs set to "Not used" say nothing, unless they've been seen on.
  .filter(o => showAll.value || o.group !== 0 || o.on))

/** Locations that aren't any configured output's (custom outputs, network devices). */
const others = computed(() => {
  const covered = new Set((data.value?.outputs ?? []).map(o => o.location).filter(l => l !== null))
  const all = new Map<number, { location: number, name: string, state: number, at: string }>()
  for (const l of [
    ...(data.value?.locations ?? []),
    ...(state.value?.outputs ?? []),
  ])
    all.set(l.location, l)
  return [
    ...all.values(),
  ]
    .filter(l => !covered.has(l.location))
    .sort((a, b) => a.location - b.location)
})

function bitsOn(s: number) {
  const on = [0, 1, 2, 3, 4, 5, 6, 7].filter(b => s & (1 << b)).map(b => b + 1)
  return on.length
    ? `${on.join(', ')} on`
    : 'all off'
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="flex items-center gap-2 font-semibold text-highlighted">
          <UIcon name="i-lucide-toggle-right" class="size-5 text-muted" />
          Outputs
        </h2>
        <USwitch v-model="showAll" size="sm" label="Show unused" />
      </div>
    </template>
    <UAlert v-if="error" color="warning" variant="subtle" icon="i-lucide-circle-alert" :description="error" class="mb-3" />
    <div v-if="data" class="space-y-3">
      <UAlert
        v-if="data.config_error"
        color="neutral"
        variant="subtle"
        icon="i-lucide-info"
        :description="data.config_error.code === 'udl_busy' ? 'The panel isn\'t letting us read the output settings just now, so their types are missing. They come back by themselves.' : data.config_error.error"
      />
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-3 font-medium">
                Output
              </th>
              <th class="py-1 pr-3 font-medium">
                Type
              </th>
              <th class="py-1 pr-3 font-medium">
                Now
              </th>
              <th class="py-1 font-medium">
                Changed
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="o in rows" :key="o.number">
              <td class="py-1.5 pr-3 font-medium whitespace-nowrap">
                {{ o.name }}
              </td>
              <td class="py-1.5 pr-3 text-muted">
                {{ o.function ?? '—' }}
              </td>
              <td class="py-1.5 pr-3">
                <UBadge
                  v-if="o.on !== null"
                  :color="o.on ? 'warning' : 'neutral'"
                  variant="subtle"
                  :label="o.on ? 'On' : 'Off'"
                />
                <span v-else class="text-xs text-muted" :title="o.location === null ? 'Where this output\'s state comes from isn\'t known yet' : 'The panel hasn\'t reported it since the alarm service started'">
                  {{ o.location === null ? 'Not mapped' : 'Not reported' }}
                </span>
              </td>
              <td class="py-1.5 whitespace-nowrap text-muted">
                {{ o.at ? ago(o.at) : '—' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="others.length" class="text-sm">
        <p class="text-xs font-medium text-muted">
          Also reported
        </p>
        <ul class="mt-1 space-y-0.5">
          <li v-for="l in others" :key="l.location" class="flex justify-between gap-2">
            <span>{{ l.name }}</span>
            <span class="text-muted tabular-nums">{{ bitsOn(l.state) }} · {{ ago(l.at) }}</span>
          </li>
        </ul>
      </div>
      <p class="text-xs text-muted">
        The alarm service reads the outputs when it connects to the panel, and the panel reports each change. Which bit is which output is inferred, not yet checked against the panel. Switching PC Control outputs from here isn't built yet.
      </p>
    </div>
  </UCard>
</template>
