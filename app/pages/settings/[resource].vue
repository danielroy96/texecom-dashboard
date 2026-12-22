<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Column, SortingState } from '@tanstack/vue-table'
import type { Item, Resource } from '~/utils/types'
import { refDebounced, useElementSize, useMediaQuery } from '@vueuse/core'

// One kind of setting (zones, users...), built from the service's schema: a table of every
// item, and an editor for the one you pick. A panel-wide list (System timers...) has one item,
// shown as its editor.

const route = useRoute()
const router = useRouter()
const { schema, state } = usePanel()
const DeviceReading = resolveComponent('DeviceReading')
const linked = useLinked()
const SettingReading = resolveComponent('SettingReading')
const ArcSetting = resolveComponent('ArcSetting')
const ReportCode = resolveComponent('ReportCode')
const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UCheckbox = resolveComponent('UCheckbox')
const UIcon = resolveComponent('UIcon')
const { current, find, effective, count } = useChanges()
const reviewing = useReviewing()

const resource = computed<Resource | undefined>(() => schema.value?.resources.find(r => r.key === route.params.resource))
const view = computed(() => viewFor(String(route.params.resource)))
// The last read of this resource shows at once; it's read again behind it when it's old.
const { items, isLoading: loading, error: readError, refetch, readAgain: rereadSettings, readAt, stale, checking } = useConfigItems(() => resource.value?.key)
const { deviceKind, device, timers, assignment, refreshReadings } = useSettingReadings(resource)
function readAgain() {
  refreshReadings()
  return rereadSettings()
}
// When what's shown was read, and whether the service is reading it again behind it.
const readNote = computed(() => {
  if (!readAt.value)
    return ''
  if (checking.value)
    return 'Checking the panel…'
  return `${stale.value ? 'Last read' : 'Read'} ${formatTime(readAt.value, { date: Date.now() - Date.parse(readAt.value) > 12 * 3600_000 })}`
})
// Timers may already be assigned even without days. Show every slot on entry.
const onlyInUse = ref(!timers.value)
const selected = ref<Item | null>(null)
const reports = computed(() => isReportList(resource.value?.key))
// On a short landscape screen keep the explanation in the help
// popover, leaving the rest of the panel for the rows.
const short = useMediaQuery('(height < 32rem)')
const assignedOnly = ref(false)
const sorting = ref<SortingState>([])
const single = computed(() => resource.value?.count === 1)

// Rows ticked for editing together (the table's own row selection, by item number).
const table = useTemplateRef('table')
const rowSelection = ref<Record<string, boolean>>({})
const ticked = computed(() => Object.keys(rowSelection.value).filter(k => rowSelection.value[k]).map(Number))
const hiddenSelections = computed((): Set<number> => {
  const visible = table.value?.tableApi.getFilteredSelectedRowModel().flatRows ?? []
  const numbers = new Set(visible.filter(row => !row.getIsGrouped()).map(row => row.original.number))
  return new Set(ticked.value.filter(n => !numbers.has(n)))
})
const tickedItems = computed(() => items.value.filter(i => ticked.value.includes(i.number)))
const bulkOpen = ref(false)
function deselectHidden() {
  rowSelection.value = Object.fromEntries(ticked.value.filter(n => !hiddenSelections.value.has(n)).map(n => [n, true]))
}
function reviewBulk() {
  bulkOpen.value = false
  reviewing.value = true
}

const canEdit = computed(() => resource.value?.key !== 'holidays' && !!resource.value?.fields.some(f => f.writable && f.kind !== 'text' && f.kind !== 'secret'))
// "Add a user": the first one not in use, opened for editing.
const free = computed(() => {
  const inUse = view.value.inUse
  return view.value.add && inUse && resource.value?.fields.some(f => f.writable)
    ? items.value.find(i => !inUse(i.values) && !find(resource.value!.key, i.number) && (resource.value?.key !== 'users' || i.available === true))
    : undefined
})

const drafts = computed(() => {
  const key = resource.value?.key
  return view.value.add && key
    ? items.value.filter(i => find(key, i.number))
    : []
})

// Two filters: the rows (search the table), and a setting by name (⌘K's ?find, or the search
// on a one-item page), which narrows the editor to that setting.
const search = ref('')
const findSetting = useSettingFilter()
const fullList = computed(() => single.value && resource.value?.key !== 'comms')
const numberedList = computed(() => [
  'system_timers',
  'system_config',
  'system_options',
  'area_options',
].includes(resource.value?.key ?? ''))
const changedOnly = ref(false)
const listOrder = ref<'section' | 'keypad'>('section')
const listLinks = computed(() => fullList.value && resource.value && items.value.length && !findSetting.value && !changedOnly.value
  ? settingSections(resource.value, undefined, listOrder.value === 'keypad')
  : [])
const matchesCount = computed(() => {
  const list = resource.value
  if (!fullList.value || !list || !findSetting.value)
    return undefined
  const exact = route.query.find === findSetting.value && route.query.field
  return list.fields.filter(f => exact
    ? f.key === exact
    : matches(f, findSetting.value, list.key === 'messages'
        ? items.value[0]?.values[f.key]
        : undefined)).length
})
watch(findSetting, () => changedOnly.value = false)
const exactNumber = computed(() => settingNumber(resource.value?.key ?? '', search.value))
const targetField = computed(() => findSetting.value && !single.value && findSetting.value === route.query.find
  ? resource.value?.fields.find(field => field.key === route.query.field)
  : undefined)
// Searching a stored number on a phone can match a column that is
// normally hidden. Show the match beside the ARC until the search clears.
const featured = computed(() => {
  if (targetField.value || resource.value?.key !== 'arcs' || search.value.trim().length < 3)
    return targetField.value
  const query = search.value.trim().toLowerCase()
  return resource.value.fields.find(f => ['primary_number', 'secondary_number'].includes(f.key)
    && items.value.some(i => String(current('arcs', i, f.key) ?? '').toLowerCase().includes(query)))
})
const targetKey = computed(() => featured.value && resource.value
  ? readingKey(resource.value.key, featured.value.key)
  : undefined)
const tableFields = computed(() => settingColumns(view.value.columns, resource.value?.fields.find(f => f.key === targetKey.value)))
// An unused list needs a setup action. A field link still reveals all slots.
const setupSlot = computed(() => ['arcs', 'suites', 'holidays'].includes(resource.value?.key ?? ''))
const showSetup = computed(() => setupSlot.value && onlyInUse.value && !findSetting.value
  && !search.value && !ticked.value.length && !drafts.value.length && items.value.length > 0
  && items.value.every(i => !view.value.inUse?.(i.values)))
