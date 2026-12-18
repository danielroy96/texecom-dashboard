<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Column } from '@tanstack/vue-table'
import type { Item, Resource } from '~/utils/types'
import { getGroupedRowModel } from '@tanstack/vue-table'

// One kind of setting (zones, users...), built from the service's schema: a table of every
// item, and an editor for the one you pick. A panel-wide list (System timers...) has one item,
// shown as its editor.

const route = useRoute()
const router = useRouter()
const { schema, state } = usePanel()
const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const UCheckbox = resolveComponent('UCheckbox')
const UIcon = resolveComponent('UIcon')
const { api } = useApi()
const { current, find, savedAt } = useChanges()

const resource = computed<Resource | undefined>(() => schema.value?.resources.find(r => r.key === route.params.resource))
const view = computed(() => viewFor(String(route.params.resource)))
const items = ref<Item[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const onlyInUse = ref(true)
const selected = ref<Item | null>(null)
const single = computed(() => resource.value?.count === 1)

// Rows ticked for editing together (the table's own row selection, by item number).
const rowSelection = ref<Record<string, boolean>>({})
const ticked = computed(() => Object.keys(rowSelection.value).filter(k => rowSelection.value[k]).map(Number))
const tickedItems = computed(() => items.value.filter(i => ticked.value.includes(i.number)))
const bulkOpen = ref(false)

const canEdit = computed(() => !!resource.value?.fields.some(f => f.writable && f.kind !== 'text' && f.kind !== 'secret'))
// "Add a user": the first one not in use, opened for editing.
const free = computed(() => {
  const inUse = view.value.inUse
  return view.value.add && inUse && resource.value?.fields.some(f => f.writable)
    ? items.value.find(i => !inUse(i.values) && !(resource.value?.key === 'users' && i.number <= 1))
    : undefined
})

// Two filters: the rows (search the table), and a setting by name (⌘K's ?find, or the search
// on a one-item page), which narrows the editor to that setting.
const search = ref('')
const findSetting = ref('')
// When nothing on the page has been checked against the panel, say so once (it's read-only).
const unconfirmed = computed(() => !!resource.value && resource.value.fields.every(f => f.status === 'inferred'))
// On firmware the map wasn't made for, nothing can be changed; on a model it was placed on from
// Wintex's tables, only when the service allows unverified writes.
const otherFirmware = computed(() => schema.value?.match === 'compatible')
const unchecked = computed(() => !otherFirmware.value && !schema.value?.writes_unverified
  && !!resource.value?.fields.some(f => f.status === 'derived'))

const panelBusy = usePanelBusy(() => load())

// The columns menu: which columns to show. On a narrow screen (a wall tablet), a few of the less
// useful columns start hidden, so each item and what it's doing fit without scrolling; the menu
// still offers them.
const NARROW_HIDDEN: Record<string, string[]> = {
  zones: ['wiring', 'chime'],
  users: ['keyfob'],
}
const columnVisibility = ref<Record<string, boolean>>({})
watch(() => resource.value?.key, (key) => {
  const narrow = !window.matchMedia('(min-width: 1024px)').matches
  columnVisibility.value = narrow
    ? Object.fromEntries((NARROW_HIDDEN[key ?? ''] ?? []).map(k => [k, false]))
    : {}
}, { immediate: true })

async function load(fresh = false) {
  if (!resource.value)
    return
  loading.value = true
  try {
    const res = await api<{ items: Item[] }>(`config/${resource.value.key}${fresh ? '?fresh=1' : ''}`)
    items.value = res.items
    if (selected.value)
      selected.value = res.items.find(i => i.number === selected.value!.number) ?? null
    error.value = null
    panelBusy.clear()
  }
  catch (err) {
    if (panelBusy.handle(err))
      error.value = null
    else
      error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}
watch(resource, () => {
  items.value = []
  selected.value = null
  rowSelection.value = {}
  search.value = ''
  findSetting.value = String(route.query.find ?? '')
  void load()
}, { immediate: true })

watch(savedAt, () => load(true)) // show what the panel now holds
watch(() => route.query.find, f => (findSetting.value = String(f ?? '')))
function clearFind() {
  findSetting.value = ''
  if (route.query.find) {
    void router.replace({
      query: { ...route.query, find: undefined },
    })
  }
}

// An area's options (kept per option, as lists of areas) get a tab on the area's own page.
const hasAreaOptions = computed(() => !!schema.value?.resources.some(r => r.key === 'area_options'))
const shown = computed(() => {
  const inUse = view.value.inUse
  return onlyInUse.value && inUse
    ? items.value.filter(i => inUse(i.values))
    : items.value
})

// Banks of items (outputs: Panel output 1, Digi output 3...) are grouped by bank.
const bankOf = (r: Resource, n: number) => r.names?.[n - r.first]?.replace(/\s*\d+$/, '')
const grouped = computed(() => !!resource.value?.names)
const grouping = computed(() => grouped.value
  ? ['bank']
  : [])
const expanded = ref<true | Record<string, boolean>>(true)
const groupingOptions = {
  getGroupedRowModel: getGroupedRowModel(),
  groupedColumnMode: 'remove' as const,
}
// Every bank stays open: loading the rows mustn't fold them away.
const expandedOptions = { autoResetExpanded: false }

function sortHeader(label: string) {
  return ({ column }: { column: Column<Item> }) => h(UButton, {
    'color': 'neutral',
    'variant': 'ghost',
    'size': 'xs',
    label,
    'class': '-mx-2',
    'trailingIcon': column.getIsSorted()
      ? (column.getIsSorted() === 'asc'
          ? 'i-lucide-arrow-up-narrow-wide'
          : 'i-lucide-arrow-down-wide-narrow')
      : 'i-lucide-arrow-up-down',
    'aria-label': `Sort by ${label}`,
    'onClick': () => column.toggleSorting(column.getIsSorted() === 'asc'),
  })
}

// The item's identity stays in view while the table scrolls sideways: the tick box, the number
// and the name are pinned. TanStack places each pinned column by the sizes of those before it,
// so those columns are kept to exactly their size: the tick box's cell is its 16 px left padding
// and the 16 px box, and the number's cell a fixed-width box inside 32 px of padding.
const SELECT_SIZE = 32
const numberWidth = computed(() => resource.value?.key === 'areas'
  ? { box: 'w-12', size: 80 } // fits the "Area" sort button
  : { box: 'w-9', size: 68 })
const hasNameColumn = computed(() => view.value.columns.some(([key]) => key === 'name')
  && !!resource.value?.fields.some(f => f.key === 'name'))
const pinned = computed(() => {
  const ids = canEdit.value
    ? ['select']
    : []
  if (resource.value?.names)
    return [...ids, 'item']
  return [
    ...ids,
    'number',
    ...(hasNameColumn.value
      ? ['name']
      : []),
  ]
})
const bankLabel = (row: any) => h('span', { class: 'whitespace-nowrap text-xs font-semibold uppercase tracking-wide text-muted' }, `${row.getValue('bank') ?? ''}s`)

const columns = computed<TableColumn<Item>[]>(() => {
  const r = resource.value
  if (!r)
    return []
  const fieldColumns: TableColumn<Item>[] = view.value.columns.map(([key, header]) => ({
    field: r.fields.find(f => f.key === key),
    header,
  })).filter(c => !!c.field).map(({ field: f, header }) => ({
    id: f!.key,
    accessorFn: (i: Item) => applies(f!, i.values)
      ? formatValue(f!, current(r.key, i, f!.key))
      : '',
    header: sortHeader(header),
    cell: ({ row }: { row: any }) => {
      if (row.getIsGrouped())
        return ''
      if (!applies(f!, row.original.values)) {
        return f!.key === 'wiring' && row.original.values.wireless === true
          ? 'Wireless'
          : '—'
      }
      const shownValue = formatValue(f!, current(r.key, row.original, f!.key))
      const staged = find(r.key, row.original.number)?.after[f!.key] !== undefined
      return staged
        ? h('span', { class: 'inline-flex items-center gap-1.5' }, [
            shownValue,
            h(UBadge, {
              color: 'warning',
              variant: 'subtle',
              size: 'sm',
              label: 'Changed',
            }),
          ])
        : shownValue
    },
    ...(f!.key === 'name'
      ? {
          meta: {
            class: { td: 'text-highlighted' },
          },
        }
      : {}),
  }))
  // Zones: what each sees right now, as on the overview, next to its name.
  if (r.key === 'zones') {
    fieldColumns.splice(fieldColumns.findIndex(c => c.id === 'name') + 1, 0, {
      id: 'live',
      header: 'Now',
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
              'modelValue': table.getIsSomeRowsSelected()
                ? 'indeterminate'
                : table.getIsAllRowsSelected(),
              'aria-label': 'Choose all',
              'onUpdate:modelValue': (v: boolean | 'indeterminate') => table.toggleAllRowsSelected(!!v),
            }),
            cell: ({ row }: { row: any }) => row.getIsGrouped()
              ? ''
              : h(UCheckbox, {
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
          header: 'Output',
          cell: ({ row }: { row: any }) => row.getIsGrouped()
            ? bankLabel(row)
            : itemTitle(r, row.original.number, row.original.values),
          enableHiding: false,
          meta: {
            class: { td: 'whitespace-nowrap text-highlighted' },
          },
        }
      : {
          id: 'number',
          accessorKey: 'number',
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
            class: { td: 'tabular-nums text-highlighted' },
          },
        },
    ...fieldColumns,
    {
      id: 'open',
      header: '',
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }: { row: any }) => row.getIsGrouped()
        ? ''
        : h(UIcon, { name: 'i-lucide-chevron-right', class: 'size-4 text-dimmed' }),
      meta: {
        class: { td: 'w-8' },
      },
    },
  ]
})

