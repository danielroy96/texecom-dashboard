<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Field, Snapshot, SnapshotDiff, WriteEntry } from '~/utils/types'
import { ApiError } from '~/utils/errors'

// Snapshots of the panel's settings, taken by the alarm service on start, daily and after any
// change at the keypad, with what changed in each, in the settings pages' words.

const { api } = useApi()
const { info, schema } = usePanel()
const toast = useToast()
const snapshots = ref<Snapshot[]>([])
const live = useLivePanel()
const selected = ref<number | null>(null)
const diff = ref<SnapshotDiff | null>(null)
const loading = ref(false)
const diffing = ref(false)
const taking = ref(false)
const error = ref<string | null>(null)

const panelBusy = usePanelBusy(() => takeNow())

// The write journal: every change sent from the app, with the bytes it replaced, so it can be
// put back. The service only undoes a write while the panel still holds what it sent.
const writes = ref<WriteEntry[]>([])
const writesError = ref<string | null>(null)
const confirming = ref<WriteEntry | null>(null)
const undoing = ref<number | null>(null)
const { savedAt } = useChanges()

async function loadWrites() {
  try {
    // An older service sends null for an empty journal.
    writes.value = (await api<{ writes: WriteEntry[] | null }>('writes')).writes ?? []
    writesError.value = null
  }
  catch (err) {
    writes.value = []
    // Without a data folder there's no journal, and the page already says so.
    writesError.value = info.value?.history === false
      ? null
      : explainError(err)
  }
}

function canUndo(w: WriteEntry) {
  return !w.undo_of && !w.secret && w.result !== 'failed' && !!info.value?.writes
}
onMounted(loadWrites)

const undone = computed(() => new Set(writes.value.map(w => w.undo_of).filter(Boolean)))

// A restore's writes share a group and can be undone together, from its newest write.
const groupSize = computed(() => {
  const n: Record<string, number> = {}
  for (const w of writes.value) {
    if (w.group && canUndo(w) && !undone.value.has(w.id))
      n[w.group] = (n[w.group] ?? 0) + 1
  }
  return n
})
const groupHead = computed(() => {
  const seen = new Set<string>()
  const heads = new Set<number>()
  for (const w of writes.value) {
    if (w.group && !seen.has(w.group)) {
      seen.add(w.group)
      heads.add(w.id)
    }
  }
  return heads
})
const confirmingGroup = ref<string | null>(null)
const undoingGroup = ref<string | null>(null)

async function undoGroup() {
  const group = confirmingGroup.value
  if (!group)
    return
  confirmingGroup.value = null
  undoingGroup.value = group
  try {
    const res = await api<{ undone: unknown[] }>('writes/undo-group', {
      method: 'POST',
      body: { group },
    })
    toast.add({ title: `Restore undone: ${res.undone.length} put back`, color: 'success', icon: 'i-lucide-undo-2' })
  }
  catch (err) {
    toast.add({
      title: 'Not all undone',
      description: err instanceof ApiError && err.status === 423
        ? 'The alarm is armed. Disarm it, then try again.'
        : `${explainError(err)} What's left can be undone one by one.`,
      color: 'error',
      icon: 'i-lucide-triangle-alert',
    })
  }
  finally {
    undoingGroup.value = null
    savedAt.value = Date.now()
    await loadWrites()
  }
}

function writeTitle(w: WriteEntry) {
  const res = schema.value?.resources.find(r => r.key === w.resource)
  const name = res?.names?.[w.number - res.first]
  return name ?? viewFor(w.resource).title(w.number, {})
}

function writeFields(w: WriteEntry) {
  return w.fields.map(k => field(w.resource, k)?.label ?? k).join(', ')
}

/** What a write changed, in the settings' own words: "Global bell duration: 15 min → 10 min". */
function writeChanges(w: WriteEntry) {
  if (!w.values)
    return null
  return Object.entries(w.values).map(([k, v]) => {
    const f = field(w.resource, k)
    return {
      label: f
        ? fieldLabel(f)
        : k,
      old: f
        ? formatValue(f, v.old)
        : String(v.old),
      new: f
        ? formatValue(f, v.new)
        : String(v.new),
    }
  })
}

