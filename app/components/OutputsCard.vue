<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Outputs } from '~/utils/types'

// The panel's outputs and which are on, as Wintex's "Zones & Outputs" status shows them. The
// alarm service reads the panel's own output locations when it connects, then follows the
// panel's output messages, live from the event stream. "Not reported" is a location it has
// neither read nor heard about. PC control outputs are bits the panel keeps for software (and its
// keypad menu and SMS) to switch; an output set to a PC control type follows its bit. With
// gateway.control on, each has a switch here. So do the control timers, which turn on and off
// on their schedule; switching one changes it until its next scheduled change. Timers that arm or
// disarm an area aren't switched from here.

const { api } = useApi()
const { state } = usePanel()

const toast = useToast()
const data = ref<Outputs | null>(null)
const switching = ref<number | null>(null)
const error = ref<string | null>(null)
const showAll = ref(false)
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    data.value = await api<Outputs>('outputs')
    error.value = null
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}
onMounted(load)

// A switch already triggers its own read. Avoid competing responses.
defineExpose({
  loading,
  refresh() {
    if (switching.value === null && !loading.value)
      return load()
  },
})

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

/** PC outputs worth showing: named, followed by an output, or on (all of them with "Show unused"). */
const pcOutputs = computed(() => (data.value?.pc_outputs ?? [])
  .filter(p => showAll.value || p.text || p.outputs.length || p.on))

const outputName = (n: number) => data.value?.outputs.find(o => o.number === n)?.name ?? `Output ${n}`

const areaLetters = (list: number[]) => list.map(a => String.fromCharCode(64 + a)).join(', ')