const columnItems = computed(() => [
  view.value.columns
    .filter(([key]) => resource.value?.fields.some(f => f.key === key))
    .map(([key, header]) => ({
      label: header,
      type: 'checkbox' as const,
      checked: columnVisibility.value[key] !== false,
      onUpdateChecked: (v: boolean) => (columnVisibility.value = { ...columnVisibility.value, [key]: v }),
      onSelect: (e: Event) => e.preventDefault(),
    })),
])

const editorOpen = computed({
  get: () => !!selected.value,
  set: (v) => {
    if (!v)
      selected.value = null
  },
})
function open(_e: Event, row: { original: Item, getIsGrouped: () => boolean }) {
  if (!row.getIsGrouped())
    selected.value = row.original
}
const noun = computed(() => resource.value?.label.toLowerCase() ?? '')
</script>

<template>
  <PagePanel
    :id="`settings-${String(route.params.resource)}`"
    :title="resource?.label ?? 'Settings'"
    :icon="view.icon"
    :description="view.description"
  >
    <template v-if="resource" #filters>
      <UInput
        v-if="single"
        v-model="findSetting"
        icon="i-lucide-search"
        placeholder="Find a setting"
        class="w-56"
        aria-label="Find a setting"
      />
      <template v-else>
        <UInput v-model="search" icon="i-lucide-search" :placeholder="`Search ${noun}`" class="w-56" :aria-label="`Search ${noun}`" />
        <UBadge
          v-if="findSetting"
          color="primary"
          variant="subtle"
          :label="`Setting: ${findSetting}`"
          class="shrink-0"
        >
          <template #trailing>
            <UButton icon="i-lucide-x" size="xs" color="primary" variant="link" class="-my-1 p-0" aria-label="Show every setting" @click="clearFind" />
          </template>
        </UBadge>
        <USwitch v-if="view.inUse" v-model="onlyInUse" :label="view.inUseLabel" class="shrink-0" />
      </template>
    </template>
    <template v-if="resource" #actions>
      <template v-if="ticked.length">
        <UButton v-if="ticked.length > 1" icon="i-lucide-pencil" :label="`Edit ${ticked.length} together`" @click="bulkOpen = true" />
        <UButton color="neutral" variant="ghost" label="Clear" @click="rowSelection = {}" />
      </template>
      <UButton v-else-if="free" icon="i-lucide-plus" :label="view.add" @click="selected = free" />
      <UDropdownMenu v-if="!single && columnItems[0]?.length" :items="columnItems" :content="{ align: 'end' }">
        <UButton color="neutral" variant="outline" icon="i-lucide-columns-3" label="Columns" />
      </UDropdownMenu>
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load(true)" />
    </template>

    <UEmpty v-if="!resource" :loading="!schema" icon="i-lucide-settings" :title="schema ? 'No such setting' : 'Loading…'" />
    <template v-else>
      <UAlert
        v-if="unconfirmed"
        color="neutral"
        variant="subtle"
        icon="i-lucide-flask-conical"
        title="Read only for now"
        description="These settings were decoded from the panel's memory against the installation manual, but haven't been checked by changing them at the keypad, so they can't be changed here yet."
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
        icon="i-lucide-flask-conical"
        title="Not checked on this model"
        description="Settings marked so were placed on this model from Wintex's own tables, not checked on one by changing them at the keypad. They're read-only unless the alarm service is set to allow changing unchecked settings."
      />

      <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the panel" :description="error" />

      <UCard v-if="single" class="max-w-3xl">
        <div v-if="!items[0]">
          <div v-if="loading" class="space-y-6">
            <USkeleton v-for="n in 4" :key="n" class="h-16" />
          </div>
          <UEmpty
            v-else
            icon="i-lucide-hourglass"
            :description="panelBusy.busy.value ? 'Waiting for the panel…' : 'Nothing to show until the panel can be read.'"
            variant="naked"
          />
        </div>
        <ItemEditor v-else :resource="resource" :item="items[0]" :filter="findSetting" />
      </UCard>

      <UCard v-else :ui="{ body: 'p-0 sm:p-0' }">
        <UTable
          v-model:row-selection="rowSelection"
          v-model:global-filter="search"
          v-model:column-visibility="columnVisibility"
          v-model:expanded="expanded"
          :data="shown"
          :columns="columns"
          :grouping="grouping"
          :grouping-options="groupingOptions"
          :expanded-options="expandedOptions"
          :get-row-id="(i: Item) => String(i.number)"
          :column-pinning="{ left: pinned }"
          :loading="loading && !items.length"
          sticky
          :ui="{ tr: 'cursor-pointer hover:bg-elevated/50', td: 'empty:p-0' }"
          :meta="{ class: { tr: (row: any) => row.getIsGrouped() ? 'cursor-default hover:bg-transparent' : '' } }"
          @select="open"
        >
          <template #empty>
            <UEmpty
              :icon="error ? 'i-lucide-circle-x' : panelBusy.busy.value ? 'i-lucide-hourglass' : 'i-lucide-inbox'"
              :title="loading ? 'Reading the panel…' : panelBusy.busy.value ? 'Waiting for the panel…' : error ? 'Nothing to show until the panel can be read' : search ? `No ${noun} match “${search}”` : `No ${noun} ${view.inUse && onlyInUse ? (view.inUseLabel ?? 'in use').toLowerCase() : ''}`"
              :actions="view.inUse && onlyInUse && !search && !loading ? [{ label: 'Show all', color: 'neutral', variant: 'outline', onClick: () => { onlyInUse = false } }] : undefined"
              variant="naked"
            />
          </template>
        </UTable>
      </UCard>

      <USlideover
        v-model:open="bulkOpen"
        :title="`${tickedItems.length} ${noun} together`"
        description="Changes are staged until you review and send them."
        :ui="{ content: 'sm:max-w-xl' }"
      >
        <template #body>
          <BulkEditor v-if="bulkOpen" :resource="resource" :items="tickedItems" />
        </template>
      </USlideover>

      <USlideover
        v-model:open="editorOpen"
        :title="selected ? itemTitle(resource, selected.number, selected.values) : ''"
        description="Changes are staged until you review and send them."
        :ui="{ content: 'sm:max-w-xl' }"
      >
        <template #body>
          <UTabs
            v-if="selected && resource.key === 'areas' && hasAreaOptions"
            :items="[{ label: 'Area', slot: 'area' as const }, { label: 'Area options', slot: 'options' as const }]"
            variant="link"
          >
            <template #area>
              <ItemEditor :resource="resource" :item="selected" :filter="findSetting" class="pt-4" />
            </template>
            <template #options>
              <AreaOptions :area="selected.number" class="pt-4" />
            </template>
          </UTabs>
          <ItemEditor v-else-if="selected" :resource="resource" :item="selected" :filter="findSetting" />
        </template>
      </USlideover>
    </template>
  </PagePanel>
</template>
