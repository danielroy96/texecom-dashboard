<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Item, Resource } from '~/utils/types'

// One kind of setting (zones, users...), built from the service's schema: a table of every
// item, and an editor for the one you pick.

const route = useRoute()
const { schema, state } = usePanel()
const UBadge = resolveComponent('UBadge')
const UCheckbox = resolveComponent('UCheckbox')
const { api } = useApi()
const { current, find, savedAt } = useChanges()

const resource = computed<Resource | undefined>(() => schema.value?.resources.find(r => r.key === route.params.resource))
const view = computed(() => viewFor(String(route.params.resource)))
const items = ref<Item[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const onlyInUse = ref(true)
const selected = ref<Item | null>(null)
// Items ticked for editing together.
const ticked = ref(new Set<number>())
const bulkOpen = ref(false)
const tickedItems = computed(() => items.value.filter(i => ticked.value.has(i.number)))
function tick(n: number, on: boolean) {
  const next = new Set(ticked.value)
  if (on)
    next.add(n)
  else
    next.delete(n)
  ticked.value = next
}
const canEdit = computed(() => !!resource.value?.fields.some(f => f.writable && f.kind !== 'text' && f.kind !== 'secret'))
// "Add a user": the first one not in use, opened for editing.
const free = computed(() => {
  const inUse = view.value.inUse
  return view.value.add && inUse && resource.value?.fields.some(f => f.writable)
    ? items.value.find(i => !inUse(i.values) && !(resource.value?.key === 'users' && i.number <= 1))
    : undefined
})
const filter = ref('')
// When nothing on the page has been checked against the panel, say so once (it's read-only).
const unconfirmed = computed(() => !!resource.value && resource.value.fields.every(f => f.status === 'inferred'))
// On firmware the map wasn't made for, nothing can be changed; on a model it was placed on from
// Wintex's tables, only with the service's writes_unverified.
const otherFirmware = computed(() => schema.value?.match === 'compatible')
const unchecked = computed(() => !otherFirmware.value && !schema.value?.writes_unverified
  && !!resource.value?.fields.some(f => f.status === 'derived'))

const panelBusy = usePanelBusy(() => load())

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
  ticked.value = new Set()
  filter.value = String(route.query.find ?? '')
  void load()
}, { immediate: true })

watch(savedAt, () => load(true)) // show what the panel now holds
watch(() => route.query.find, f => (filter.value = String(f ?? '')))

const single = computed(() => resource.value?.count === 1)
// An area's options (kept per option, as lists of areas) get a tab on the area's own page.
const hasAreaOptions = computed(() => !!schema.value?.resources.some(r => r.key === 'area_options'))
const shown = computed(() => {
  const inUse = view.value.inUse
  return onlyInUse.value && inUse
    ? items.value.filter(i => inUse(i.values))
    : items.value
})

const columns = computed<TableColumn<Item>[]>(() => {
  const r = resource.value
  if (!r)
    return []
  return [
    ...(canEdit.value
      ? [
          {
            id: 'pick',
            header: '',
            meta: {
              class: { td: 'w-8' },
            },
            cell: ({ row }: { row: { original: Item } }) => h('span', {
              onClick: (e: Event) => e.stopPropagation(),
            }, [
              h(UCheckbox, {
                'modelValue': ticked.value.has(row.original.number),
                'aria-label': `Choose ${itemTitle(r, row.original.number, row.original.values)}`,
                'onUpdate:modelValue': (v: boolean | 'indeterminate') => tick(row.original.number, v === true),
              }),
            ]),
          },
        ]
      : []),
    r.names
      ? {
          id: 'name',
          header: 'Output',
          cell: ({ row }: { row: { original: Item } }) => itemTitle(r, row.original.number, row.original.values),
          meta: {
            class: { td: 'whitespace-nowrap text-muted' },
          },
        }
      : {
          accessorKey: 'number',
          header: '#',
          meta: {
            class: { td: 'w-12 tabular-nums text-muted' },
          },
        },
    ...view.value.columns.map(([key, header]) => ({
      field: r.fields.find(f => f.key === key),
      header,
    })).filter(c => !!c.field).map(({ field: f, header }) => ({
      id: f!.key,
      header,
      cell: ({ row }: { row: { original: Item } }) => {
        if (!applies(f!, row.original.values)) {
          return f!.key === 'wiring' && row.original.values.wireless === true
            ? 'Wireless'
            : '—'
        }
        const shownValue = formatValue(f!, current(r.key, row.original, f!.key))
        const staged = find(r.key, row.original.number)?.after[f!.key] !== undefined
        return staged
          ? `${shownValue} •`
          : shownValue
      },
    })),
    // Zones: what each sees right now, as on the overview.
    ...(r.key === 'zones'
      ? [
          {
            id: 'live',
            header: 'Now',
            cell: ({ row }: { row: { original: Item } }) => {
              const z = state.value?.zones[String(row.original.number)]
              if (!z)
                return '—'
              const b = zoneLiveBadge(z)
              return h(UBadge, { color: b.color, variant: 'subtle', label: b.label })
            },
          },
        ]
      : []),
  ]
})

