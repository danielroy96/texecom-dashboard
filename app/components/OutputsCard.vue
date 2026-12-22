<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { DiagError, Outputs } from '~/utils/types'

// The panel's outputs and which are on, as Wintex's "Zones & Outputs" status shows them. The
// alarm service reads the panel's own output locations when it connects, then follows the
// panel's output messages, live from the event stream. "Not reported" is a location it has
// neither read nor heard about. PC control outputs are bits the panel keeps for software (and its
// keypad menu and SMS) to switch; an output set to a PC control type follows its bit. With
// gateway.control on, each has a switch here. So do the control timers, which turn on and off
// on their schedule; switching one changes it until its next scheduled change. Timers that arm or
// disarm an area aren't switched from here.

const { api } = useApi()
const { state, onConfigRead } = usePanel()
// Shared with the control timers' settings page. Nothing switches while it's being read, so never
// from the reading of an earlier visit.
const { data, error: readProblem, isLoading: loading, refetch } = useDiagnosticQuery('outputs')

const toast = useToast()
const switching = ref<number | null>(null)
const error = computed(() => readProblem.value
  ? explainError(readProblem.value)
  : null)
const showAll = ref(false)
const load = () => refetch()

const SHOWN_SETTINGS = new Set([
  'outputs',
  'messages',
  'areas',
  'users',
])
// The service answers with the settings it has, then reads them again behind and says when any
// changed: the outputs' types, their texts, and the areas and users the timers act on. After the
// event stream drops, the app reads everything on screen again itself.
onBeforeUnmount(onConfigRead((resource, changed) => {
  if (SHOWN_SETTINGS.has(resource) && (!changed || changed.length) && switching.value === null)
    void load()
}))

// A switch already triggers its own read. Avoid competing responses.
defineExpose({
  loading,
  refresh() {
    if (switching.value === null && !loading.value)
      return load()
  },
})

const locations = computed(() => latestOutputs(data.value?.locations ?? [], state.value?.outputs ?? []))

function readError(problem: DiagError) {
  return problem.code === 'udl_busy'
    ? 'The panel is busy. Select Read again in a minute.'
    : problem.error
}

