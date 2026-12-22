<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SortingState } from '@tanstack/vue-table'
import type { WirelessRow as Row } from '~/composables/useWireless'
import type { WirelessReceiver } from '~/utils/types'
import { useQueryCache } from '@pinia/colada'

// Everything about the wireless devices in one place: a table of their health, a map of how each
// receiver hears its own, and for the one you pick, its readings in full and its zone's settings.
// How often devices must check in is panel-wide, so it has its own card.

const route = useRoute()
const router = useRouter()
const { state, schema } = usePanel()
const { find } = useChanges()
const { wireless, rows, notice, stale, okStatus, receiverStatus, loading, refetch } = useWireless()
const zones = useConfigItems('zones')
const devices = useConfigItems('wireless')

const resource = (key: string) => schema.value?.resources.find(r => r.key === key)
const zoneResource = computed(() => resource('zones'))
const timerResource = computed(() => resource('system_timers'))
const hasSupervision = computed(() => timerResource.value?.fields.some(f => f.section === 'Wireless'))
const timers = useConfigItems(() => hasSupervision.value ? 'system_timers' : undefined)
const checkIn = computed(() => timers.items.value[0])

// The learned device type can still be read when the device has no radio
// report. Only use a setting that belongs to the same learned ID.
const typeField = computed(() => resource('wireless')?.fields.find(f => f.key === 'device_type'))
const learned = computed(() => new Map(devices.items.value.map(i => [i.number, i.values])))
function deviceType(z: Row) {
  if (z.radio?.type_name)
    return z.radio.type_name
  if (!z.device)
    return ''
  const values = learned.value.get(z.device.number)
  return values && values.device_id === z.device.device_id && values.device_type != null && typeField.value
    ? formatValue(typeField.value, values.device_type)
    : ''
}

const search = ref('')
const attentionOnly = ref(false)
const attention = computed(() => rows.value.filter(z => z.warnings.needsAttention))
const shown = computed(() => (attentionOnly.value ? attention.value : rows.value)
  .filter(z => matchesWireless(z, search.value, deviceType(z))))
function clearFilters() {
  search.value = ''
  attentionOnly.value = false
}

// Keep the data beside the zone on a phone as well as in a wide table.
// Find a setting temporarily reveals the requested field on this page too.
const setting = useSettingFilter()
const detailLabels = { device_type: 'Device type', model: 'Model', device_id: 'Device ID' }
type Detail = keyof typeof detailLabels
const details = ref<Record<Detail, boolean>>({ device_type: true, model: false, device_id: false })
const target = computed(() => setting.value && setting.value === route.query.find
  ? route.query.field
  : undefined)
watch(target, (key) => {
  if (key)
    clearFilters()
})
const showDetail = (key: Detail) => details.value[key] || key === target.value
const detailItems = computed(() => [
  { type: 'label' as const, label: 'Show under each zone' },
  ...Object.entries(detailLabels).map(([id, label]) => {
    const key = id as Detail
    return {
      type: 'checkbox' as const,
      label,
      checked: showDetail(key),
      onUpdateChecked: (value: boolean) => {
        if (key === target.value)
          setting.value = ''
        details.value[key] = value
      },
      onSelect: (event: Event) => event.preventDefault(),
    }
  }),
])
function matched(value?: string) {
  const q = search.value.trim().toLowerCase()
  return q.length >= 3 && value?.toLowerCase().includes(q)
}

const emptyTitle = computed(() => {
  if (!wireless.value)
    return 'Wireless readings unavailable'
  if (!rows.value.length)
    return 'No wireless zones'
  if (search.value.trim())
    return 'No matching wireless devices'
  return notice.value || rows.value.some(z => !z.reported)
    ? 'No warnings in the available readings'
    : 'No wireless devices need attention'
})

const queryCache = useQueryCache()
const reading = ref(false)
async function readAgain() {
  reading.value = true
  try {
    await Promise.all([
      zones.readAgain(),
      devices.readAgain(),
      timers.readAgain(),
      queryCache.invalidateQueries({
        key: [CONFIG_KEY, 'wireless-history'],
      }),
    ])
    await refetch()
  }
  finally {
    reading.value = false
  }
}

