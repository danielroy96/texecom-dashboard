<script setup lang="ts">
import type HistorySnapshots from '~/components/HistorySnapshots.vue'
import type { Field, WriteEntry } from '~/utils/types'
import { ApiError } from '~/utils/errors'

const { api } = useApi()
const { info, schema } = usePanel()
const toast = useToast()
const live = useLivePanel()
const route = useRoute()
const router = useRouter()
const snapshots = useTemplateRef<InstanceType<typeof HistorySnapshots>>('snapshots')
const tabs = [
  { label: 'Snapshots', icon: 'i-lucide-camera', value: 'snapshots' },
  { label: 'Changes', icon: 'i-lucide-send', value: 'changes' },
]
const view = computed({
  get: () => route.query.tab === 'changes'
    ? 'changes'
    : 'snapshots',
  set: (tab: string) => void router.replace({
    query: {
      ...route.query,
      tab: tab === 'changes'
        ? tab
        : undefined,
    },
  }),
})

// The write journal: every change sent from the app, with the bytes it replaced, so it can be
// put back. The service only undoes a write while the panel still holds what it sent.
const writes = ref<WriteEntry[]>([])
const writesError = ref<string | null>(null)
const confirming = ref<WriteEntry | null>(null)
const undoing = ref<number | null>(null)
const { savedAt } = useChanges()

const loadingWrites = ref(false)
async function loadWrites() {
  loadingWrites.value = true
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
  finally {
    loadingWrites.value = false
  }
}

function canUndo(w: WriteEntry) {
  return !w.undo_of && !w.secret && w.result !== 'failed' && !!info.value?.writes
}
watch([
  view,
  () => !!info.value && info.value.history !== false,
], ([tab, enabled]) => {
  if (tab === 'changes' && enabled)
    void loadWrites()
}, { immediate: true })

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
      icon: 'i-lucide-circle-x',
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
      icon: 'i-lucide-circle-x',
    })
  }
  finally {
    undoing.value = null
  }
}

function field(resource: string, key: string): Field | undefined {
  return schema.value?.resources.find(r => r.key === resource)?.fields.find(f => f.key === key)
}

const refreshing = computed(() => view.value === 'changes'
  ? loadingWrites.value
  : !!snapshots.value?.loading)
function refresh() {
  if (view.value === 'changes')
    void loadWrites()
  else
    void snapshots.value?.load()
}
</script>

<template>
  <PagePanel id="history" title="Settings history" icon="i-lucide-history">
    <template v-if="info?.history !== false" #filters>
      <UTabs
        v-model="view" variant="link" :content="false" :items="tabs" aria-label="Settings history"
        :ui="{ trigger: 'px-2 @max-lg/panel:text-xs', leadingIcon: '@max-lg/panel:hidden' }"
      />
    </template>
    <template v-if="info?.history !== false" #actions>
      <PanelAction
        icon="i-lucide-refresh-cw" label="Refresh" hint="Refresh the saved history"
        :loading="refreshing" :disabled="!!snapshots?.taking" @click="refresh"
      />
      <PanelAction
        v-if="view === 'snapshots'" icon="i-lucide-camera" label="Take snapshot"
        hint="Read every setting from the panel and save a snapshot if anything changed"
        :loading="snapshots?.taking" :disabled="!live || refreshing || snapshots?.busy"
        @click="snapshots?.takeNow()"
      />
    </template>

    <UAlert
      v-if="info?.history === false"
      color="neutral"
      variant="subtle"
      icon="i-lucide-archive-x"
      title="The alarm service keeps no history"
      description="The alarm service isn't set up to keep history, so there's no event log archive, settings snapshots or record of changes."
    />
    <HistorySnapshots v-else-if="view === 'snapshots'" ref="snapshots" />
    <template v-else>
      <UAlert
        v-if="writesError" color="error" variant="subtle" icon="i-lucide-circle-x"
        title="Couldn’t load changes" :description="writesError"
        :actions="[{ label: 'Retry', color: 'neutral', variant: 'outline', onClick: loadWrites }]"
      />
      <div v-else-if="loadingWrites && !writes.length" class="space-y-2">
        <USkeleton v-for="n in 3" :key="n" class="h-16" />
      </div>
      <UEmpty
        v-else-if="!writes.length" icon="i-lucide-send" title="No changes sent"
        description="Settings changes sent from the dashboard will appear here."
      />
      <UCard v-else>
        <template #header>
          <CardTitle icon="i-lucide-send">
            Changes sent from the app
          </CardTitle>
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
    </template>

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