watch(targetField, (field) => {
  if (field && setupSlot.value)
    onlyInUse.value = false
}, { immediate: true })
async function showAllSlots() {
  onlyInUse.value = false
  await nextTick()
  table.value?.$el.focus()
}
// When nothing on the page has been checked against the panel, say so once (it's read-only).
const unconfirmed = computed(() => !!resource.value && resource.value.fields.every(f => f.status === 'inferred'))
// On firmware the map wasn't made for, nothing can be changed; on a model it was placed on from
// Wintex's tables, only when the service allows unverified writes.
const otherFirmware = computed(() => schema.value?.match === 'compatible')
const unchecked = computed(() => !otherFirmware.value && !schema.value?.writes_unverified
  && !!resource.value?.fields.some(f => f.status === 'derived'))

const panelBusy = usePanelBusy(() => refetch())
watch(readError, (err) => {
  if (!err)
    panelBusy.clear()
  else
    panelBusy.handle(err)
})
// The panel being busy has its own notice; any other failure says what went wrong.
const error = computed(() => readError.value && !panelBusy.busy.value
  ? readError.value.message
  : null)

// The columns menu: which columns to show. On a narrow screen (a wall tablet), a few of the less
// useful columns start hidden, so each item and what it's doing fit without scrolling; the menu
// still offers them.
const NARROW_HIDDEN: Record<string, string[]> = {
  zones: ['wiring', 'chime'],
  arcs: ['secondary_number', 'dial_attempts', 'report_areas'],
}
// The sidebar can take up more room than two columns. Measure the scrolling
// viewport so its collapse button and browser resizing give the same defaults.
const { width } = useElementSize(() => table.value?.$el)
// Changing columns can change row heights. Let the resize observer finish first.
const tableWidth = refDebounced(width, 30)
const phone = computed(() => tableWidth.value < 440)
// Wiring and Chime add two sortable headers alongside the live status.
// Preserve explicit column choices as the sidebar or viewport changes.
const compact = computed(() => tableWidth.value < (resource.value?.key === 'zones'
  ? 832
  : 780))
const bank = ref('*')
const userColumns = ref<Record<string, boolean>>({})
const columnVisibility = ref<Record<string, boolean>>({})
watch(() => resource.value?.key, () => {
  userColumns.value = {}
  bank.value = '*'
  assignedOnly.value = false
  sorting.value = []
})
watch([
  () => resource.value?.key,
  compact,
  phone,
  userColumns,
  targetKey,
], ([key]) => {
  const narrow = compact.value
  columnVisibility.value = {
    ...(narrow
      ? Object.fromEntries((NARROW_HIDDEN[key ?? ''] ?? []).map(k => [k, false]))
      : {}),
    ...(key === 'arcs'
      ? { reports: false, primary_number: !phone.value }
      : {}),
    ...(deviceKind.value
      ? { sounder: false }
      : {}),
    ...userColumns.value,
    ...(targetKey.value
      ? { [targetKey.value]: true }
      : {}),
  }
}, { immediate: true })

// Both layouts use the same columns, selection, filters and sort order.
// Below the width needed for those columns, put their values below the
// item name. Hidden accessors still let the narrow view sort by a code.
const summaryWidth: Record<string, number> = {
  zones: 660,
  areas: 660,
  suites: 490,
  users: 680,
  outputs: 560,
  keypads: 780,
  expanders: 670,
  control_timers: 720,
}
const hasSummary = computed(() => resource.value?.key === 'holidays' || !!summaryWidth[resource.value?.key ?? ''])
const stackSettings = computed(() => {
  // The optional sounder list needs room to wrap at word boundaries.
  const extra = deviceKind.value && columnVisibility.value.sounder !== false
    ? 180
    : 0
  return tableWidth.value < (summaryWidth[resource.value?.key ?? ''] ?? 0) + extra
})
const visibleFields = computed(() => reports.value || hasSummary.value
  ? tableFields.value.flatMap(([key, header]) => {
      const field = resource.value?.fields.find(f => f.key === key)
      return field && columnVisibility.value[key] !== false
        ? [
            { field, header },
          ]
        : []
    })
  : [])
const codeColumns = computed(() => reports.value
  ? visibleFields.value
  : [])
const settingSort = computed(() => [
  {
    value: resource.value?.names ? 'item' : 'number',
    label: resource.value?.names
      ? 'Output'
      : resource.value?.key === 'areas'
        ? 'Area'
        : 'Number',
    desc: false,
  },
  ...visibleFields.value.map(({ field, header }) => ({ value: field.key, label: header, desc: false })),
])
watch(settingSort, (options) => {
  const sort = sorting.value[0]?.id
  if (hasSummary.value && sort && !options.some(option => option.value === sort))
    sorting.value = []
})
// Allow 194px for the name, selection and row action, then 134px per
// code so the longest headings still fit. Very small screens always stack.
const stackCodes = computed(() => reports.value && tableWidth.value < Math.max(460, 194 + 134 * codeColumns.value.length))
const stacked = computed(() => stackCodes.value || stackSettings.value)
// Leave the pinned offsets alone. Save space between the other columns
// before switching to the stacked view. A pending badge must fit too.
const tightTable = computed(() => hasSummary.value && !stacked.value && tableWidth.value < 912)
const cellPadding = computed(() => tightTable.value
  ? 'not-data-[pinned=left]:px-2'
  : 'not-data-[pinned=left]:px-3 not-data-[pinned=left]:@max-md/table:px-2')
const tableVisibility = computed(() => stackSettings.value
  ? {
      ...Object.fromEntries(tableFields.value.map(([key]) => [key, false])),
      live: false,
    }
  : reports.value
    ? {
        ...columnVisibility.value,
        order: false,
        ...(stackCodes.value
          ? Object.fromEntries(tableFields.value.map(([key]) => [key, false]))
          : {}),
      }
    : columnVisibility.value)
const codeSort = computed(() => [
  { value: 'order', label: 'Panel order', desc: false },
  {
    value: 'item',
    label: resource.value?.key === 'zone_reports'
      ? 'Zone type'
      : 'Event',
    desc: false,
  },
  ...codeColumns.value.map(({ field, header }) => ({ value: field.key, label: header, desc: false })),
])
watch(codeColumns, () => {
  if (!reports.value)
    return
  // Clearing a linked field can remove the last visible code if
  // someone hid all the others while that field was pinned.
  if (!codeColumns.value.length && Object.keys(userColumns.value).length)
    userColumns.value = {}
  const sort = sorting.value[0]?.id
  if (sort && !codeSort.value.some(item => item.value === sort))
    sorting.value = []
  table.value?.$el.scrollTo(0, 0)
})
function chooseCodes(prefix: string) {
  clearFind()
  userColumns.value = Object.fromEntries(view.value.columns.map(([key]) => [
    key,
    key.startsWith(prefix),
  ]))
}
function showingCodes(prefix: string) {
  return view.value.columns.every(([key]) => key.startsWith(prefix) === (columnVisibility.value[key] !== false))
}