const modeField = computed(() => zoneResource.value?.fields.find(f => f.key === 'device_mode'))
function deviceMode(v: number | null) {
  if (v === null)
    return '—'
  return modeField.value?.options?.find(o => o.value === v)?.label ?? String(v)
}
const zoneTitle = (z: Row) => z.name || `Zone ${z.zone}`
const receiverTitle = (r: WirelessReceiver) => `Receiver · ${r.name || `Expander ${r.expander}`}`
const receiverRows = (r: WirelessReceiver) => rows.value.filter(z => z.zone >= r.first_zone && z.zone <= r.last_zone)
const jamming = computed(() => radioJamming(wireless.value))
// The archive records jamming across the panel. Live jamming flags belong
// to individual receivers, but a past event cannot be assigned to one.
const jammingEvents = computed(() => wireless.value?.jamming_events ?? [])
const earlierEvents = computed(() => jammingEvents.value.slice(1).map(event => ({
  icon: 'i-lucide-radio',
  title: jammingEvent(event),
})))
// A full receiver can put several screens of readings above its map.
const sections = computed(() => {
  const links: { label: string, target: string, icon: string, description?: string }[] = []
  if (rows.value.length || !notice.value)
    links.push({ label: 'Device readings', target: 'Device-readings', icon: viewFor('wireless').icon })
  if (shown.value.length)
    links.push({ label: 'Signal and temperature', target: 'Trends', icon: 'i-lucide-chart-line' })
  for (const r of wireless.value?.receivers ?? []) {
    links.push({
      label: receiverTitle(r),
      target: `Receiver-${r.expander}`,
      icon: 'i-lucide-radio-tower',
      description: `Zones ${r.first_zone} to ${r.last_zone}`,
    })
  }
  if (hasSupervision.value)
    links.push({ label: 'Device supervision', target: 'Supervision', icon: viewFor('system_timers').icon })
  if (wireless.value?.archive)
    links.push({ label: 'Radio jamming history', target: 'Jamming-history', icon: 'i-lucide-history' })
  return links
})

const zoneName = (n: number) => rows.value.find(z => z.zone === n)?.name || `Zone ${n}`
function zoneIcon(n: number) {
  return deviceIcon(rows.value.find(z => z.zone === n)?.radio ?? null, !!state.value?.zones[String(n)]?.active)
}
function now(z: Row) {
  // The event stream can still be live after a radio read fails. When
  // the stream lacks this zone, only fall back to a successful reading.
  return zoneLiveBadge(state.value?.zones[String(z.zone)] ?? {
    active: null,
    condition: stale.value
      ? undefined
      : z.condition ?? undefined,
    type_name: z.type_name,
  })
}
// The zone's state is live, but its sensors are as of the last read: don't name one that has cleared.
function detecting(z: Row) {
  return state.value?.zones[String(z.zone)]?.active
    ? activeSensors(z.radio).join(', ')
    : ''
}

// How far back the graphs go, here and in the drawer.
const trendDays = ref(30)

// The device being looked at. Links use the device's number, as for any other settings page.
const selected = ref<number | null>(null)
const picked = computed(() => rows.value.find(z => z.zone === selected.value) ?? null)
const backups = computed(() => backupRoutes(picked.value?.radio ?? null))
const pickedItem = computed(() => zones.items.value.find(i => i.number === selected.value))
const open = computed({
  get: () => !!picked.value,
  set: (v) => {
    if (v)
      return
    selected.value = null
    if (route.query.item) {
      void router.replace({
        query: { ...route.query, item: undefined },
      })
    }
  },
})
watch([
  rows,
  () => route.query.item,
], ([list, item], [, previousItem]) => {
  if (item)
    selected.value = list.find(z => wirelessDevice(z.zone) === Number(item))?.zone ?? null
  else if (previousItem || !list.some(z => z.zone === selected.value))
    selected.value = null
}, { immediate: true })

const tabs = computed(() => [
  { label: 'Health', icon: 'i-lucide-heart-pulse', slot: 'health' as const },
  {
    label: 'Settings',
    icon: 'i-lucide-settings',
    slot: 'settings' as const,
    badge: picked.value && find('zones', picked.value.zone)
      ? { label: 'Changed', color: 'warning' as const, variant: 'subtle' as const }
      : undefined,
  },
])

