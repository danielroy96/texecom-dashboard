<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SortingState } from '@tanstack/vue-table'
import type { ZoneDiagnostics, ZonesDiagnostics } from '~/utils/types'

const props = defineProps<{
  zones: ZonesDiagnostics | null
  loading: boolean
  failed: boolean
}>()
const { state, schema } = usePanel()
const zoneResource = computed(() => schema.value?.resources.find(r => r.key === 'zones'))
const search = ref('')
const attentionOnly = ref(false)
const clearAttention = [
  {
    label: 'Show all zones',
    icon: 'i-lucide-eye',
    color: 'neutral' as const,
    variant: 'outline' as const,
    onClick: () => {
      search.value = ''
      attentionOnly.value = false
    },
  },
]
/** A zone that hasn't been active in this long is worth a look (a dead detector, or a flat battery). */
const QUIET_DAYS = 14

function quiet(lastActive: string | null) {
  if (!props.zones?.counting || !props.zones.since)
    return false
  const since = lastActive ?? props.zones.since
  return Date.now() - new Date(since).getTime() > QUIET_DAYS * 86_400_000
}

/** A zone's state now, named and coloured as on the overview: the live state, else the diagnostics' own. */
function zoneNow(z: ZoneDiagnostics) {
  return zoneLiveBadge(state.value?.zones[String(z.zone)] ?? { ...z, active: z.active ?? null })
}

const attention = computed(() => (props.zones?.zones ?? [])
  .filter(zone => quiet(zone.last_active) || zoneNow(zone).color !== 'success'))
const activityRows = computed(() => {
  const rows = attentionOnly.value
    ? attention.value
    : props.zones?.zones ?? []
  return search.value.trim()
    ? rows.filter(z => matchesActivity(z, zoneNow(z).label, search.value))
    : rows
})
const emptyTitle = computed(() => {
  if (!props.zones?.zones.length)
    return 'No zone activity reported'
  if (search.value.trim())
    return 'No matching zones'
  return props.failed ? 'No warnings in the available readings' : 'No zones need attention'
})

// On narrow cards, lay each reading out over a few lines. Keep the same
// cells and headers, with visible labels for the values below the zone.
const readingTableUI = {
  root: '-mx-4 sm:-mx-6 focus-visible:-outline-offset-2',
  base: '@max-[44rem]/table:block',
  thead: '@max-[44rem]/table:sr-only',
  tbody: '@max-[44rem]/table:block',
  tr: '@max-[44rem]/table:grid @max-[44rem]/table:grid-cols-[minmax(0,1fr)_auto] @max-[44rem]/table:items-center @max-[44rem]/table:gap-x-2 @max-[44rem]/table:gap-y-1.5 @max-[44rem]/table:px-4 sm:@max-[44rem]/table:px-6 @max-[44rem]/table:py-3',
  th: cardTableUI.th,
  td: 'p-0 whitespace-normal wrap-anywhere @min-[44rem]/table:p-2 @min-[44rem]/table:first:ps-6 @min-[44rem]/table:last:pe-6',
}
const zoneColumn = {
  id: 'zone',
  header: 'Zone',
  accessorFn: (z: ZoneDiagnostics) => z.zone,
  enableSorting: true,
  sortDescFirst: false,
  meta: {
    class: { td: 'wrap-anywhere @min-[44rem]/table:min-w-32 @min-[44rem]/table:max-w-60' },
  },
}
const summary = {
  class: { td: '@max-[44rem]/table:row-start-1 @max-[44rem]/table:col-start-2 @max-[44rem]/table:text-right' },
}
const detail = {
  class: { td: '@max-[44rem]/table:col-span-2 @max-[44rem]/table:flex @max-[44rem]/table:items-baseline @max-[44rem]/table:justify-between @max-[44rem]/table:gap-2 @max-[44rem]/table:text-right @max-[44rem]/table:text-xs' },
}
const zoneColumns: TableColumn<ZoneDiagnostics>[] = [
  zoneColumn,
  { id: 'now', header: 'Now', meta: summary },
  {
    id: 'activations',
    header: 'Activations',
    accessorFn: z => z.activations ?? undefined,
    sortUndefined: 'last',
    enableSorting: true,
    sortDescFirst: true,
    meta: {
      class: {
        th: 'text-right',
        td: `${detail.class.td} text-right tabular-nums`,
      },
    },
  },
  {
    id: 'active',
    header: 'Last active',
    accessorFn: z => z.last_active
      ? Date.parse(z.last_active)
      : undefined,
    enableSorting: true,
    sortDescFirst: true,
    sortUndefined: 'last',
    meta: detail,
  },
  {
    id: 'alarm',
    header: 'Last alarm',
    accessorFn: z => z.last_alarm
      ? Date.parse(z.last_alarm.panel_time)
      : undefined,
    enableSorting: true,
    sortDescFirst: true,
    sortUndefined: 'last',
    meta: detail,
  },
]
const sorting = ref<SortingState>([
  { id: 'zone', desc: false },
])
// Don't offer columns full of dashes when the corresponding feature is off.
const columns = computed(() => zoneColumns.filter((column) => {
  if (column.id === 'active' || column.id === 'activations')
    return props.zones?.counting
  if (column.id === 'alarm')
    return props.zones?.archive
  return true
}))
const sortOptions = computed(() => readingSortOptions(columns.value))
watch(sortOptions, (options) => {
  if (!options.some(o => o.value === sorting.value[0]?.id)) {
    sorting.value = [
      { id: 'zone', desc: false },
    ]
  }
})
</script>