// A new read replaces the items: keep the open editor on the same item's new values.
watch(items, (list) => {
  if (selected.value)
    selected.value = list.find(i => i.number === selected.value!.number) ?? null
})
watch(() => resource.value?.key, () => {
  selected.value = null
  bulkOpen.value = false
  listOrder.value = 'section'
  changedOnly.value = false
  rowSelection.value = {}
  search.value = ''
  onlyInUse.value = !timers.value && !(setupSlot.value && targetKey.value)
})

watch([
  search,
  onlyInUse,
  resource,
  targetKey,
  assignedOnly,
  bank,
], () => table.value?.$el.scrollTo(0, 0))
watch(targetKey, (_, before) => {
  // Dropping a temporary column must also drop its sort.
  if (before && !tableFields.value.some(([key]) => key === before))
    table.value?.tableApi.getColumn(before)?.clearSorting()
})
function clearFind() {
  findSetting.value = ''
}

// Banks of items (outputs: Panel output 1, Digi output 3...) are grouped by bank.
const bankName = (name: string) => name.replace(/\s*\d+$/, '')
const bankOf = (r: Resource, n: number) => bankName(r.names?.[n - r.first] ?? '')
const grouped = computed(() => resource.value?.key === 'outputs' && !!resource.value.names)
const bankSearch = { 'aria-label': 'Find a bank', 'placeholder': 'Find a bank' }
const bankLabelText = computed(() => bank.value === '*'
  ? 'All banks'
  : `${bank.value}s`)
const bankItems = computed(() => {
  const r = resource.value
  const names = new Set(r?.names?.map(bankName))
  return [
    { label: 'All banks', value: '*' },
    ...Array.from(names, name => ({ label: `${name}s`, value: name })),
  ]
})
const grouping = computed(() => grouped.value
  ? ['bank']
  : [])
const { groupingOptions, expandedOptions, bankTableBody } = outputBankOptions<Item>()

// An area's options (kept per option, as lists of areas) get a tab on the area's own page.
const hasAreaOptions = computed(() => !!schema.value?.resources.some(r => r.key === 'area_options'))
// Timers and holidays are drawn above their table, unless it's being searched. The page then
// scrolls as a whole, instead of leaving the table a sliver.
const drawing = computed(() => {
  const key = resource.value?.key
  const drawn = key === 'control_timers'
    ? items.value.some(i => timerRuns(effective(key, i)))
    : key === 'holidays' && !showSetup.value && items.value.some(i => holidayDate(effective(key, i)))
  return drawn && !findSetting.value && !search.value && !short.value
    ? key
    : undefined
})
function openItem(number: number) {
  selected.value = items.value.find(i => i.number === number) ?? null
}
const areaTabs = computed(() => [
  { label: 'Area', icon: view.value.icon, slot: 'area' as const },
  { label: 'What’s watched', icon: 'i-lucide-grid-3x3', slot: 'coverage' as const },
  ...(hasAreaOptions.value
    ? [
        { label: 'Area options', icon: viewFor('area_options').icon, slot: 'options' as const },
      ]
    : []),
])
type TableItem = Item & { searchValues?: Item['values'], liveLabel?: string, linkedLabels?: Record<string, string> }
const shown = computed<TableItem[]>(() => {
  const inUse = view.value.inUse
  // TanStack caches accessor values per row. Rebuild the search index when a draft
  // or a live zone label changes while a filter is active.
  const subset = grouped.value && bank.value !== '*'
    ? items.value.filter(i => bankOf(resource.value!, i.number) === bank.value)
    : items.value
  const visible = onlyInUse.value && inUse
    ? subset.filter(i => inUse(i.values) || !!find(resource.value!.key, i.number))
    : subset
  if (exactNumber.value !== undefined)
    return visible.filter(i => i.number === exactNumber.value)
  if (reports.value && resource.value) {
    const r = resource.value
    return visible.flatMap((i) => {
      const values = effective(r.key, i)
      const labels = codeColumns.value.map(({ field }) => formatValue(field, values[field.key]))
      if ((assignedOnly.value && codeColumns.value.every(({ field }) => values[field.key] === 0))
        || !reportMatches(itemTitle(r, i.number, values), labels, search.value)) {
        return []
      }
      return [
        { ...i, searchValues: values },
      ]
    })
  }
  if ((!search.value && !(hasSummary.value && sorting.value.length)) || !resource.value)
    return visible
  const r = resource.value
  return visible.map((i) => {
    const draft = find(r.key, i.number)
    const z = r.key === 'zones' && state.value?.zones[String(i.number)]
    const searchValues = {
      ...i.values,
      ...draft?.after,
    }
    const linkedLabels = r.key === 'keypads'
      ? Object.fromEntries(r.fields.filter(f => f.option_names && f.kind === 'enum').map(f => [
          f.key,
          linked.reading(f, searchValues[f.key]),
        ]))
      : undefined
    return {
      ...i,
      searchValues,
      linkedLabels,
      liveLabel: z
        ? zoneLiveBadge(z).label
        : device(i.number)?.search ?? assignment(i.number),
    }
  })
})

// Native focus scrolling can leave a sort button behind the pinned columns.
// Only adjust keyboard focus so a pointer press never moves its target.
function revealSort(event: FocusEvent) {
  const button = event.currentTarget as HTMLButtonElement
  const viewport = table.value?.$el as HTMLElement | undefined
  if (!viewport || !button.matches(':focus-visible') || button.closest('th[data-pinned="left"]'))
    return
  const pins = viewport.querySelectorAll('thead th[data-pinned="left"]')
  const { left, right } = viewport.getBoundingClientRect()
  const start = pins[pins.length - 1]?.getBoundingClientRect().right ?? left
  const rect = button.getBoundingClientRect()
  if (rect.left < start + 4)
    viewport.scrollLeft += rect.left - start - 4
  else if (rect.right > right - 4)
    viewport.scrollLeft += rect.right - right + 4
}

