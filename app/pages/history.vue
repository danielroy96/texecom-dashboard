<script setup lang="ts">
import type { Field, Snapshot, SnapshotDiff, WriteEntry } from '~/utils/types'
import { ApiError } from '~/utils/errors'

// Snapshots of the panel's settings, taken by the alarm service on start, daily and after any
// change at the keypad, with what changed in each, in the settings pages' words.

const { api } = useApi()
const { info, schema } = usePanel()
const toast = useToast()
const snapshots = ref<Snapshot[]>([])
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
    writes.value = (await api<{ writes: WriteEntry[] }>('writes')).writes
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
        ? 'The alarm is set. Unset it, then try again.'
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
        ? 'The alarm is set. Unset it, then try again.'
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

function when(t: string) {
  return new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}

function field(resource: string, key: string): Field | undefined {
  return schema.value?.resources.find(r => r.key === resource)?.fields.find(f => f.key === key)
}

/** The changes, one group per item: "Zone 9 · Front Door". */
const groups = computed(() => {
  const out: Array<{ key: string, title: string, to: string, changes: Array<{ label: string, old: string, new: string }> }> = []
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
        changes: [],
      }
      out.push(g)
    }
    const f = field(c.resource, c.field)
    g.changes.push({
      label: f?.label ?? c.field,
      old: f
        ? formatValue(f, c.old)
        : String(c.old),
      new: f
        ? formatValue(f, c.new)
        : String(c.new),
    })
  }
  return out
})

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`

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
  <div class="space-y-4">
    <PageHeader
      title="Settings history"
      icon="i-lucide-history"
      description="The alarm service copies the panel's settings when it starts, every day, and after a change at the keypad, and keeps a copy whenever something differs. Codes are never kept."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-camera"
          label="Check now"
          :loading="taking"
          :disabled="info?.history === false"
          title="Read every setting from the panel (about a minute) and keep a copy if anything changed"
          @click="takeNow"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="info?.history === false"
      color="neutral"
      variant="subtle"
      icon="i-lucide-archive-x"
      title="The alarm service keeps no history"
      description="The alarm service isn't keeping history (it has no data folder set), so there's no event log archive, settings snapshots or record of changes."
    />
    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the history" :description="error" />

    <div v-if="info?.history !== false" class="grid gap-4 lg:grid-cols-3">
      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <template #header>
          <h2 class="font-semibold text-highlighted">
            Snapshots
          </h2>
        </template>
        <p v-if="loading && !snapshots.length" class="p-4 text-sm text-muted">
          Loading…
        </p>
        <p v-else-if="!snapshots.length" class="p-4 text-sm text-muted">
          None yet. The first is taken once the service can read the panel.
        </p>
        <ul v-else class="divide-y divide-default">
          <li v-for="s in snapshots" :key="s.id">
            <button
              type="button"
              class="w-full px-4 py-2 text-left hover:bg-elevated/50"
              :class="s.id === selected ? 'bg-elevated' : ''"
              @click="selected = s.id"
            >
              <span class="block text-sm font-medium text-highlighted">{{ when(s.taken) }}</span>
              <span class="block text-xs text-muted">{{ REASONS[s.reason] ?? s.reason }}</span>
            </button>
          </li>
        </ul>
      </UCard>

      <div class="space-y-4 lg:col-span-2">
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
              <div class="flex gap-1">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-archive-restore"
                  label="Put back…"
                  title="Compare this snapshot with the panel, and choose what to put back"
                  :to="`/backups?snapshot=${selected}`"
                />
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
          <p v-if="!previous" class="text-sm text-muted">
            Nothing to compare it with yet. Later snapshots show what changed from the one before.
          </p>
          <div v-else-if="diffing" class="flex justify-center py-8">
            <UIcon name="i-lucide-loader" class="size-6 animate-spin text-dimmed" />
          </div>
          <div v-else-if="diff" class="space-y-4">
            <p v-if="!groups.length" class="text-sm text-muted">
              No setting the app knows about changed<span v-if="diff.unmapped.length">, only memory it can't name yet (below)</span>.
            </p>
            <div v-for="g in groups" :key="g.key" class="rounded-lg border border-default">
              <div class="flex items-center justify-between gap-2 border-b border-default px-4 py-2">
                <span class="font-medium text-highlighted">{{ g.title }}</span>
                <UButton :to="g.to" size="xs" color="neutral" variant="ghost" trailing-icon="i-lucide-arrow-right" label="Settings" />
              </div>
              <dl class="divide-y divide-default">
                <div v-for="c in g.changes" :key="c.label" class="grid grid-cols-3 gap-2 px-4 py-2 text-sm">
                  <dt class="text-muted">
                    {{ c.label }}
                  </dt>
                  <dd class="text-muted line-through">
                    {{ c.old }}
                  </dd>
                  <dd class="font-medium text-highlighted">
                    {{ c.new }}
                  </dd>
                </div>
              </dl>
            </div>
            <UCollapsible v-if="diff.unmapped.length">
              <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" :label="`${diff.unmapped.length} changed memory ${diff.unmapped.length === 1 ? 'range' : 'ranges'} no setting covers yet`" />
              <template #content>
                <p class="mt-2 text-xs text-muted">
                  Leads for mapping more settings (roadmap task 17). Addresses are in config memory.
                </p>
                <ul class="mt-2 space-y-1 font-mono text-xs">
                  <li v-for="u in diff.unmapped" :key="u.address" class="break-all">
                    {{ hex(u.address) }}: <span class="text-muted line-through">{{ u.old }}</span> → {{ u.new }}
                  </li>
                </ul>
              </template>
            </UCollapsible>
          </div>
        </UCard>
      </div>
    </div>

    <UAlert v-if="writesError" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't load the changes sent from the app" :description="writesError" />

    <UCard v-if="info?.history !== false && writes.length" :ui="{ body: 'p-0 sm:p-0' }">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          Changes sent from the app
        </h2>
        <p class="mt-1 text-sm text-muted">
          Every write, newest first, with what it replaced. Undo puts the old value back, but only if nothing has changed it since.
        </p>
      </template>
      <ul class="divide-y divide-default">
        <li v-for="w in writes" :key="w.id" class="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div class="min-w-0 text-sm">
            <span class="font-medium text-highlighted">{{ writeTitle(w) }}</span>
            <span class="text-muted"> · {{ writeFields(w) }}</span>
            <span class="block text-xs text-muted">
              {{ when(w.time) }} · {{ w.by ?? 'the app' }}
              <template v-if="w.undo_of"> · undid change {{ w.undo_of }}</template>
              <template v-if="w.group"> · from a backup</template>
            </span>
            <UButton
              v-if="groupHead.has(w.id) && (groupSize[w.group!] ?? 0) > 1"
              size="xs"
              variant="link"
              icon="i-lucide-undo-2"
              class="mt-1 p-0"
              :label="`Undo the whole restore (${groupSize[w.group!]} changes)`"
              :loading="undoingGroup === w.group"
              @click="confirmingGroup = w.group!"
            />
            <span v-if="w.secret" class="block text-xs text-muted">A user code: never shown or kept.</span>
            <span v-else class="block break-all font-mono text-xs">
              <span class="text-muted line-through">{{ bytes(w.old) }}</span> → {{ bytes(w.new) }}
            </span>
            <span v-if="w.result === 'failed'" class="block text-xs text-error">
              Didn't reach the panel{{ w.error ? `: ${w.error}` : '' }}. Nothing changed.
            </span>
          </div>
          <UBadge v-if="w.result === 'failed'" color="error" variant="subtle" label="Not sent" />
          <UBadge v-else-if="undone.has(w.id)" color="neutral" variant="subtle" label="Undone" />
          <UButton
            v-else-if="canUndo(w)"
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-undo-2"
            label="Undo"
            :loading="undoing === w.id"
            @click="confirming = w"
          />
        </li>
      </ul>
    </UCard>

    <UModal v-model:open="exportOpen" title="Download for Wintex" description="This snapshot as a Wintex account: a zip of its .cif and .tdf.">
      <template #body>
        <div class="space-y-2 text-sm">
          <p>
            User codes, tags, keyfobs and the UDL password aren't in it: they never leave the alarm service, so the file has blanks there.
          </p>
          <p class="font-medium text-warning">
            Sending the whole account to the panel from Wintex would clear every user code, the engineer's and master's too, and the UDL password.
            Look at it in Wintex, or send single pages, never User Codes or UDL options.
          </p>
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
          <UButton color="warning" icon="i-lucide-undo-2" label="Undo the restore" @click="undoGroup" />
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
        <p v-if="confirming" class="text-sm">
          The panel goes back to
          <span class="font-mono">{{ bytes(confirming.old) }}</span>
          from <span class="font-mono">{{ bytes(confirming.new) }}</span>.
          It's only put back if nothing has changed it since, and the undo is recorded too.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = null" />
          <UButton color="warning" icon="i-lucide-undo-2" label="Undo" @click="undo" />
        </div>
      </template>
    </UModal>
  </div>
</template>