const editorOpen = computed({
  get: () => !!selected.value,
  set: (v) => {
    if (!v)
      selected.value = null
  },
})
</script>

<template>
  <div v-if="!resource" class="py-24 text-center text-muted">
    {{ schema ? 'No such setting.' : 'Loading…' }}
  </div>
  <div v-else class="space-y-4">
    <PageHeader :title="resource.label" :icon="view.icon" :description="view.description">
      <template #actions>
        <UInput v-if="single || filter" v-model="filter" icon="i-lucide-search" placeholder="Find a setting" class="w-48" aria-label="Find a setting" />
        <USwitch v-if="view.inUse && !single" v-model="onlyInUse" :label="view.inUseLabel" />
        <UButton v-if="ticked.size > 1" icon="i-lucide-pencil" :label="`Edit ${ticked.size} together`" @click="bulkOpen = true" />
        <UButton v-if="ticked.size" color="neutral" variant="ghost" label="Clear" @click="ticked = new Set()" />
        <UButton v-if="free && !ticked.size" icon="i-lucide-plus" :label="view.add" @click="selected = free" />
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load(true)" />
      </template>
    </PageHeader>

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
      description="Settings marked so were placed on this model from Wintex's own tables, not checked on one by changing them at the keypad. They're read-only unless the alarm service's gateway.writes_unverified is on."
    />

    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the panel" :description="error" />

    <UCard v-if="single">
      <div v-if="!items[0]" class="flex justify-center py-12 text-sm text-muted">
        <UIcon v-if="loading" name="i-lucide-loader" class="size-6 animate-spin text-dimmed" />
        <span v-else-if="panelBusy.busy.value">Waiting for the panel…</span>
        <span v-else-if="error">Nothing to show until the panel can be read.</span>
      </div>
      <ItemEditor v-else :resource="resource" :item="items[0]" :filter="filter" />
    </UCard>

    <UCard v-else :ui="{ body: 'p-0 sm:p-0' }">
      <UTable
        :data="shown"
        :columns="columns"
        :loading="loading && !items.length"
        class="cursor-pointer"
        :empty="loading ? 'Reading the panel…' : panelBusy.busy.value ? 'Waiting for the panel…' : error ? 'Nothing to show until the panel can be read.' : 'Nothing here.'"
        @select="(_e: Event, row: { original: Item }) => (selected = row.original)"
      />
    </UCard>

    <USlideover
      v-model:open="bulkOpen"
      :title="`${tickedItems.length} ${resource.label.toLowerCase()} together`"
      description="Changes are staged until you review and send them."
    >
      <template #body>
        <BulkEditor v-if="bulkOpen" :resource="resource" :items="tickedItems" />
      </template>
    </USlideover>

    <USlideover
      v-model:open="editorOpen"
      :title="selected ? itemTitle(resource, selected.number, selected.values) : ''"
      description="Changes are staged until you review and send them."
    >
      <template #body>
        <UTabs
          v-if="selected && resource.key === 'areas' && hasAreaOptions"
          :items="[{ label: 'Area', slot: 'area' as const }, { label: 'Options', slot: 'options' as const }]"
          variant="link"
        >
          <template #area>
            <ItemEditor :resource="resource" :item="selected" :filter="filter" class="pt-4" />
          </template>
          <template #options>
            <AreaOptions :area="selected.number" class="pt-4" />
          </template>
        </UTabs>
        <ItemEditor v-else-if="selected" :resource="resource" :item="selected" :filter="filter" />
      </template>
    </USlideover>
  </div>
</template>