function sortHeader(label: string) {
  return ({ column }: { column: Column<Item> }) => h(UButton, {
    'color': 'neutral',
    'variant': 'ghost',
    'size': 'sm',
    label,
    'class': [
      '-mx-2 -my-1 px-2 text-sm font-semibold',
      targetKey.value === column.id
        ? 'text-primary'
        : 'text-highlighted',
    ],
    'ui': {
      trailingIcon: 'size-3.5 text-muted',
      label: targetKey.value === column.id
        ? 'whitespace-normal text-start wrap-break-word'
        : resource.value?.names ? '@max-[23rem]/table:whitespace-normal text-start' : '',
      base: targetKey.value === column.id
        ? 'min-w-28 max-w-44 @max-[23rem]/table:max-w-32'
        : resource.value?.names ? '@max-[23rem]/table:max-w-28' : '',
    },
    'onFocus': revealSort,
    'trailingIcon': column.getIsSorted()
      ? (column.getIsSorted() === 'asc'
          ? 'i-lucide-arrow-up-narrow-wide'
          : 'i-lucide-arrow-down-wide-narrow')
      : 'i-lucide-arrow-up-down',
    'aria-label': `Sort by ${label}`,
    'onClick': () => {
      column.toggleSorting(column.getIsSorted() === 'asc')
      table.value?.$el.scrollTo({ top: 0 })
    },
  })
}

// The item's identity stays in view while the table scrolls sideways: the tick box, the number
// and (except on small phones) the name are pinned. Reports keep their event or zone type
// instead of a number. TanStack positions pins by the sizes of the columns before them,
// so those columns are kept to exactly their size: the tick box's cell is its 16 px left padding
// and the 16 px box, and the number's cell a fixed-width box inside 32 px of padding.
const SELECT_SIZE = 32
const numberWidth = computed(() => resource.value?.key === 'areas'
  ? { box: 'w-12', size: 80 } // fits the "Area" sort button
  : { box: 'w-9', size: 68 })
const hasNameColumn = computed(() => view.value.columns.some(([key]) => key === 'name')
  && !!resource.value?.fields.some(f => f.key === 'name'))
const pinned = computed(() => {
  if (stacked.value)
    return []
  const ids = canEdit.value
    ? ['select']
    : []
  if (resource.value?.names)
    return [...ids, 'item']
  return [
    ...ids,
    'number',
    ...(hasNameColumn.value && !phone.value
      ? ['name']
      : []),
  ]
})
const bankLabel = (row: any) => h('span', { class: 'whitespace-nowrap text-xs font-semibold uppercase tracking-wide text-muted' }, `${row.getValue('bank') ?? ''}s`)

const columns = computed<TableColumn<Item>[]>(() => {
  const r = resource.value
  if (!r)
    return []
  const checkboxUI = stacked.value
    ? { base: 'size-6', icon: 'size-4.5', root: '@max-md/table:ms-1' }
    : undefined
  const fieldColumns: TableColumn<Item>[] = tableFields.value.map(([key, header]) => ({
    field: r.fields.find(f => f.key === key),
    header,
  })).filter(c => !!c.field).map(({ field: f, header }) => ({
    id: f!.key,
    accessorFn: (i: TableItem) => {
      const values = i.searchValues ?? effective(r.key, i)
      if (r.key === 'holidays')
        return holidayReading(values).search
      if (r.key === 'control_timers') {
        const key = `${f!.key}_days`
        const days = timerDays(r.fields.find(field => field.key === key), values[key])
        return !days.active && values[f!.key] === 0
          ? days.search
          : `${formatValue(f!, values[f!.key])} ${days.search}`
      }
      if (r.key === 'outputs' && f!.key === 'function') {
        const preview = outputDraft(r, values, find(r.key, i.number)?.after)
        if (preview)
          return preview
      }
      if (r.key === 'users' && f!.key === 'type') {
        const preview = userPresetDraft(r, values, find(r.key, i.number)?.after)
        if (preview)
          return preview
      }
      if (applies(f!, values))
        return i.linkedLabels?.[f!.key] ?? formatValue(f!, values[f!.key])
      return f!.key === 'wiring' && values.wireless
        ? 'Wireless'
        : ''
    },
    header: sortHeader(header),
    enableSorting: true,
    cell: ({ row }: { row: any }) => {
      if (row.getIsGrouped())
        return ''
      const values = effective(r.key, row.original)
      if (!applies(f!, values)) {
        return f!.key === 'wiring' && row.original.values.wireless === true
          ? 'Wireless'
          : '—'
      }
      const shownValue = formatValue(f!, values[f!.key])
      const staged = changedReading(r.key, f!.key, find(r.key, row.original.number)?.after)
      const display = hasSummary.value
        ? h(SettingReading, {
            resource: r,
            field: f!,
            values,
            draft: find(r.key, row.original.number)?.after,
          })
        : reports.value
          ? h(ReportCode, { label: shownValue })
          : r.key === 'arcs'
            ? h(ArcSetting, {
                field: f!,
                fields: r.fields,
                values,
                highlight: staged || f!.key === targetKey.value,
              })
            : shownValue
      return staged
        ? h('span', { class: 'inline-flex flex-wrap items-center gap-1.5' }, [
            display,
            h(UBadge, {
              color: 'warning',
              variant: 'subtle',
              size: 'sm',
              label: 'Changed',
            }),
          ])
        : display
    },
    meta: {
      class: {
        td: f!.key === 'name'
          ? 'max-w-64 whitespace-normal wrap-anywhere text-highlighted'
          : f!.key === targetKey.value || r.key === 'arcs' || hasSummary.value
            ? 'max-w-64 whitespace-normal wrap-anywhere @max-[23rem]/table:max-w-32'
            : '',
      },
    },
  }))
  if (deviceKind.value || timers.value) {
    fieldColumns.splice(fieldColumns.findIndex(c => c.id === 'name') + 1, 0, {
      id: 'live',
      header: timers.value ? 'Assignments' : 'Network',
      meta: {
        class: {
          td: timers.value ? 'min-w-32 max-w-56 wrap-anywhere whitespace-normal' : 'min-w-28 max-w-40 whitespace-normal',
        },
      },
      accessorFn: (i: TableItem) => i.liveLabel ?? device(i.number)?.search ?? assignment(i.number) ?? '',
      enableSorting: false,
      cell: ({ row }) => timers.value
        ? h('span', { class: 'line-clamp-3' }, assignment(row.original.number))
        : h(DeviceReading, {
            reading: device(row.original.number)!,
          }),
    })
  }
  // Zones: what each sees right now, as on the overview, next to its name.
  if (r.key === 'zones') {
    fieldColumns.splice(fieldColumns.findIndex(c => c.id === 'name') + 1, 0, {
      id: 'live',
      header: 'Now',
      meta: {
        class: { td: 'min-w-24' },
      },
      accessorFn: (i: TableItem) => {
        if (i.liveLabel)
          return i.liveLabel
        const z = state.value?.zones[String(i.number)]
        return z
          ? zoneLiveBadge(z).label
          : ''
      },
      enableSorting: false,
      cell: ({ row }: { row: any }) => {
        const z = state.value?.zones[String(row.original.number)]
        if (!z)
          return '—'
        const b = zoneLiveBadge(z)
        return h(UBadge, { color: b.color, variant: 'subtle', label: b.label })
      },
    })
  }
  return [
    ...(reports.value
      ? [
          {
            id: 'order',
            header: 'Panel order',
            accessorFn: (i: Item) => i.number,
            enableGlobalFilter: false,
          },
        ]
      : []),
    ...(grouped.value
      ? [
          {
            id: 'bank',
            accessorFn: (i: Item) => bankOf(r, i.number) ?? '',
            header: 'Bank',
          },
        ]
      : []),
    ...(canEdit.value
      ? [
          {
            id: 'select',
            header: ({ table }: { table: any }) => h(UCheckbox, {
              // TanStack's getIsSomeRowsSelected counts hidden selections too.
              'modelValue': table.getIsAllRowsSelected() || (table.getFilteredSelectedRowModel().flatRows.length
                ? 'indeterminate'
                : false),
              'disabled': !table.getFilteredRowModel().flatRows.length,
              'ui': checkboxUI,
              'aria-label': 'Choose all visible rows',
              'onUpdate:modelValue': (v: boolean | 'indeterminate') => table.toggleAllRowsSelected(!!v),
            }),
            cell: ({ row }: { row: any }) => row.getIsGrouped()
              ? ''
              : h(UCheckbox, {
                  'ui': checkboxUI,
                  'modelValue': row.getIsSelected(),
                  'aria-label': `Choose ${itemTitle(r, row.original.number, row.original.values)}`,
                  'onUpdate:modelValue': (v: boolean | 'indeterminate') => row.toggleSelected(!!v),
                  'onClick': (e: Event) => e.stopPropagation(),
                }),
            enableSorting: false,
            enableHiding: false,
            size: SELECT_SIZE,
            meta: {
              class: { th: 'w-8', td: 'w-8' },
            },
          },
        ]
      : []),
    r.names
      ? {
          id: 'item',
          accessorFn: (i: Item) => itemTitle(r, i.number, i.values),
          header: reports.value
            ? sortHeader(r.key === 'zone_reports'
                ? 'Zone type'
                : 'Event')
            : sortHeader('Output'),
          ...(grouped.value
            ? {
                sortingFn: (a: { original: Item }, b: { original: Item }) => a.original.number - b.original.number,
              }
            : {}),
          cell: ({ row }: { row: any }) => row.getIsGrouped()
            ? bankLabel(row)
            : itemTitle(r, row.original.number, row.original.values),
          enableHiding: false,
          meta: {
            class: {
              th: '@max-[23rem]/table:ps-3',
              td: stacked.value ? 'whitespace-normal wrap-anywhere text-highlighted ps-3 pe-1' : 'text-highlighted @max-md/table:min-w-36 @max-md/table:max-w-36 @max-md/table:whitespace-normal @max-[23rem]/table:min-w-30 @max-[23rem]/table:max-w-30 @max-[23rem]/table:ps-3 @max-[23rem]/table:pe-2',
            },
          },
        }
      : {
          id: 'number',
          accessorKey: 'number',
          enableSorting: true,
          header: (ctx: { column: Column<Item> }) => h('div', { class: numberWidth.value.box }, [
            sortHeader(r.key === 'areas'
              ? 'Area'
              : '#')(ctx),
          ]),
          cell: ({ row }: { row: any }) => h('div', {
            class: ['truncate', numberWidth.value.box],
          }, String(r.key === 'areas'
            ? areaLetter(row.original.number)
            : row.original.number)),
          size: numberWidth.value.size,
          enableHiding: false,
          meta: {
            class: {
              td: stackSettings.value ? 'ps-3 pe-1' : 'tabular-nums text-highlighted',
            },
          },
        },
    ...fieldColumns,
    {
      id: 'open',
      header: () => h('span', { class: 'sr-only' }, 'Open settings'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        if (row.getIsGrouped())
          return ''
        const draft = find(r.key, row.original.number)
        const marked = stacked.value || (phone.value && r.key === 'arcs' && draft?.after.protocol !== undefined && columnVisibility.value.protocol !== false)
        if (draft && !marked && tightTable.value) {
          return h(UBadge, {
            'icon': 'i-lucide-pencil',
            'aria-label': 'Pending',
            'title': 'Pending',
            'color': 'warning',
            'variant': 'subtle',
            'size': 'sm',
          })
        }
        return draft && !marked
          ? h(UBadge, { label: 'Pending', color: 'warning', variant: 'subtle' })
          : h(UIcon, { name: 'i-lucide-chevron-right', class: 'block size-4 text-dimmed' })
      },
      meta: {
        class: { td: 'w-8' },
      },
    },
  ]
})