// A long detector condition or model must not push any of the values off screen.
const list = 'grid items-baseline gap-x-3 gap-y-2 text-sm wrap-anywhere [&>dd]:text-end [&>dt]:text-muted'
const readings = `${list} grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`
const hasTemperature = computed(() => rows.value.some(z => typeof z.temperature_c === 'number'))
const hasBackups = computed(() => rows.value.some(z => z.backup))
const sorting = ref<SortingState>([
  { id: 'zone', desc: false },
])
const columns = computed<TableColumn<Row>[]>(() => [
  {
    id: 'zone',
    header: 'Zone',
    accessorFn: z => z.zone,
    enableSorting: true,
    sortDescFirst: false,
    meta: {
      class: { td: 'wrap-anywhere @min-[44rem]/table:min-w-28 @4xl/table:min-w-36 @min-[44rem]/table:max-w-60' },
    },
  },
  {
    id: 'now',
    header: 'Now',
    meta: {
      class: { td: '@max-[44rem]/table:col-start-2 @max-[44rem]/table:row-start-1 @max-[44rem]/table:text-end' },
    },
  },
  {
    id: 'health',
    header: 'Health',
    accessorFn: z => z.problems.length,
    sortingFn: (a, b) => compareWirelessHealth(a.original, b.original),
    enableSorting: true,
    sortDescFirst: true,
    meta: {
      class: { td: '@max-[44rem]/table:row-start-2 @min-[44rem]/table:min-w-30' },
    },
  },
  {
    id: 'signal',
    header: 'Signal',
    accessorFn: z => z.signal ?? undefined,
    enableSorting: true,
    sortUndefined: 'last',
    sortDescFirst: false,
    meta: {
      class: { td: '@max-[44rem]/table:row-start-2 @max-[44rem]/table:col-[2/4] @max-[44rem]/table:text-end' },
    },
  },
  ...(hasBackups.value
    ? [
        {
          id: 'backup',
          header: 'Backup routes',
          accessorFn: (z: Row) => z.backup?.count,
          enableSorting: true,
          sortUndefined: 'last' as const,
          sortDescFirst: false,
          // Only when there's room: having none shows under Health, and the rest in its details.
          meta: {
            class: { th: 'hidden @4xl/table:table-cell', td: 'hidden @4xl/table:table-cell' },
          },
        },
      ]
    : []),
  ...(hasTemperature.value
    ? [
        {
          id: 'temperature',
          header: 'Temperature',
          accessorFn: (z: Row) => z.temperature_c ?? undefined,
          enableSorting: true,
          sortUndefined: 'last' as const,
          sortDescFirst: false,
          meta: {
            class: {
              td: '@max-[44rem]/table:row-start-3 @max-[44rem]/table:text-xs',
            },
          },
        },
      ]
    : []),
  {
    id: 'message',
    header: 'Last message',
    accessorFn: z => z.radio
      ? messageAge(z.radio)
      : undefined,
    enableSorting: true,
    sortUndefined: 'last',
    sortDescFirst: false,
    meta: {
      class: { td: '@max-[44rem]/table:row-start-3 @max-[44rem]/table:col-[2/4] @max-[44rem]/table:text-end @max-[44rem]/table:text-xs' },
    },
  },
  {
    id: 'open',
    header: () => h('span', { class: 'sr-only' }, 'Open device'),
    meta: {
      class: { td: '@max-[44rem]/table:row-start-1 @max-[44rem]/table:col-start-3 w-8' },
    },
  },
])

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
  <PagePanel
    id="settings-wireless"
    requires="schema"
    title="Wireless devices"
    :icon="viewFor('wireless').icon"
    :description="viewFor('wireless').description"
  >
    <template #filters>
      <div class="flex min-w-0 flex-1 items-center gap-2 @max-[44rem]/panel:basis-full @min-[44rem]/panel:max-w-[23rem]">
        <FilterInput v-model="search" label="Search wireless devices" placeholder="Search devices" class="max-w-none" />
        <JumpMenu v-if="sections.length > 1" :links="sections" align="end">
          <UButton label="Sections" color="neutral" variant="outline" trailing-icon="i-lucide-chevron-down" />
        </JumpMenu>
      </div>
      <USwitch v-model="attentionOnly" :label="attention.length ? `Needs attention (${attention.length})` : 'Needs attention'" class="shrink-0" />
    </template>
    <template #actions>
      <UDropdownMenu :items="detailItems" :modal="false" :content="{ align: 'end' }">
        <UTooltip text="Choose which device details to show">
          <UButton
            label="Device details" aria-label="Device details" color="neutral" variant="outline" icon="i-lucide-list-checks"
            class="@max-[50rem]/panel:px-1.5" :ui="{ label: 'hidden @min-[50rem]/panel:inline' }"
          />
        </UTooltip>
      </UDropdownMenu>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read the wireless devices from the panel" :loading="loading || reading" @click="readAgain" />
    </template>

    <UAlert
      v-if="jamming" :color="jamming.color" variant="subtle" icon="i-lucide-triangle-alert"
      :title="jamming.label" :description="jamming.description"
    />
    <UAlert v-if="notice" v-bind="notice" variant="subtle" />

    <UCard v-if="rows.length || !notice" id="Device-readings" tabindex="-1" class="@container/table jump-target" :ui="{ body: 'p-0 sm:p-0' }">
      <div v-if="!wireless && loading" class="space-y-2 p-4">
        <USkeleton v-for="n in 4" :key="n" class="h-10" />
      </div>
      <UEmpty
        v-else-if="!shown.length" :icon="search ? 'i-lucide-search-x' : viewFor('wireless').icon" variant="naked"
        :title="emptyTitle"
        :actions="(attentionOnly || search) && rows.length ? [{ label: 'Show all devices', icon: 'i-lucide-eye', color: 'neutral', variant: 'outline', onClick: clearFilters }] : undefined"
      />
      <template v-else>
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-default px-3 py-2 @min-[44rem]/table:hidden">
          <span class="text-xs text-muted tabular-nums" role="status">{{ shown.length === 1 ? '1 device' : `${shown.length} devices` }}</span>
          <ReadingSort v-model="sorting" :items="sortOptions" label="Sort devices by" />
        </div>
        <UTable
          v-model:sorting="sorting"
          role="region" aria-label="Wireless devices"
          class="focus-visible:-outline-offset-2"
          :data="shown" :columns="columns" :get-row-id="z => String(z.zone)"
          :sorting-options="{ enableSortingRemoval: false }"
          :ui="{
            base: '@max-[44rem]/table:block',
            thead: '@max-[44rem]/table:sr-only',
            tbody: '@max-[44rem]/table:block',
            tr: 'cursor-pointer @max-[44rem]/table:grid @max-[44rem]/table:grid-cols-[minmax(0,1fr)_minmax(0,0.68fr)_2rem] @max-[44rem]/table:items-center @max-[44rem]/table:gap-x-2 @max-[44rem]/table:gap-y-2 @max-[44rem]/table:p-3',
            td: 'whitespace-normal p-0 @min-[44rem]/table:px-2 @4xl/table:px-3 @min-[44rem]/table:py-3',
            th: 'px-2 @4xl/table:px-3',
          }"
          @select="(_, row) => { selected = row.original.zone }"
        >
          <template v-for="{ value: key, label } in sortOptions" :key="key" #[`${key}-header`]="{ column }">
            <ReadingHeader
              :label="label" :sorted="column.getIsSorted()" :class="{ '@max-4xl/table:max-w-26': key === 'message' }"
              @click="column.toggleSorting()"
            >
              <span class="text-start whitespace-normal">{{ label }}</span>
            </ReadingHeader>
          </template>
          <template #zone-cell="{ row: { original: z } }">
            <span class="font-medium text-highlighted">{{ zoneTitle(z) }}</span>
            <span v-if="z.name" class="whitespace-nowrap text-muted"> · {{ z.zone }}</span>
            <span v-if="!z.radio && !z.device && !wireless?.config_error" class="block text-xs text-muted">No device learned</span>
            <template v-else>
              <span v-if="deviceType(z) && (showDetail('device_type') || matched(deviceType(z)))" class="block text-xs text-muted">{{ deviceType(z) }}</span>
              <span v-if="z.radio?.model && (showDetail('model') || matched(z.radio.model))" class="block text-xs text-muted">{{ z.radio.model }}</span>
              <span v-if="showDetail('device_id') || matched(z.device?.device_id)" class="block text-xs text-muted">
                ID <span class="font-mono">{{ z.device?.device_id || '—' }}</span>
              </span>
            </template>
            <UBadge v-if="find('zones', z.zone)" class="mt-1" color="warning" variant="subtle" size="sm" label="Changed" />
          </template>
          <template #now-cell="{ row: { original: z } }">
            <UBadge v-bind="now(z)" variant="subtle" />
            <span v-if="detecting(z)" class="block max-w-20 text-xs wrap-anywhere text-muted @4xl/table:max-w-28">{{ detecting(z) }}</span>
          </template>
          <template #health-cell="{ row: { original: z } }">
            <div class="flex flex-wrap gap-1">
              <UBadge v-for="p in z.problems" :key="p.label" :color="p.color" variant="subtle" :label="p.label" class="max-w-full" :ui="{ label: 'whitespace-normal wrap-anywhere' }" />
              <UBadge v-if="!z.warnings.needsAttention && z.reported" v-bind="okStatus" variant="subtle" />
              <UBadge v-else-if="!z.warnings.needsAttention" color="neutral" variant="subtle" :label="z.radio ? 'Awaiting report' : 'No reading'" />
              <UBadge v-for="n in z.notes" :key="n.label" color="neutral" variant="subtle" :label="n.label" />
            </div>
          </template>
          <template #signal-cell="{ row: { original: z } }">
            <span v-if="z.signal !== null" @click.stop>
              <WirelessSignal :name="zoneTitle(z)" :icon="zoneIcon(z.zone)" :signal="z.signal" :radio="z.radio" :weak="z.warnings.weak" :path="signalPath(z.radio, zoneName, zoneIcon)" />
            </span>
            <span v-else class="text-muted">—</span>
          </template>
          <template #backup-cell="{ row: { original: z } }">
            <UBadge v-if="z.backup" :color="z.backup.color" variant="subtle" class="tabular-nums" :label="z.backup.count ? `${z.backup.label} · ${z.backup.count}` : z.backup.label" />
            <span v-else class="text-muted">—</span>
          </template>
          <template #temperature-cell="{ row: { original: z } }">
            <span class="tabular-nums whitespace-nowrap">{{ typeof z.temperature_c === 'number' ? `${z.temperature_c} °C` : '—' }}</span>
          </template>
          <template #message-cell="{ row: { original: z } }">
            <span class="sr-only @min-[44rem]/table:hidden">Last message </span>
            <span :class="{ 'text-warning': z.warnings.late }">{{ lastMessage(z.radio, stale) }}</span>
          </template>
          <template #open-cell="{ row: { original: z } }">
            <UButton
              color="neutral" variant="ghost" size="sm" icon="i-lucide-chevron-right"
              :aria-label="`Open ${zoneTitle(z)}`" @click.stop="selected = z.zone"
            />
          </template>
        </UTable>
      </template>
    </UCard>

    <WirelessTrends v-if="shown.length" id="Trends" v-model:days="trendDays" tabindex="-1" class="jump-target" :devices="shown" @select="selected = $event" />

    <UCard v-for="r in wireless?.receivers" :id="`Receiver-${r.expander}`" :key="r.expander" tabindex="-1" class="jump-target" :aria-label="receiverTitle(r)">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <CardTitle icon="i-lucide-radio-tower">
            {{ receiverTitle(r) }}
          </CardTitle>
          <div class="flex flex-wrap gap-1">
            <UBadge v-for="p in receiverProblems(r)" :key="p.label" :color="p.color" variant="subtle" :label="p.label" />
            <UBadge v-if="!receiverProblems(r).length" v-bind="receiverStatus" variant="subtle" />
          </div>
        </div>
      </template>
      <div class="grid gap-6 @min-[56rem]/panel:grid-cols-[minmax(0,1fr)_15rem]">
        <WirelessMap v-if="receiverRows(r).some(z => z.radio)" :devices="receiverRows(r)" @select="selected = $event" />
        <UEmpty v-else icon="i-lucide-waypoints" variant="naked" size="sm" :description="notice || receiverRows(r).length ? 'No routes available for this receiver.' : 'No devices on this receiver.'" />
        <div class="@container/receiver min-w-0 space-y-4">
          <dl class="grid gap-x-6 gap-y-3 text-sm @min-[26rem]/receiver:grid-cols-3 [&_dd]:tabular-nums [&_dt]:text-muted">
            <div class="col-span-full grid grid-cols-[1fr_auto] items-center gap-2">
              <dt>Zones</dt>
              <dd>{{ r.first_zone }} to {{ r.last_zone }}</dd>
              <dd v-if="!wireless?.config_error" class="col-span-full flex items-center gap-3 text-xs text-muted">
                <UProgress
                  :model-value="receiverRows(r).length" :max="r.last_zone - r.first_zone + 1" color="neutral" size="sm" class="min-w-0 flex-1"
                  aria-label="Wireless zones in use"
                />
                <span>{{ receiverRows(r).length }} of {{ r.last_zone - r.first_zone + 1 }} in use</span>
              </dd>
            </div>
            <div class="flex justify-between gap-x-2 @min-[26rem]/receiver:block">
              <dt>Version</dt>
              <dd>{{ r.version || '—' }}</dd>
            </div>
            <div class="flex justify-between gap-x-2 @min-[26rem]/receiver:block">
              <dt>Frequency</dt>
              <dd>{{ r.frequency_mhz ? `${r.frequency_mhz} MHz` : '—' }}</dd>
            </div>
            <div class="flex justify-between gap-x-2 @min-[26rem]/receiver:block">
              <dt>Network number</dt>
              <dd>{{ r.network }}</dd>
            </div>
          </dl>
          <p v-if="r.network_clash" class="text-sm text-muted">
            Another receiver on this panel has the same network number, so they can interfere with each other. Give each its own at the keypad.
          </p>
        </div>
      </div>
    </UCard>

    <UCard v-if="(hasSupervision && timerResource) || wireless?.archive">
      <div class="grid gap-6" :class="{ '@min-[55rem]/panel:grid-cols-[minmax(0,1fr)_15rem]': hasSupervision && wireless?.archive }">
        <div v-if="hasSupervision && timerResource" id="Supervision" tabindex="-1" class="min-w-0 jump-target space-y-4">
          <ConfigReadAlert
            v-if="timers.error.value" :error="timers.error.value" :loading="timers.isLoading.value" :previous="!!checkIn"
            :title="checkIn ? 'Showing the last supervision time' : 'Supervision time unavailable'" @retry="timers.readAgain"
          />
          <ItemEditor v-if="checkIn" :resource="timerResource" :item="checkIn" :only="['Wireless']">
            <template #section-title>
              Device supervision
            </template>
          </ItemEditor>
          <USkeleton v-else-if="timers.isLoading.value" class="h-28" />
          <UEmpty v-else-if="!timers.error.value" variant="naked" size="sm" icon="i-lucide-circle-help" description="No supervision time reported." />
        </div>
        <section v-if="wireless?.archive" id="Jamming-history" tabindex="-1" class="jump-target space-y-3 text-sm">
          <h3 class="border-b border-default pb-1 font-semibold text-highlighted">
            Last radio jamming event
          </h3>
          <p :class="{ 'text-muted': !jammingEvents.length }">
            {{ jammingEvent(jammingEvents[0]) }}
          </p>
          <UAccordion
            v-if="earlierEvents.length" :items="[{ label: `Earlier events (${earlierEvents.length})` }]"
            :ui="{ trigger: 'py-1 text-sm', body: 'pt-2 pb-0', content: 'motion-reduce:animate-none' }"
          >
            <template #body>
              <UTimeline :items="earlierEvents" size="xs" color="neutral" :ui="{ title: 'text-xs font-normal tabular-nums' }" />
            </template>
          </UAccordion>
        </section>
      </div>
    </UCard>

    <UAccordion
      v-if="rows.length" :items="[{ label: 'About these readings', icon: 'i-lucide-info' }]"
      :ui="{ trigger: 'text-sm', leadingIcon: 'size-4 text-muted', content: 'motion-reduce:animate-none' }"
    >
      <template #body>
        <div class="max-w-prose space-y-2 text-sm text-muted">
          <p><strong>Signal</strong> is the weakest hop to the receiver, on the keypad’s own scale. Below {{ WEAK_SIGNAL }}% is shown as weak. Select it to see each hop. The route is the one its last message took.</p>
          <p v-if="hasBackups">
            <strong>Backup routes</strong> are the other wireless devices in range, which could relay a device’s messages if its own route is blocked: good with two or more, fair with one. The receiver takes about 20 minutes to work them out.
          </p>
          <p><strong>Running as</strong> is the mode the device last reported: awake, asleep to save its battery, or auto, where it checks in every 15 minutes. <strong>Updating</strong> means the panel has asked for a different one and is waiting for the device to confirm.</p>
          <p><strong>Battery</strong> shows whether the device has reported a low battery. The dashboard can’t read a battery percentage.</p>
          <p><strong>Sensors at last message</strong> shows what each sensor detected when the device last reported. For example, a door contact may also have a shock sensor.</p>
          <p v-if="hasTemperature">
            <strong>Temperature</strong> comes from the receiver’s last report about the device. It hasn’t been checked against a thermometer, so treat it as a guide.
          </p>
          <p><strong>Supervision</strong> faults mean a device hasn’t checked in within the panel’s supervision time. The same interval applies to all wireless devices.</p>
          <p v-if="wireless && !wireless.archive">
            The event log archive is off, so faults from before the alarm service last restarted may not show.
          </p>
        </div>
      </template>
    </UAccordion>

    <USlideover
      v-model:open="open"
      :title="picked ? `${zoneTitle(picked)}${picked.name ? ` · Zone ${picked.zone}` : ''}` : ''"
      description="Changes are staged until you review and send them."
      :ui="{ content: 'sm:max-w-xl' }"
    >
      <template #body>
        <UTabs v-if="picked" :key="picked.zone" :items="tabs" variant="link">
          <template #health>
            <div class="space-y-6 pt-4">
              <UAlert v-if="notice" v-bind="notice" variant="subtle" />
              <div v-if="picked.problems.length" class="space-y-2">
                <UAlert
                  v-for="p in picked.problems" :key="p.label"
                  :color="p.color" variant="subtle" icon="i-lucide-triangle-alert" :title="p.label" :description="p.advice"
                />
              </div>
              <UAlert v-else-if="picked.reported && !notice" color="success" variant="subtle" icon="i-lucide-circle-check" title="No problems reported" />
              <UAlert
                v-else-if="picked.radio && !notice" color="neutral" variant="subtle" icon="i-lucide-hourglass"
                title="Awaiting first message" description="This device hasn’t reported since the panel started."
              />
              <UAlert
                v-else-if="!notice" color="neutral" variant="subtle" icon="i-lucide-unplug"
                :title="picked.device ? 'No radio readings for this device' : 'No device learned to this zone'"
              />
              <UAlert
                v-for="n in picked.notes" :key="n.label"
                color="neutral" variant="subtle" :icon="n.icon" :title="n.label" :description="n.advice"
              />

              <section class="space-y-3">
                <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
                  Route to the receiver
                </h3>
                <WirelessRoute :from="zoneTitle(picked)" :icon="zoneIcon(picked.zone)" :path="signalPath(picked.radio, zoneName, zoneIcon)" />
                <div v-if="backups" class="space-y-1.5 text-sm">
                  <p v-if="picked.backup" class="flex items-center justify-between gap-2">
                    <span class="font-medium text-highlighted">Backup routes</span>
                    <UBadge :color="picked.backup.color" variant="subtle" :label="picked.backup.label" />
                  </p>
                  <p class="text-muted">
                    {{ backups.length ? 'Other devices in range that could relay messages' : 'No other wireless device is in range to relay messages.' }}
                  </p>
                  <div v-if="backups.length" class="flex flex-wrap gap-1">
                    <UBadge
                      v-for="zone in backups" :key="zone" color="neutral" variant="subtle" :icon="zoneIcon(zone)"
                      class="max-w-full" :ui="{ label: 'whitespace-normal wrap-anywhere' }" :label="zoneName(zone)"
                    />
                  </div>
                </div>
              </section>

              <section class="space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-default pb-1">
                  <h3 class="text-sm font-semibold text-highlighted">
                    Over time
                  </h3>
                  <USelect v-model="trendDays" :items="WIRELESS_RANGES" size="sm" aria-label="Time to show" class="w-24" />
                </div>
                <WirelessHistoryCharts :devices="[picked]" :days="trendDays" />
              </section>

              <section v-if="picked.reported && (picked.radio?.sensors?.length ?? 0) > 1" class="space-y-3">
                <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
                  Sensors at last message
                </h3>
                <dl :class="list" class="grid-cols-[minmax(0,1fr)_auto]">
                  <template v-for="s in picked.radio!.sensors" :key="s.label">
                    <dt>{{ s.label }}</dt>
                    <dd>
                      <UBadge :color="s.active ? 'warning' : 'neutral'" variant="subtle" :label="s.active ? 'Active' : 'Clear'" />
                    </dd>
                  </template>
                </dl>
              </section>

              <section class="space-y-3">
                <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
                  Readings
                </h3>
                <dl :class="readings">
                  <dt>Now</dt>
                  <dd><UBadge v-bind="now(picked)" variant="subtle" /></dd>
                  <template v-if="picked.radio && picked.reported">
                    <template v-for="c in deviceConditions(picked.radio, picked.warnings)" :key="c.key">
                      <dt>{{ c.name }}</dt>
                      <dd>
                        <UBadge :color="c.color === 'success' ? okStatus.color : c.color" variant="subtle" :label="c.value" />
                      </dd>
                    </template>
                  </template>
                  <template v-else>
                    <dt>Battery</dt>
                    <dd>
                      <UBadge v-if="picked.warnings.battery" color="warning" variant="subtle" label="Low" />
                      <template v-else>
                        —
                      </template>
                    </dd>
                  </template>
                  <dt>Supervision</dt>
                  <dd>
                    <UBadge v-if="picked.warnings.supervision" color="error" variant="subtle" label="Fault" />
                    <UBadge v-else-if="picked.reported" :color="okStatus.color" variant="subtle" label="OK" />
                    <template v-else>
                      —
                    </template>
                  </dd>
                  <dt>Tamper</dt>
                  <dd>
                    <UBadge v-if="picked.reported || picked.warnings.tamper" :color="picked.warnings.tamper ? 'error' : okStatus.color" variant="subtle" :label="picked.warnings.tamper ? 'Open' : 'OK'" />
                    <template v-else>
                      —
                    </template>
                  </dd>
                  <template v-if="typeof picked.temperature_c === 'number'">
                    <dt>Temperature</dt>
                    <dd class="tabular-nums">
                      {{ picked.temperature_c }} °C
                    </dd>
                  </template>
                  <template v-if="reportedMode(picked.radio)">
                    <dt>Running as</dt>
                    <dd>{{ reportedMode(picked.radio) }}</dd>
                  </template>
                  <dt>Last message</dt>
                  <dd :class="{ 'text-warning': picked.warnings.late }">
                    {{ lastMessage(picked.radio, stale) }}
                  </dd>
                  <dt>Last detection</dt>
                  <dd>
                    <RelativeTime v-if="picked.last_active" :at="picked.last_active" />
                    <template v-else>
                      {{ picked.activations === 0 ? 'None' : '—' }}
                    </template>
                    <span v-if="picked.activations !== null && wireless?.since" class="block text-xs text-muted tabular-nums">{{ picked.activations ? `${picked.activations} ` : '' }}since {{ formatTime(wireless.since) }}</span>
                  </dd>
                </dl>
              </section>

              <section v-if="picked.last_low_battery || picked.last_supervision" class="space-y-3">
                <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
                  Last in the event log
                </h3>
                <dl :class="readings">
                  <template v-for="e in [picked.last_low_battery, picked.last_supervision].filter(e => !!e)" :key="e.name">
                    <dt>{{ eventText(e) }}</dt>
                    <dd>{{ formatTime(e.panel_time) }}</dd>
                  </template>
                </dl>
              </section>

              <section class="space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-default pb-1">
                  <h3 class="text-sm font-semibold text-highlighted">
                    Device
                  </h3>
                  <RawReply v-if="picked.device?.raw" title="Receiver report" :raw="picked.device.raw" />
                </div>
                <dl :class="readings">
                  <template v-if="picked.radio?.model">
                    <dt>Model</dt>
                    <dd>{{ picked.radio.model }}</dd>
                  </template>
                  <dt>Type</dt>
                  <dd>{{ deviceType(picked) || '—' }}</dd>
                  <dt>Mode setting</dt>
                  <dd>{{ deviceMode(picked.device_mode) }}</dd>
                  <template v-if="picked.device">
                    <dt>Device ID</dt>
                    <dd class="font-mono text-xs select-all">
                      {{ picked.device.device_id }}
                    </dd>
                  </template>
                </dl>
              </section>
            </div>
          </template>
          <template #settings>
            <div class="space-y-4 pt-4">
              <ConfigReadAlert
                v-if="zones.error.value" :error="zones.error.value" :loading="zones.isLoading.value" :previous="!!pickedItem"
                :title="pickedItem ? 'Showing the last zone settings' : 'Zone settings unavailable'" @retry="zones.readAgain"
              />
              <ItemEditor v-if="zoneResource && pickedItem" :resource="zoneResource" :item="pickedItem" />
              <USkeleton v-else-if="zones.isLoading.value" class="h-40" />
              <UEmpty
                v-else-if="!zones.error.value" variant="naked" size="sm" icon="i-lucide-circle-help"
                :description="`No settings returned for zone ${picked.zone}.`"
                :actions="[{ label: 'Read again', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: zones.readAgain }]"
              />
            </div>
          </template>
        </UTabs>
      </template>
    </USlideover>
  </PagePanel>
</template>