/** What a timer drives, in words. */
function timerDrives(t: Outputs['control_timers'][number]) {
  const parts: string[] = []
  if (t.outputs.length)
    parts.push(`drives ${t.outputs.map(outputName).join(', ')}`)
  if (t.arms.length)
    parts.push(`arms area ${areaLetters(t.arms)}`)
  if (t.disarms.length)
    parts.push(`disarms area ${areaLetters(t.disarms)}`)
  if (t.locks_out.length)
    parts.push(`locks out ${t.locks_out.map(u => u.name || `user ${u.number}`).join(', ')} while on`)
  const s = parts.join('; ') || 'Drives nothing'
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const live = useLivePanel()
async function setTimer(n: number, on: boolean) {
  if (!live.value)
    return
  switching.value = 100 + n
  try {
    await api(`timers/${n}`, {
      method: 'POST',
      body: { on },
    })
    await load()
  }
  catch (err) {
    toast.add({
      color: 'error',
      icon: 'i-lucide-circle-alert',
      title: `Couldn't switch control timer ${n}`,
      description: explainError(err, {
        time_arming: 'This timer arms or disarms an area. Switch it at a keypad.',
        not_confirmed: 'The panel took the write, but didn\'t show the timer changed.',
      }),
    })
    await load()
  }
  finally {
    switching.value = null
  }
}

async function setPC(n: number, on: boolean) {
  if (!live.value)
    return
  switching.value = n
  try {
    await api(`outputs/pc/${n}`, {
      method: 'POST',
      body: { on },
    })
    await load()
  }
  catch (err) {
    toast.add({
      color: 'error',
      icon: 'i-lucide-circle-alert',
      title: `Couldn't switch PC output ${n}`,
      description: explainError(err, {
        not_confirmed: 'The panel took the request, but didn\'t show the output changed.',
      }),
    })
    await load()
  }
  finally {
    switching.value = null
  }
}

/** Which of a location's outputs are on, for the "Also reported" table. */
function outputsOn(s: number) {
  const on = bitsOn(s, 8)
  return on.length
    ? on.join(', ')
    : 'None'
}

type Row = (typeof rows.value)[number]

// Grouped by bank, as on the Outputs settings page: Panel outputs, Digi outputs...
const bankOf = (o: Row) => o.name.replace(/\s*\d+$/, '')
const grouping = ['bank']
const { groupingOptions, expandedOptions, bankTableBody } = outputBankOptions<Row>()

const columns: TableColumn<Row>[] = [
  { id: 'bank', accessorFn: bankOf, header: 'Bank' },
  {
    accessorKey: 'name',
    header: 'Output',
    meta: {
      class: { td: 'font-medium text-highlighted @lg/table:whitespace-nowrap' },
      colspan: {
        td: ({ row }) => row.getIsGrouped()
          ? String(row.getVisibleCells().length)
          : '1',
      },
    },
  },
  {
    id: 'function',
    header: 'Type',
    meta: {
      class: { th: '@max-lg/table:hidden', td: '@max-lg/table:hidden' },
    },
  },
  { id: 'now', header: 'Now' },
  { id: 'at', header: 'Changed' },
]

type PCOutput = Outputs['pc_outputs'][number]
const pcColumns: TableColumn<PCOutput>[] = [
  { id: 'name', header: 'Name' },
  { id: 'drives', header: 'What it drives' },
  {
    id: 'now',
    header: 'Now',
    meta: {
      class: { th: 'text-right', td: 'text-right' },
    },
  },
]

type Timer = Outputs['control_timers'][number]
const timerColumns: TableColumn<Timer>[] = [
  { id: 'timer', header: 'Timer' },
  { id: 'drives', header: 'What it does' },
  {
    id: 'now',
    header: 'Now',
    meta: {
      class: { th: 'text-right', td: 'text-right' },
    },
  },
]

type Other = (typeof others.value)[number]
const otherColumns: TableColumn<Other>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    meta: {
      class: { td: '@xs/table:whitespace-nowrap' },
    },
  },
  {
    id: 'on',
    header: 'Outputs on',
    meta: {
      class: { td: 'tabular-nums' },
    },
  },
  { id: 'at', header: 'Changed' },
]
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
    <UAlert
      v-if="error" color="warning" variant="subtle" icon="i-lucide-circle-alert" :description="error" class="mb-3"
      :title="data ? 'Showing the last output settings' : 'Output readings unavailable'"
    />
    <div v-if="!data && !error" class="space-y-2">
      <USkeleton v-for="n in 4" :key="n" class="h-8" />
    </div>
    <div v-else-if="data" class="space-y-3">
      <UAlert
        v-if="data.config_error"
        color="neutral"
        variant="subtle"
        icon="i-lucide-info"
        :description="data.config_error.code === 'udl_busy' ? 'The panel isn\'t letting us read the output settings just now, so their types are missing. They come back by themselves.' : data.config_error.error"
      />
      <UTable
        :expanded="true"
        tabindex="0" role="region" aria-label="Outputs"
        :data="rows"
        :columns="columns"
        :grouping="grouping"
        :grouping-options="groupingOptions"
        :expanded-options="expandedOptions"
        :ui="{ ...cardTableUI, tbody: [bankTableBody, '[&>tr[data-expanded=true]>td:not(:first-child)]:hidden'] }"
      >
        <template #empty>
          <UEmpty
            icon="i-lucide-toggle-right" variant="naked" size="sm"
            :title="data.outputs.length ? 'All outputs are unused' : 'No outputs reported'"
            :actions="data.outputs.length ? [{ label: 'Show unused', color: 'neutral', variant: 'outline', onClick: () => { showAll = true } }] : undefined"
          />
        </template>
        <template #name-cell="{ row }">
          <span v-if="row.getIsGrouped()" class="text-xs font-semibold uppercase tracking-wide text-muted">{{ row.getValue('bank') }}s</span>
          <template v-else>
            {{ row.original.name }}
            <span v-if="row.original.function" class="block text-xs font-normal text-muted @lg/table:hidden">{{ row.original.function }}</span>
          </template>
        </template>
        <template #function-cell="{ row }">
          <span v-if="!row.getIsGrouped()" class="text-muted">{{ row.original.function ?? '—' }}</span>
        </template>
        <template #now-cell="{ row }">
          <template v-if="!row.getIsGrouped()">
            <UBadge
              v-if="row.original.on !== null"
              :color="row.original.on ? 'primary' : 'neutral'"
              variant="subtle"
              :label="row.original.on ? 'On' : 'Off'"
            />
            <UTooltip v-else :text="row.original.location === null ? 'Where the panel keeps this output\'s state hasn\'t been worked out yet' : 'The panel hasn\'t reported it since the alarm service started'">
              <span class="text-xs text-muted">{{ row.original.location === null ? 'Not known yet' : 'Not reported' }}</span>
            </UTooltip>
          </template>
        </template>
        <template #at-cell="{ row }">
          <span v-if="!row.getIsGrouped()" class="whitespace-nowrap text-muted">
            <RelativeTime v-if="row.original.at" :at="row.original.at" />
            <template v-else>—</template>
          </span>
        </template>
      </UTable>
      <div v-if="data.pc_outputs.length" class="space-y-1 pt-2">
        <h3 class="text-sm font-medium text-highlighted">
          PC control outputs
        </h3>
        <p v-if="data.pc_error" class="text-xs text-muted">
          Couldn't read them: {{ data.pc_error.error }}
        </p>
        <UTable
          v-else-if="pcOutputs.length"
          tabindex="0" role="region" aria-label="PC control outputs"
          :data="pcOutputs"
          :columns="pcColumns" :ui="cardTableUI"
        >
          <template #name-cell="{ row: { original: p } }">
            {{ p.text || p.name }}<span v-if="p.text" class="text-muted"> · PC output {{ p.number }}</span>
          </template>
          <template #drives-cell="{ row: { original: p } }">
            <span class="text-muted">{{ p.outputs.length ? p.outputs.map(outputName).join(', ') : 'No output set to follow it' }}</span>
          </template>
          <template #now-cell="{ row: { original: p } }">
            <USwitch
              v-if="data.pc_control && p.on !== null"
              :model-value="p.on"
              :loading="switching === p.number"
              :disabled="!live || loading || switching !== null"
              :aria-label="`PC output ${p.number}`"
              class="justify-end"
              @update:model-value="v => setPC(p.number, v)"
            />
            <UBadge v-else-if="p.on !== null" :color="p.on ? 'primary' : 'neutral'" variant="subtle" :label="p.on ? 'On' : 'Off'" />
            <span v-else class="text-muted">—</span>
          </template>
        </UTable>
        <p v-else class="text-xs text-muted">
          No PC control outputs are named, in use or on. Select “Show unused” to see all {{ data.pc_outputs.length }}.
        </p>
      </div>
      <div v-if="data.control_timers?.length || data.timers_error" class="space-y-1 pt-2">
        <h3 class="text-sm font-medium text-highlighted">
          Control timers
        </h3>
        <p v-if="data.timers_error && !data.control_timers.length" class="text-xs text-muted">
          Couldn't read them: {{ data.timers_error.error }}
        </p>
        <UTable
          v-else
          tabindex="0" role="region" aria-label="Control timers"
          :data="data.control_timers"
          :columns="timerColumns" :ui="cardTableUI"
        >
          <template #timer-cell="{ row: { original: t } }">
            <span class="whitespace-nowrap">Control timer {{ t.number }}</span>
          </template>
          <template #drives-cell="{ row: { original: t } }">
            <span class="text-muted">{{ timerDrives(t) }}</span>
          </template>
          <template #now-cell="{ row: { original: t } }">
            <USwitch
              v-if="data.pc_control && !t.arms.length && !t.disarms.length && !data.timers_error"
              :model-value="t.on"
              :loading="switching === 100 + t.number"
              :disabled="!live || loading || switching !== null"
              :aria-label="`Control timer ${t.number}`"
              class="justify-end"
              @update:model-value="v => setTimer(t.number, v)"
            />
            <UBadge v-else :color="t.on ? 'primary' : 'neutral'" variant="subtle" :label="t.on ? 'On' : 'Off'" />
          </template>
        </UTable>
      </div>
      <div v-if="others.length" class="space-y-1 pt-2">
        <h3 class="text-sm font-medium text-highlighted">
          Also reported
        </h3>
        <UTable
          tabindex="0" role="region" aria-label="Other output locations"
          :data="others"
          :columns="otherColumns" :ui="cardTableUI"
        >
          <template #on-cell="{ row: { original: l } }">
            <span class="text-muted">{{ outputsOn(l.state) }}</span>
          </template>
          <template #at-cell="{ row: { original: l } }">
            <RelativeTime :at="l.at" class="whitespace-nowrap text-muted" />
          </template>
        </UTable>
      </div>
      <p class="text-xs text-muted">
        The alarm service reads the outputs when it connects to the panel, and the panel reports each change.<template v-if="!data.bits_mapped">
          Which output is which is worked out from the panel's memory and hasn't been checked on this panel yet.
        </template>
        PC control outputs and control timers can be switched here only when the alarm service allows control from the app; to drive something with one, set an output's type to PC control or Control timer. A switched timer still changes at its next scheduled time.
      </p>
    </div>
  </UCard>
</template>