const columnItems = computed(() => resource.value?.key === 'holidays'
  ? []
  : tableFields.value
      .filter(([key]) => resource.value?.fields.some(f => f.key === key))
      .map(([key, header]) => ({
        label: header,
        type: 'checkbox' as const,
        checked: columnVisibility.value[key] !== false,
        disabled: targetKey.value === key || (timers.value && visibleFields.value.length === 1 && visibleFields.value[0]?.field.key === key) || (codeColumns.value.length === 1 && codeColumns.value[0]?.field.key === key),
        description: targetKey.value === key
          ? 'Shown for this search'
          : undefined,
        onUpdateChecked: (v: boolean) => (userColumns.value = { ...userColumns.value, [key]: v }),
        onSelect: (e: Event) => e.preventDefault(),
      })))

const related = useCommunicationsLinks()
// A second menu beside this one can fall outside the screen on a phone.
const moreItems = computed(() => [
  [
    {
      label: 'Read again',
      description: tableWidth.value < 480 || ticked.value.length
        ? readNote.value || undefined
        : undefined,
      icon: 'i-lucide-refresh-cw',
      disabled: loading.value,
      onSelect: () => void readAgain(),
    },
  ],
  [
    { label: 'Columns', type: 'label' as const },
    ...columnItems.value,
  ],
  ...((reports.value || resource.value?.key === 'arcs') && related.value.length
    ? [
        [
          { label: 'Related settings', type: 'label' as const },
          ...related.value,
        ],
      ]
    : []),
])

const editorOpen = computed({
  get: () => !!selected.value,
  set: (v) => {
    if (!v) {
      selected.value = null
      if (route.query.item) {
        void router.replace({
          query: { ...route.query, item: undefined },
        })
      }
    }
  },
})
function open(_e: Event, row: { original: Item, getIsGrouped: () => boolean }) {
  if (!row.getIsGrouped())
    selected.value = row.original
}
// The Overview may have already cached these items. Follow the link on mount,
// even when no further read is needed, and close on browser Back.
watch([
  items,
  () => route.query.item,
  () => route.query.field,
], ([list, item], [, previousItem]) => {
  if (item)
    selected.value = list.find(i => i.number === Number(item)) ?? null
  else if (previousItem)
    selected.value = null
}, { immediate: true })
const noun = computed(() => resource.value
  ? resourceLabel(resource.value).toLowerCase()
  : '')