/** The writes, newest first, as a timeline. */
const timeline = computed(() => writes.value.map(w => ({
  value: w.id,
  date: `${formatTime(w.time)} · ${w.by ?? 'the app'}`,
  title: `${writeTitle(w)} · ${writeFields(w)}`,
  icon: w.result === 'failed'
    ? 'i-lucide-circle-x'
    : w.undo_of
      ? 'i-lucide-undo-2'
      : w.secret ? 'i-lucide-key-round' : 'i-lucide-pencil',
  write: w,
})))

/** The bytes as text when they're printable (names, messages), otherwise hex. */
function bytes(h: string) {
  const b = h.match(/../g)?.map(x => Number.parseInt(x, 16)) ?? []
  return b.length && b.every(c => c >= 0x20 && c < 0x7F)
    ? `“${String.fromCharCode(...b).trimEnd()}”`
    : h
}

async function undo() {
  const w = confirming.value
  if (!w)
    return
  confirming.value = null
  undoing.value = w.id
  try {
    await api(`writes/${w.id}/undo`, { method: 'POST', body: {} })
    toast.add({
      title: `Put back: ${writeTitle(w)}`,
      description: writeFields(w),
      color: 'success',
      icon: 'i-lucide-undo-2',
    })
    savedAt.value = Date.now()
    await loadWrites()
  }
  catch (err) {
    toast.add({
      title: 'Not undone',
      description: err instanceof ApiError && err.status === 423
        ? 'The alarm is armed. Disarm it, then try again.'
        : explainError(err, { changed_since: 'The panel has changed since that write, so putting it back would overwrite something newer.' }),
      color: 'error',
      icon: 'i-lucide-triangle-alert',
    })
  }
  finally {
    undoing.value = null
  }
}