const rows = computed(() => (data.value?.outputs ?? [])
  .map((o) => {
    const loc = o.location === null
      ? null
      : locations.value.get(o.location)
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

// Unused outputs have no trigger. The map can include configured destinations
// without a known status bit, and timers assigned only to areas or users.
const configured = computed(() => rows.value.filter(o => o.group && o.function))
const unmapped = computed(() => configured.value.filter(o => o.location === null).length)
const includeUnmapped = ref(false)
const mapped = computed(() => configured.value.filter(o => includeUnmapped.value || o.location !== null))
const hasMap = computed(() => !!configured.value.length || data.value?.control_timers?.some(t => t.arms.length || t.disarms.length || t.locks_out.length))
const view = ref<'map' | 'list'>('map')
const inMap = computed(() => hasMap.value && view.value === 'map')
const views = [
  { value: 'map' as const, label: 'Map', icon: 'i-lucide-waypoints' },
  { value: 'list' as const, label: 'List', icon: 'i-lucide-list' },
]

/** Locations that aren't any configured output's (custom outputs, network devices). */
const others = computed(() => {
  const covered = new Set((data.value?.outputs ?? []).map(o => o.location).filter(l => l !== null))
  return [
    ...locations.value.values(),
  ]
    .filter(l => !covered.has(l.location))
    .sort((a, b) => a.location - b.location)
})

/** PC outputs worth showing: named, followed by an output, or on (all of them with "Show unused"). */
const pcOutputs = computed(() => (data.value?.pc_outputs ?? [])
  .filter(p => showAll.value || p.text || p.outputs.length || p.on))

// Keep the number with the last word when the name wraps on narrow screens.
function numbered(name: string) {
  return name.replace(/ (\d+)$/, '\u00A0$1')
}

type PCOutput = Outputs['pc_outputs'][number]
const outputName = (n: number) => numbered(data.value?.outputs.find(o => o.number === n)?.name ?? `Output ${n}`)

function pcAssignments(output: PCOutput) {
  if (output.outputs.length)
    return output.outputs.map(outputName).join(', ')
  return data.value?.config_error ? 'Assignments unavailable' : 'No outputs assigned'
}

const incomplete = computed(() => !!(data.value?.config_error || data.value?.timers_error))
const live = useLivePanel()
const switchingDisabled = computed(() => !live.value || loading.value || switching.value !== null || !!error.value)

async function setTimer(n: number, on: boolean) {
  if (switchingDisabled.value || incomplete.value)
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
      icon: 'i-lucide-circle-x',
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
  if (switchingDisabled.value || data.value?.config_error)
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
      icon: 'i-lucide-circle-x',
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
  { id: 'at', header: 'Updated' },
]

const assignmentMeta = {
  class: { th: '@max-sm/table:hidden', td: '@max-sm/table:hidden' },
}
const pcColumns: TableColumn<PCOutput>[] = [
  { id: 'name', header: 'Name' },
  { id: 'drives', header: 'What it drives', meta: assignmentMeta },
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
  { id: 'drives', header: 'What it does', meta: assignmentMeta },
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
  { id: 'at', header: 'Updated' },
]
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <CardTitle :icon="viewFor('outputs').icon">
          Outputs
        </CardTitle>
        <div class="flex flex-wrap items-center gap-3">
          <USwitch v-if="!inMap" v-model="showAll" size="sm" label="Show unused" />
          <USwitch v-else-if="unmapped" v-model="includeUnmapped" size="sm" :label="`Show unmapped (${unmapped})`" />
          <UFieldGroup v-if="hasMap" size="sm" role="group" aria-label="Show outputs as">
            <UButton
              v-for="v in views" :key="v.value" :label="v.label" :icon="v.icon" :aria-pressed="view === v.value"
              :color="view === v.value ? 'primary' : 'neutral'" :variant="view === v.value ? 'soft' : 'outline'" @click="view = v.value"
            />
          </UFieldGroup>
        </div>
      </div>
    </template>
    <UAlert
      v-if="error" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="error" class="mb-3"
      :title="data ? 'Showing the last output settings' : 'Output readings unavailable'"
    >
      <template #actions>
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read outputs again" :loading="loading" @click="load" />
      </template>
    </UAlert>
    <div v-if="!data && !error" class="space-y-2">
      <USkeleton v-for="n in 4" :key="n" class="h-8" />
    </div>
    <div v-else-if="data" class="space-y-3">
      <UAlert
        v-if="data.config_error"
        color="warning" variant="subtle" icon="i-lucide-triangle-alert"
        title="Output types and assignments unavailable" :description="readError(data.config_error)"
      />
      <p v-if="!data.bits_mapped" class="text-xs text-muted">
        The link between each output and its status bit hasn’t been verified on this panel.
      </p>
      <OutputMap v-if="inMap" :outputs="mapped" :timers="data.control_timers ?? []" :current="live && !error" class="pb-2" />
      <UTable
        v-else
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
            :icon="viewFor('outputs').icon" variant="naked" size="sm"
            :title="data.outputs.length ? 'All outputs are unused' : 'No outputs reported'"
            :actions="data.outputs.length ? [{ label: 'Show unused', icon: 'i-lucide-eye', color: 'neutral', variant: 'outline', onClick: () => { showAll = true } }] : undefined"
          />
        </template>
        <template #name-cell="{ row }">
          <span v-if="row.getIsGrouped()" class="text-xs font-semibold uppercase tracking-wide text-muted">{{ row.getValue('bank') }}s</span>
          <template v-else>
            {{ numbered(row.original.name) }}
            <span v-if="row.original.function" class="block text-xs font-normal text-muted @lg/table:hidden">{{ row.original.function }}</span>
          </template>
        </template>
        <template #function-cell="{ row }">
          <span v-if="!row.getIsGrouped()" class="text-muted">{{ row.original.function ?? '—' }}</span>
        </template>
        <template #now-header>
          <UPopover :content="{ collisionPadding: 12 }">
            <UButton
              color="neutral" variant="ghost" size="md" label="Now" trailing-icon="i-lucide-info"
              aria-label="Now · About output readings" class="-m-1.5 gap-1 p-1.5 font-semibold text-highlighted"
              :ui="{ trailingIcon: 'size-3.5 text-muted' }"
            />
            <template #content>
              <dl class="w-72 max-w-[calc(100vw-2rem)] space-y-3 p-3 text-sm">
                <div>
                  <dt class="font-medium text-highlighted">
                    Updated
                  </dt>
                  <dd>The last reading or report for the output bank. Several outputs can share a timestamp even if only one changed.</dd>
                </div>
                <div>
                  <dt class="font-medium text-highlighted">
                    Not mapped
                  </dt>
                  <dd>The service doesn’t know where the panel reports this output’s state.</dd>
                </div>
                <div>
                  <dt class="font-medium text-highlighted">
                    Not reported
                  </dt>
                  <dd>The service hasn’t received a reading for this output since it started.</dd>
                </div>
              </dl>
            </template>
          </UPopover>
        </template>
        <template #now-cell="{ row }">
          <template v-if="!row.getIsGrouped()">
            <UBadge
              v-if="row.original.on !== null"
              :color="row.original.on ? 'primary' : 'neutral'"
              variant="subtle"
              :label="row.original.on ? 'On' : 'Off'"
            />
            <span v-else class="text-xs text-muted">{{ row.original.location === null ? 'Not mapped' : 'Not reported' }}</span>
          </template>
        </template>
        <template #at-cell="{ row }">
          <span v-if="!row.getIsGrouped()" class="whitespace-nowrap text-muted">
            <RelativeTime v-if="row.original.at" :at="row.original.at" />
            <template v-else>—</template>
          </span>
        </template>
      </UTable>
      <div v-if="data.pc_outputs.length || data.pc_error" class="space-y-2 pt-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-medium text-highlighted">
            PC control outputs
          </h3>
          <USwitch v-if="inMap && data.pc_outputs.length" v-model="showAll" size="sm" label="Show unused" />
        </div>
        <p v-if="data.pc_control && data.config_error && !data.pc_error" class="text-xs text-muted">
          Read the output assignments again before switching a PC control output.
        </p>
        <UAlert v-if="data.pc_error" title="PC control outputs unavailable" :description="readError(data.pc_error)" color="warning" variant="subtle" icon="i-lucide-triangle-alert" />
        <UTable
          v-else-if="pcOutputs.length"
          tabindex="0" role="region" aria-label="PC control outputs"
          :data="pcOutputs"
          :columns="pcColumns" :ui="cardTableUI"
        >
          <template #name-cell="{ row: { original: p } }">
            <span class="font-medium wrap-anywhere text-highlighted">{{ p.text || numbered(p.name) }}</span>
            <span v-if="p.text" class="block text-xs text-muted">PC output {{ p.number }}</span>
            <span class="block text-xs wrap-anywhere text-muted @sm/table:hidden">{{ pcAssignments(p) }}</span>
          </template>
          <template #drives-cell="{ row: { original: p } }">
            <span class="wrap-anywhere text-muted">{{ pcAssignments(p) }}</span>
          </template>
          <template #now-cell="{ row: { original: p } }">
            <USwitch
              v-if="data.pc_control && p.on !== null"
              :model-value="p.on"
              :loading="switching === p.number"
              :disabled="switchingDisabled || !!data.config_error"
              :aria-label="p.text ? `${p.text} · PC output ${p.number}` : `PC output ${p.number}`"
              class="justify-end"
              @update:model-value="v => setPC(p.number, v)"
            />
            <UBadge v-else-if="p.on !== null" :color="p.on ? 'primary' : 'neutral'" variant="subtle" :label="p.on ? 'On' : 'Off'" />
            <span v-else class="text-muted">—</span>
          </template>
        </UTable>
        <p v-else class="text-xs text-muted">
          {{ data.config_error ? 'Output assignments are unavailable.' : 'No PC control outputs are named, in use or on.' }} Select “Show unused” to see all {{ data.pc_outputs.length }}.
        </p>
      </div>
      <div v-if="data.control_timers?.length || data.timers_error" class="space-y-2 pt-2">
        <h3 class="text-sm font-medium text-highlighted">
          Control timers
        </h3>
        <UAlert
          v-if="data.timers_error" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
          :title="data.control_timers.length ? 'Some timer assignments are unavailable' : 'Control timers unavailable'"
          :description="readError(data.timers_error)"
        />
        <p v-if="data.control_timers.length && data.pc_control" class="text-xs text-muted">
          {{ incomplete ? 'Read the assignments again before switching a timer.' : 'A manual change lasts until the next scheduled change. Use a keypad for timers that arm or disarm an area.' }}
        </p>
        <UTable
          v-if="data.control_timers.length"
          tabindex="0" role="region" aria-label="Control timers"
          :data="data.control_timers"
          :columns="timerColumns" :ui="cardTableUI"
        >
          <template #timer-cell="{ row: { original: t } }">
            <span class="font-medium whitespace-nowrap text-highlighted">Control timer {{ t.number }}</span>
            <span class="block text-xs wrap-anywhere text-muted @sm/table:hidden">{{ timerActions(t, outputName, incomplete) }}</span>
          </template>
          <template #drives-cell="{ row: { original: t } }">
            <span class="wrap-anywhere text-muted">{{ timerActions(t, outputName, incomplete) }}</span>
          </template>
          <template #now-cell="{ row: { original: t } }">
            <USwitch
              v-if="data.pc_control && !t.arms.length && !t.disarms.length && !incomplete"
              :model-value="t.on"
              :loading="switching === 100 + t.number"
              :disabled="switchingDisabled"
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
      <p v-if="!data.pc_control" class="text-xs text-muted">
        The alarm service has disabled switching PC control outputs and timers from the dashboard.
      </p>
    </div>
  </UCard>
</template>