const emptyTitle = computed(() => {
  if (loading.value)
    return 'Reading the panel…'
  if (panelBusy.busy.value)
    return 'Waiting for the panel…'
  if (error.value)
    return 'Nothing to show until the panel can be read'
  if (reports.value && assignedOnly.value && !search.value)
    return 'No codes assigned in these columns'
  if (grouped.value && bank.value !== '*')
    return search.value ? 'No matching outputs in this bank' : 'No outputs in use in this bank'
  if (search.value) {
    return resource.value?.key === 'arcs'
      ? 'No matching ARCs'
      : `No matching ${noun.value}`
  }
  return view.value.empty && onlyInUse.value
    ? view.value.empty
    : `No ${noun.value}`
})
const editorTitle = computed(() => {
  if (!selected.value || !resource.value)
    return ''
  const name = device(selected.value.number)?.name
  const title = itemTitle(resource.value, selected.value.number, selected.value.values)
  return name
    ? `${title} · ${name}`
    : title
})
const searchLabel = computed(() => resource.value?.key === 'arcs'
  ? 'Search ARCs'
  : `Search ${noun.value}`)
const placeholder = computed(() => reports.value
  ? resource.value?.key === 'zone_reports'
    ? 'Zone type or code'
    : 'Event or code'
  : tableWidth.value < 600
    ? 'Search'
    : searchLabel.value)
</script>