<template>
  <UCard class="@container/table">
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <CardTitle :icon="viewFor('zones').icon">
          Zone activity
        </CardTitle>
        <UButton to="/walk-test" color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-arrow-right" label="Walk test" />
      </div>
    </template>
    <div v-if="!zones && loading" class="space-y-2">
      <USkeleton v-for="n in 4" :key="n" class="h-8" />
    </div>
    <div v-else-if="zones" class="space-y-3">
      <UAlert v-if="failed" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Showing the last activity counts" />
      <p v-if="!zones.counting || !zones.archive" class="text-sm text-muted">
        <template v-if="!zones.counting">
          The alarm service isn’t counting activations.
        </template>
        <template v-if="!zones.archive">
          The event log archive is off, so the last alarm for each zone is unavailable.
        </template>
      </p>
      <div v-if="zones.zones.length" class="flex flex-wrap items-center gap-3">
        <FilterInput v-model="search" label="Search zone activity" placeholder="Search zones" class="basis-44 @max-[26rem]/table:max-w-none @max-[26rem]/table:basis-full" />
        <USwitch v-model="attentionOnly" :label="attention.length ? `Needs attention (${attention.length})` : 'Needs attention'" />
        <span role="status" class="ms-auto text-xs text-muted tabular-nums">
          {{ activityRows.length === 1 ? '1 zone' : `${activityRows.length} zones` }}
        </span>
      </div>
      <UEmpty
        v-if="!activityRows.length" :icon="search ? 'i-lucide-search-x' : viewFor('zones').icon" variant="naked" size="sm"
        :title="emptyTitle" :actions="(search || attentionOnly) && zones.zones.length ? clearAttention : undefined"
      />
      <div v-else class="space-y-2">
        <div v-if="sortOptions.length > 1" class="flex items-center justify-between @min-[44rem]/table:hidden">
          <span class="text-xs text-muted">Sort by</span>
          <ReadingSort v-model="sorting" :items="sortOptions" label="Sort zones by" />
        </div>
        <UTable
          v-model:sorting="sorting"
          role="region" aria-label="Zone activity"
          :data="activityRows" :columns="columns" :ui="readingTableUI"
          :sorting-options="{ enableSortingRemoval: false }" :get-row-id="z => String(z.zone)"
        >
          <template v-for="{ value: key, label } in sortOptions" :key="key" #[`${key}-header`]="{ column }">
            <ReadingHeader :label="label" :sorted="column.getIsSorted()" @click="column.toggleSorting()" />
          </template>
          <template #zone-cell="{ row: { original: z } }">
            <UButton
              v-if="zoneResource && z.zone >= zoneResource.first && z.zone < zoneResource.first + zoneResource.count"
              :to="zoneSettings(z.zone)" :label="z.name ? `${z.name} · ${z.zone}` : `Zone ${z.zone}`"
              variant="link" trailing-icon="i-lucide-arrow-right" class="max-w-full gap-1 p-0 text-start"
              :ui="{ label: 'whitespace-normal wrap-anywhere', trailingIcon: 'size-3.5' }"
            />
            <span v-else class="font-medium text-highlighted">{{ z.name ? `${z.name} · ${z.zone}` : `Zone ${z.zone}` }}</span>
            <span class="block text-xs text-muted">{{ z.type_name }}{{ z.wireless ? ' · wireless' : '' }}</span>
          </template>
          <template #now-cell="{ row: { original: z } }">
            <UBadge :color="zoneNow(z).color" variant="subtle" :label="zoneNow(z).label" />
          </template>
          <template #activations-cell="{ row: { original: z } }">
            <span class="shrink-0 @min-[44rem]/table:hidden" aria-hidden="true">Activations</span>
            {{ z.activations ?? '—' }}
          </template>
          <template #active-cell="{ row: { original: z } }">
            <span class="shrink-0 @min-[44rem]/table:hidden" aria-hidden="true">Last active</span>
            <span :class="{ 'text-warning': quiet(z.last_active) }">
              <RelativeTime v-if="z.last_active" :at="z.last_active" />
              <template v-else>{{ zones.counting ? 'None since counting began' : '—' }}</template>
              <span v-if="quiet(z.last_active)" class="block text-xs font-medium">Check detector</span>
            </span>
          </template>
          <template #alarm-cell="{ row: { original: z } }">
            <span class="shrink-0 @min-[44rem]/table:hidden" aria-hidden="true">Last alarm</span>
            <span class="min-w-0 wrap-anywhere text-muted">{{ z.last_alarm ? `${eventText(z.last_alarm)}, ${formatTime(z.last_alarm.panel_time)}` : '—' }}</span>
          </template>
        </UTable>
      </div>
      <p v-if="zones.counting" class="text-xs text-muted">
        The alarm service counts live zone events.<span v-if="zones.since"> Counting started <RelativeTime :at="zones.since" />.</span>{{ zones.persisted ? '' : ' Counts reset when it restarts.' }}
        Check detectors with no activity for over {{ QUIET_DAYS }} days.
        The keypad’s View Act. Counts uses the panel’s own counters, which the dashboard can’t read.
      </p>
    </div>
    <UEmpty v-else :icon="viewFor('zones').icon" description="Zone activity unavailable." variant="naked" size="sm" />
  </UCard>
</template>