async function load() {
  loading.value = true
  try {
    snapshots.value = (await api<{ snapshots: Snapshot[] }>('snapshots')).snapshots
    error.value = null
    if (selected.value === null || !snapshots.value.some(s => s.id === selected.value))
      selected.value = snapshots.value[0]?.id ?? null
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}
onMounted(load)

/** The snapshot before the selected one: what it's compared with. */
const previous = computed(() => {
  const i = snapshots.value.findIndex(s => s.id === selected.value)
  return i >= 0
    ? snapshots.value[i + 1] ?? null
    : null
})

watch([selected, previous], async () => {
  diff.value = null
  if (selected.value === null || !previous.value)
    return
  diffing.value = true
  try {
    diff.value = await api<SnapshotDiff>(`snapshots/${previous.value.id}/diff/${selected.value}`)
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    diffing.value = false
  }
})

async function takeNow() {
  taking.value = true
  try {
    const res = await api<{ snapshot: Snapshot, new: boolean }>('snapshots', { method: 'POST', body: {} })
    panelBusy.clear()
    toast.add(res.new
      ? { title: 'Snapshot taken: the settings have changed', color: 'success', icon: 'i-lucide-camera' }
      : { title: 'Nothing has changed since the last snapshot', color: 'neutral', icon: 'i-lucide-check' })
    await load()
    selected.value = res.snapshot.id
  }
  catch (err) {
    if (!panelBusy.handle(err))
      error.value = (err as Error).message
  }
  finally {
    taking.value = false
  }
}

const REASONS: Record<string, string> = {
  'service started': 'When the alarm service started',
  'daily': 'Daily check',
  'site data changed': 'After the panel logged a settings change',
  'engineer left programming': 'After the engineer menu',
  'taken by hand': 'Taken from this page',
}

const when = (t: string) => formatTime(t)

const snapshotItems = computed(() => snapshots.value.map(s => ({
  value: s.id,
  label: when(s.taken),
  description: REASONS[s.reason] ?? s.reason,
})))

function field(resource: string, key: string): Field | undefined {
  return schema.value?.resources.find(r => r.key === resource)?.fields.find(f => f.key === key)
}

/** The changes, one group per item: "Zone 9 · Front Door". */
const groups = computed(() => {
  const out: Array<{ key: string, title: string, to: string, rows: Array<{ label: string, ref?: string, before: string, after: string }> }> = []
  for (const c of diff.value?.changes ?? []) {
    const key = `${c.resource}/${c.number}`
    let g = out.find(x => x.key === key)
    if (!g) {
      const res = schema.value?.resources.find(r => r.key === c.resource)
      const name = res?.names?.[c.number - res.first]
      g = {
        key,
        title: name ?? viewFor(c.resource).title(c.number, c.item
          ? { name: c.item }
          : {}),
        to: `/settings/${c.resource}`,
        rows: [],
      }
      out.push(g)
    }
    const f = field(c.resource, c.field)
    g.rows.push({
      label: f
        ? fieldLabel(f)
        : c.field,
      ref: f?.ref,
      before: f
        ? formatValue(f, c.old)
        : String(c.old),
      after: f
        ? formatValue(f, c.new)
        : String(c.new),
    })
  }
  return out
})

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`
const unmappedColumns: TableColumn<SnapshotDiff['unmapped'][number]>[] = [
  {
    id: 'address',
    header: 'Address',
    cell: ({ row }) => hex(row.original.address),
    meta: {
      class: { td: 'w-24' },
    },
  },
  {
    accessorKey: 'old',
    header: 'Was',
    meta: {
      class: { td: 'break-all whitespace-normal line-through' },
    },
  },
  {
    accessorKey: 'new',
    header: 'Now',
    meta: {
      class: { td: 'break-all whitespace-normal text-highlighted' },
    },
  },
]

// The selected snapshot as a Wintex account (a zip of its .cif and .tdf), after a warning: it has
// no codes, so sending all of it from Wintex would clear them.
const exporting = ref(false)
const exportOpen = ref(false)
const { token } = useAuth()

async function exportWintex() {
  const id = selected.value
  if (id === null)
    return
  exportOpen.value = false
  exporting.value = true
  try {
    const res = await fetch(`/api/gw/snapshots/${id}/wintex`, {
      headers: { Authorization: `Bearer ${await token()}` },
    })
    if (!res.ok)
      throw new Error((await res.json().catch(() => ({}))).error ?? `The alarm service answered ${res.status}`)
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = `Snapshot${id}.zip`
    a.click()
    URL.revokeObjectURL(url)
  }
  catch (err) {
    toast.add({
      title: 'Not downloaded',
      description: (err as Error).message,
      color: 'error',
      icon: 'i-lucide-triangle-alert',
    })
  }
  finally {
    exporting.value = false
  }
}
</script>

<template>
  <PagePanel
    id="history"
    title="Settings history"
    icon="i-lucide-history"
    description="The alarm service copies the panel's settings when it starts, every day, and after a change at the keypad, and keeps a copy whenever something differs. Codes are never kept."
  >
    <template #actions>
      <UTooltip text="Read every setting from the panel (about a minute), and keep a copy if anything changed">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Read again" aria-label="Read again" :ui="{ label: 'hidden @md/panel:inline' }"
          :loading="taking"
          :disabled="info?.history === false"
          @click="takeNow"
        />
      </UTooltip>
    </template>

    <UAlert
      v-if="info?.history === false"
      color="neutral"
      variant="subtle"
      icon="i-lucide-archive-x"
      title="The alarm service keeps no history"
      description="The alarm service isn't set up to keep history, so there's no event log archive, settings snapshots or record of changes."
    />
    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the history" :description="error" />

    <div v-if="info?.history !== false" class="grid gap-4 @min-[46rem]/panel:grid-cols-3">
      <UCard :ui="{ body: 'p-2 sm:p-2' }">
        <template #header>
          <h2 class="font-semibold text-highlighted">
            Snapshots
          </h2>
        </template>
        <div v-if="loading && !snapshots.length" class="space-y-2 p-2">
          <USkeleton v-for="n in 3" :key="n" class="h-10" />
        </div>
        <UEmpty
          v-else-if="!snapshots.length"
          icon="i-lucide-camera"
          description="None yet. The first is taken once the service can read the panel."
          variant="naked"
          size="sm"
        />
        <UListbox
          v-else
          aria-label="Settings snapshots"
          :model-value="selected ?? undefined"
          :items="snapshotItems"
          value-key="value"
          class="w-full"
          :ui="{ root: 'ring-0', content: 'max-h-96', itemDescription: 'whitespace-normal' }"
          @update:model-value="(v: unknown) => (selected = v as number)"
        />
      </UCard>

      <div class="min-w-0 space-y-4 @min-[46rem]/panel:col-span-2">
        <UCard v-if="selected !== null">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted">
                <template v-if="previous">
                  What changed since {{ when(previous.taken) }}
                </template>
                <template v-else>
                  The first snapshot
                </template>
              </h2>
              <div class="flex flex-wrap gap-2 *:grow *:justify-center">
                <UTooltip text="Compare this snapshot with the panel, and choose what to put back">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-archive-restore"
                    label="Compare and restore…"
                    :to="`/backups?snapshot=${selected}`"
                  />
                </UTooltip>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-download"
                  label="Download for Wintex"
                  :loading="exporting"
                  @click="exportOpen = true"
                />
              </div>
            </div>
          </template>
          <UEmpty
            v-if="!previous"
            icon="i-lucide-git-compare"
            description="Nothing to compare it with yet. Later snapshots show what changed from the one before."
            variant="naked"
            size="sm"
          />
          <div v-else-if="diffing" class="space-y-2">
            <USkeleton v-for="n in 2" :key="n" class="h-20" />
          </div>
          <div v-else-if="diff" class="space-y-4">
            <p v-if="!groups.length" class="text-sm text-muted">
              No setting the app knows about changed<span v-if="diff.unmapped.length">, only memory it can't name yet (below)</span>.
            </p>
            <DiffList :groups="groups">
              <template #actions="{ group }">
                <UButton :to="group.to" size="xs" color="neutral" variant="ghost" trailing-icon="i-lucide-arrow-right" label="Settings" />
              </template>
            </DiffList>
            <UCollapsible v-if="diff.unmapped.length">
              <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" :label="`${diff.unmapped.length} changed memory ${diff.unmapped.length === 1 ? 'range' : 'ranges'} no setting covers yet`" />
              <template #content>
                <p class="mt-2 text-xs text-muted">
                  Leads for mapping more settings. Addresses are in config memory.
                </p>
                <UTable :data="diff.unmapped" :columns="unmappedColumns" class="mt-2" :ui="{ th: 'py-2', td: 'py-1.5 align-top font-mono text-xs' }" />
              </template>
            </UCollapsible>
          </div>
        </UCard>
      </div>
    </div>

    <UAlert v-if="writesError" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't load the changes sent from the app" :description="writesError" />

    <UCard v-if="info?.history !== false && writes.length">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          Changes sent from the app
        </h2>
        <p class="mt-1 text-sm text-muted">
          Every change, newest first, with what it replaced. Undo puts the old value back, but only if nothing has changed it since.
        </p>
      </template>
      <UTimeline :items="timeline" size="xs" class="w-full" :ui="{ wrapper: 'min-w-0 flex-1 pb-4', title: 'text-sm' }">
        <template #description="{ item }">
          <div class="space-y-1 text-sm">
            <p v-if="item.write.secret" class="text-xs text-muted">
              A user code: never shown or kept.
            </p>
            <ul v-else-if="writeChanges(item.write)" class="text-xs">
              <li v-for="c in writeChanges(item.write)" :key="c.label">
                <span class="text-muted">{{ c.label }}: <span class="line-through">{{ c.old }}</span></span> → <span class="text-highlighted">{{ c.new }}</span>
              </li>
            </ul>
            <p v-else class="break-all font-mono text-xs">
              <span class="text-muted line-through">{{ bytes(item.write.old) }}</span> → {{ bytes(item.write.new) }}
            </p>
            <p v-if="item.write.result === 'failed'" class="text-xs text-error">
              Didn't reach the panel{{ item.write.error ? `: ${item.write.error}` : '' }}. Nothing changed.
            </p>
            <p v-if="item.write.undo_of || item.write.group" class="text-xs text-muted">
              <template v-if="item.write.undo_of">
                Undid change {{ item.write.undo_of }}.
              </template>
              <template v-if="item.write.group">
                From a backup.
              </template>
            </p>
            <div class="flex flex-wrap items-center gap-2 pt-1">
              <UBadge v-if="item.write.result === 'failed'" color="error" variant="subtle" size="sm" label="Not sent" />
              <UBadge v-else-if="undone.has(item.write.id)" color="neutral" variant="subtle" size="sm" label="Undone" />
              <UButton
                v-else-if="canUndo(item.write)"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-undo-2"
                label="Undo"
                :loading="undoing === item.write.id"
                @click="confirming = item.write"
              />
              <UButton
                v-if="groupHead.has(item.write.id) && (groupSize[item.write.group!] ?? 0) > 1"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-undo-2"
                :label="`Undo the whole restore (${groupSize[item.write.group!]} changes)`"
                :loading="undoingGroup === item.write.group"
                @click="confirmingGroup = item.write.group!"
              />
            </div>
          </div>
        </template>
      </UTimeline>
    </UCard>

    <UModal v-model:open="exportOpen" title="Download for Wintex" description="This snapshot as a Wintex account: a zip of its .cif and .tdf.">
      <template #body>
        <div class="space-y-3 text-sm">
          <p>
            User codes, tags, keyfobs and the UDL password aren't in it: they never leave the alarm service, so the file has blanks there.
          </p>
          <UAlert
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            description="Sending the whole account to the panel from Wintex would clear every user code, the engineer's and master's too, and the UDL password. Look at it in Wintex, or send single pages, never User Codes or UDL options."
          />
          <p class="text-muted">
            To open it: unzip it, then in Wintex, Accounts, Restore Account Data, and choose that folder.
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="exportOpen = false" />
          <UButton icon="i-lucide-download" label="Download" @click="exportWintex" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="confirmingGroup !== null"
      title="Undo the whole restore?"
      description="Every change it made, newest first."
      @update:open="v => { if (!v) confirmingGroup = null }"
    >
      <template #body>
        <p class="text-sm">
          Each setting goes back to what the panel held before the restore, but only while nothing has changed it since. It stops at the first that can't be undone; the undos are recorded too.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirmingGroup = null" />
          <UButton color="primary" icon="i-lucide-undo-2" label="Undo the restore" :disabled="!live" @click="undoGroup" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="confirming !== null"
      title="Undo this change?"
      :description="confirming ? `${writeTitle(confirming)}: ${writeFields(confirming)}` : ''"
      @update:open="v => { if (!v) confirming = null }"
    >
      <template #body>
        <div v-if="confirming" class="space-y-2 text-sm">
          <ul v-if="writeChanges(confirming)">
            <li v-for="c in writeChanges(confirming)" :key="c.label">
              {{ c.label }} goes back to <span class="font-medium text-highlighted">{{ c.old }}</span> from {{ c.new }}.
            </li>
          </ul>
          <p v-else>
            The panel goes back to
            <span class="font-mono">{{ bytes(confirming.old) }}</span>
            from <span class="font-mono">{{ bytes(confirming.new) }}</span>.
          </p>
          <p class="text-muted">
            It's only put back if nothing has changed it since, and the undo is recorded too.
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = null" />
          <UButton color="primary" icon="i-lucide-undo-2" label="Undo" :disabled="!live" @click="undo" />
        </div>
      </template>
    </UModal>
  </PagePanel>
</template>