<template>
  <PagePanel
    :id="`settings-${String(route.params.resource)}`"
    requires="schema"
    :fit-table="!!resource && !single && !drawing"
    :title="resource ? resourceLabel(resource) : 'Settings'"
    :icon="view.icon"
    :description="((reports || grouped || timers) && short) || (showSetup && resource?.key !== 'arcs') ? undefined : findSetting && !single ? 'Select a row to view the matching setting.' : view.description"
  >
    <template v-if="timers && !findSetting && !short" #description>
      {{ view.description }}
      <ULink class="text-primary underline underline-offset-2" to="/settings/holidays">
        Holiday dates
      </ULink>
    </template>
    <template v-else-if="deviceKind && !findSetting && !short" #description>
      {{ view.description }}
      <ULink class="text-primary underline underline-offset-2" to="/diagnostics#Network-devices">
        Network diagnostics
      </ULink>
    </template>
    <template v-if="resource && !showSetup" #filters>
      <SettingTools v-if="fullList" v-model:filter="findSetting" v-model:changed="changedOnly" :links="listLinks" :matches="matchesCount" :numbered="numberedList" :messages="resource.key === 'messages'" />
      <FilterInput v-else-if="single" v-model="findSetting" label="Find a setting" />
      <template v-else>
        <FilterInput v-model="search" :label="searchLabel" :placeholder="placeholder" :class="reports ? 'basis-44' : 'basis-28'" />
        <UBadge
          v-if="findSetting"
          color="primary"
          variant="subtle"
          :label="`Setting: ${targetField ? fieldLabel(targetField) : findSetting}`"
          class="order-last min-w-0 max-w-full" :ui="{ label: 'whitespace-normal wrap-anywhere' }"
        >
          <template #trailing>
            <UButton icon="i-lucide-x" size="xs" color="primary" variant="link" class="-my-1 p-0" aria-label="Show every setting" @click="clearFind" />
          </template>
        </UBadge>
        <USwitch v-if="view.inUse" v-model="onlyInUse" :label="view.inUseLabel" class="shrink-0" :class="{ '@max-[26rem]/panel:order-last @max-[26rem]/panel:basis-full': resource.key === 'arcs' }" />
      </template>
    </template>
    <template v-if="resource" #actions>
      <span v-if="readNote && !ticked.length" class="hidden text-xs text-muted whitespace-nowrap" :class="fullList ? '@min-[44rem]/panel:inline' : '@lg/panel:inline'" role="status">{{ readNote }}</span>
      <template v-if="ticked.length">
        <UButton v-if="ticked.length > 1" id="bulk-edit-trigger" icon="i-lucide-pencil" :label="`Edit ${ticked.length} together`" @click="bulkOpen = true" />
        <UBadge v-else color="neutral" variant="subtle" label="1 selected" role="status" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-x" label="Clear" aria-label="Clear selection" @click="rowSelection = {}" />
      </template>
      <UButton v-else-if="free && !showSetup && !findSetting" icon="i-lucide-plus" :aria-label="view.add" @click="selected = free">
        <span class="@md/panel:hidden">{{ resource.key === 'arcs' ? 'Set up' : 'Add' }}</span>
        <span class="hidden @md/panel:inline">{{ view.add }}</span>
      </UButton>
      <UDropdownMenu v-if="!showSetup && compact && !single && columnItems.length" :items="moreItems" :modal="false" :content="{ align: 'end' }" :ui="{ content: 'min-w-44', item: 'py-2' }">
        <UButton color="neutral" variant="outline" icon="i-lucide-ellipsis" label="More" aria-label="More table actions" class="@max-md/panel:px-1.5" :ui="{ label: 'hidden @md/panel:inline' }" />
      </UDropdownMenu>
      <template v-else>
        <UDropdownMenu v-if="!showSetup && !single && columnItems.length" :items="columnItems" :modal="false" :content="{ align: 'end' }">
          <UButton color="neutral" variant="outline" icon="i-lucide-columns-3" label="Columns" />
        </UDropdownMenu>
        <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read these settings from the panel" :loading="loading" @click="readAgain" />
      </template>
    </template>

    <div v-if="drafts.length && resource && (resource.key !== 'arcs' || search)" class="flex flex-wrap gap-2">
      <UButton
        v-for="draft in drafts" :key="draft.number" variant="subtle" icon="i-lucide-pencil"
        :label="`Continue ${itemTitle(resource, draft.number, effective(resource.key, draft))}`" @click="selected = draft"
      />
    </div>
    <UEmpty v-if="!resource" :loading="!schema" icon="i-lucide-settings" :title="schema ? 'No such setting' : 'Loading…'" />
    <template v-else>
      <UAlert
        v-if="unconfirmed"
        color="neutral"
        variant="subtle"
        icon="i-lucide-lock"
        title="Read only"
        description="These settings were identified using the installation manual. Changes haven’t been verified at the keypad yet."
      />

      <UAlert
        v-if="otherFirmware"
        color="neutral"
        variant="subtle"
        icon="i-lucide-lock"
        title="Read only on this firmware"
        :description="`Where these settings live was checked on other firmware than this panel's (${schema?.firmware}). They're shown as read, but can't be changed here until they're checked on it.`"
      />
      <UAlert
        v-else-if="unchecked"
        color="neutral"
        variant="subtle"
        icon="i-lucide-circle-help"
        title="Not checked on this model"
        description="Settings marked so were placed on this model from Wintex's own tables, not checked on one by changing them at the keypad. They're read-only unless the alarm service is set to allow changing unchecked settings."
      />

      <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" :title="items.length ? 'Couldn\'t read the panel again: showing the last read' : 'Couldn\'t read the panel'" :description="error" />

      <CommunicationsLinks v-if="(resource.key === 'comms' || (resource.key === 'arcs' && (showSetup || !compact))) && !findSetting" />
      <SettingLayout v-if="single" :links="listLinks">
        <UCard>
          <div v-if="!items[0]">
            <div v-if="loading" class="space-y-6">
              <USkeleton v-for="n in 4" :key="n" class="h-16" />
            </div>
            <UEmpty
              v-else
              :icon="panelBusy.busy.value ? 'i-lucide-hourglass' : 'i-lucide-circle-x'"
              :description="panelBusy.busy.value ? 'Waiting for the panel…' : 'Nothing to show until the panel can be read.'"
              variant="naked"
            />
          </div>
          <CommunicationsEditor v-else-if="resource.key === 'comms'" :resource="resource" :item="items[0]" :filter="findSetting" />
          <template v-else>
            <URadioGroup
              v-if="numberedList && !findSetting && !changedOnly"
              v-model="listOrder" aria-label="List order" orientation="horizontal" variant="table" indicator="hidden" size="sm"
              :items="[{ label: 'By section', value: 'section' }, { label: 'Keypad order', value: 'keypad' }]"
              class="mb-5" :ui="{ item: 'px-3 py-2' }"
            />
            <ItemEditor
              :resource="resource" :item="items[0]" :filter="findSetting" :only-changed="changedOnly"
              :list-order="listOrder" section-heading="h2" @clear="clearFind"
            />
          </template>
        </UCard>
      </SettingLayout>

      <UEmpty
        v-else-if="showSetup"
        :icon="view.icon" :title="view.empty"
        :description="resource.key === 'holidays' ? view.description : resource.key === 'suites' ? 'An arm suite lets you arm several areas together. Select at least one area for each suite.' : `All ${items.length} ARC protocols are disabled. You can still view the stored settings.`"
        class="shrink-0"
      >
        <template #actions>
          <UButton v-if="free" icon="i-lucide-plus" :label="resource.key === 'arcs' ? `Set up ARC ${free.number}` : view.add" @click="selected = free" />
          <UButton icon="i-lucide-eye" :label="resource.key === 'suites' ? 'Show all suites' : resource.key === 'holidays' ? 'Show all slots' : 'Show all ARCs'" color="neutral" variant="outline" @click="showAllSlots" />
        </template>
      </UEmpty>
      <TimerWeek v-if="drawing === 'control_timers'" :items="items" :assignment="assignment" @select="openItem" />
      <HolidayCalendar v-else-if="drawing === 'holidays'" :items="items" @select="openItem" />
      <UCard v-if="!single && !showSetup" :ui="listTableCardUI">
        <div v-if="hiddenSelections.size" class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-default bg-warning/5 px-3 py-2 text-sm">
          <span role="status" class="inline-flex items-center gap-2">
            <UIcon name="i-lucide-list-filter" class="shrink-0 text-warning" />
            <span>{{ hiddenSelections.size }} of {{ ticked.length }} hidden<span class="hidden @xs/panel:inline"> by filters</span></span>
          </span>
          <UButton color="neutral" variant="outline" size="sm" label="Deselect hidden" @click="deselectHidden" />
        </div>
        <div v-if="grouped" class="flex flex-wrap items-center justify-between gap-2 border-b border-default p-3 short:py-1.5">
          <USelectMenu
            v-model="bank" :items="bankItems" value-key="value" :aria-label="`Output bank · ${bankLabelText}`"
            :search-input="bankSearch"
            icon="i-lucide-list-filter" size="sm" class="min-w-0 flex-1 max-w-60"
            :ui="{ content: 'min-w-56', itemLabel: 'whitespace-normal' }"
          />
          <UButton
            to="/diagnostics#Outputs" label="Live outputs" aria-label="Live outputs in Diagnostics"
            icon="i-lucide-activity" trailing-icon="i-lucide-arrow-right" color="neutral" variant="ghost" size="sm"
            :ui="{ label: 'hidden @min-[24rem]/panel:inline', trailingIcon: 'hidden @min-[24rem]/panel:block' }"
          />
        </div>
        <div v-if="reports" class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-default p-3 short:py-1.5">
          <UFieldGroup size="sm" role="group" aria-label="Report code columns" class="@max-[33rem]/panel:w-full @max-[33rem]/panel:*:flex-1 @max-[33rem]/panel:*:justify-center">
            <UButton
              v-for="set in reportSets" :key="set.key" :label="set.label"
              :aria-pressed="showingCodes(set.key)"
              :color="showingCodes(set.key) ? 'primary' : 'neutral'"
              :variant="showingCodes(set.key) ? 'soft' : 'outline'"
              @click="chooseCodes(set.key)"
            />
          </UFieldGroup>
          <div class="flex flex-1 items-center justify-between gap-3">
            <USwitch v-model="assignedOnly" label="Assigned only" class="shrink-0" size="sm" />
            <div class="flex items-center gap-1">
              <span role="status" class="text-xs whitespace-nowrap text-muted tabular-nums">{{ shown.length }} of {{ items.length }}</span>
              <UPopover :content="short && tableWidth > 460 ? { side: 'left', align: 'center' } : { align: 'end' }">
                <UButton color="neutral" variant="ghost" size="sm" aria-label="About report codes" icon="i-lucide-circle-help" />
                <template #content>
                  <div
                    role="region" aria-label="Report code help" tabindex="0"
                    class="max-h-[var(--reka-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] space-y-2 overflow-auto rounded-md p-4 text-sm focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <p>{{ view.description }}</p>
                    <p>Contact ID uses the same code for the event and its restore. SIA has separate codes.</p>
                    <p>Search by name, three-digit Contact ID code or two-letter SIA code in capitals. <strong>Assigned only</strong> shows rows with a code in at least one visible column.</p>
                  </div>
                </template>
              </UPopover>
            </div>
          </div>
          <UDropdownMenu v-if="!compact && related.length" :items="related" :modal="false" :content="{ align: 'end' }">
            <UButton color="neutral" variant="outline" label="Related settings" size="sm" trailing-icon="i-lucide-chevron-down" />
          </UDropdownMenu>
        </div>
        <UTable
          ref="table"
          v-model:row-selection="rowSelection"
          v-model:sorting="sorting"
          :global-filter="reports || exactNumber !== undefined ? '' : search.trim()"
          :column-visibility="tableVisibility"
          :expanded="grouped ? true : undefined"
          tabindex="0"
          role="region"
          :aria-label="resourceLabel(resource)"
          class="table-scroll scroll-pt-14 focus-visible:-outline-offset-2"
          :class="{ '@max-[25rem]/panel:scroll-pt-24': resource.names }"
          :data="shown"
          :columns="columns"
          :grouping="grouping"
          :grouping-options="groupingOptions"
          :expanded-options="expandedOptions"
          :get-row-id="(i: Item) => String(i.number)"
          :column-pinning="{ left: pinned }"
          :loading="loading && !items.length"
          sticky
          :ui="{
            tr: 'group/row cursor-pointer data-[selected=true]:bg-elevated',
            tbody: ['[&>tr]:data-[selectable=true]:hover:bg-elevated', bankTableBody],
            th: [cellPadding, stacked && 'py-2 short:py-1.5'],
            td: [
              cellPadding,
              'empty:p-0 @max-[23rem]/table:last:px-1',
              '@max-md/table:max-w-44 @max-md/table:whitespace-normal @max-md/table:wrap-break-word',
              resource.names && !stacked && 'max-w-52 whitespace-normal',
              reports && 'align-top py-3 short:py-2',
              stacked && 'whitespace-normal max-w-none py-3 short:py-2',
            ],
          }"
          :meta="{ class: { tr: (row: any) => row.getIsGrouped() ? 'cursor-default hover:bg-transparent' : '' } }"
          @scroll.passive="updatePinnedDivider"
          @select="open"
        >
          <template v-if="stackSettings" #number-header>
            <ReadingSort v-model="sorting" :items="settingSort" :label="`Sort ${noun} by`" />
          </template>
          <template v-if="stackSettings" #number-cell="{ row }">
            <SettingSummary
              :resource="resource" :number="row.original.number"
              :columns="visibleFields" :values="effective(resource.key, row.original)"
              :draft="find(resource.key, row.original.number)?.after" :target="targetKey"
              :zone="resource.key === 'zones' ? state?.zones[String(row.original.number)] : undefined"
              :device="device(row.original.number)" :assignment="assignment(row.original.number)"
            />
          </template>
          <template v-if="stacked && resource.names" #item-header>
            <ReadingSort v-model="sorting" :items="stackCodes ? codeSort : settingSort" :label="stackCodes ? 'Sort report codes by' : 'Sort outputs by'" />
          </template>
          <template v-if="stacked && resource.names" #item-cell="{ row }">
            <span v-if="row.getIsGrouped()" class="text-xs font-semibold tracking-wide text-muted uppercase">{{ row.getValue('bank') }}s</span>
            <SettingSummary
              v-else-if="stackSettings" :resource="resource" :number="row.original.number"
              :columns="visibleFields" :values="effective(resource.key, row.original)"
              :draft="find(resource.key, row.original.number)?.after" :target="targetKey"
            />
            <ReportSummary
              v-else
              :title="itemTitle(resource, row.original.number, row.original.values)"
              :columns="codeColumns" :values="effective(resource.key, row.original)"
              :draft="find(resource.key, row.original.number)?.after" :target="targetKey"
            />
          </template>
          <template #empty>
            <UEmpty
              :icon="panelBusy.busy.value ? 'i-lucide-hourglass' : error ? 'i-lucide-circle-x' : search ? 'i-lucide-search-x' : view.icon"
              :title="emptyTitle"
              variant="naked"
            >
              <template v-if="!loading && !panelBusy.busy.value && !error && (search || assignedOnly || bank !== '*' || (view.inUse && onlyInUse))" #actions>
                <UButton v-if="grouped && bank !== '*'" size="sm" icon="i-lucide-list-filter" label="Show all banks" color="neutral" variant="outline" @click="bank = '*'" />
                <UButton v-if="reports && !showingCodes('')" size="sm" icon="i-lucide-columns-3" label="Show all codes" color="neutral" variant="outline" @click="chooseCodes('')" />
                <UButton v-if="assignedOnly" size="sm" icon="i-lucide-eye" label="Include unassigned" color="neutral" variant="outline" @click="assignedOnly = false" />
                <UButton v-if="search" size="sm" icon="i-lucide-x" label="Reset search" color="neutral" variant="outline" @click="search = ''" />
                <UButton v-if="view.inUse && onlyInUse" size="sm" icon="i-lucide-eye" :label="grouped ? 'Include unused' : search ? 'Search all rows' : 'Show all'" color="neutral" variant="outline" @click="onlyInUse = false" />
              </template>
            </UEmpty>
          </template>
        </UTable>
      </UCard>

      <USlideover
        v-model:open="bulkOpen"
        :title="`Edit ${tickedItems.length} ${noun}`"
        :description="resource.key === 'users' ? 'Edit shared settings here. Change codes individually.' : 'Edits apply to all selected items. Review before sending.'"
        :ui="{ content: 'sm:max-w-xl' }"
      >
        <template #body>
          <BulkEditor v-if="bulkOpen" :resource="resource" :items="tickedItems" :hidden="hiddenSelections" />
        </template>
        <template #footer>
          <div class="flex w-full flex-wrap items-center justify-end gap-2">
            <UButton color="neutral" variant="outline" label="Done" @click="bulkOpen = false" />
            <UButton v-if="count" icon="i-lucide-git-compare" :label="`Review all (${count})`" @click="reviewBulk" />
          </div>
        </template>
      </USlideover>

      <USlideover
        v-model:open="editorOpen"
        :title="editorTitle"
        :description="resource.key === 'users' ? 'Settings are staged. Code changes take effect immediately.' : 'Changes are staged until you review and send them.'"
        :ui="{ content: 'sm:max-w-xl' }"
      >
        <template #body>
          <UTabs
            v-if="selected && resource.key === 'areas'"
            :items="areaTabs"
            variant="link"
            class="@container/area-tabs"
            :ui="{ leadingIcon: 'hidden @min-[25rem]/area-tabs:block', trigger: '@max-[25rem]/area-tabs:px-1.5 @max-[25rem]/area-tabs:text-xs', label: 'whitespace-normal' }"
          >
            <template #area>
              <ItemEditor :resource="resource" :item="selected" :filter="findSetting" class="pt-4" @clear="clearFind" />
            </template>
            <template #coverage>
              <PartArmCoverage :area="selected.number" preview class="pt-4" />
            </template>
            <template #options>
              <AreaOptions :area="selected.number" class="pt-4" />
            </template>
          </UTabs>
          <ItemEditor v-else-if="selected" :resource="resource" :item="selected" :filter="findSetting" :assignment="assignment(selected.number)" @clear="clearFind" />
        </template>
      </USlideover>
    </template>
  </PagePanel>
</template>
