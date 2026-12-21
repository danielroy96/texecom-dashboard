<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { BackupCompare, Field, FieldValue, PlanItem, Snapshot } from '~/utils/types'
import { ApiError } from '~/utils/errors'

// Backups: compare the panel with a snapshot, a Wintex account or Wintex's factory defaults, and
// put back what differs. The service writes only fields the app can change anyway, one item at a
// time, each journalled (so it can be undone from Settings history), and only from what the
// latest snapshot says the panel holds. Codes are never in a backup and never put back.

const { api } = useApi()
const { info, schema } = usePanel()
const { savedAt } = useChanges()
const toast = useToast()
const route = useRoute()

const snapshots = ref<Snapshot[]>([])
const chosenSnapshot = ref<number | undefined>()
const file = ref<File | null>(null)
const comparing = ref(false)
const error = ref<string | null>(null)
const result = ref<BackupCompare | null>(null)
const picked = ref(new Set<string>())
const riskAccepted = ref(false)
const confirming = ref(false)
const restoring = ref(false)
const progress = ref({ done: 0, of: 0 })
const stopped = ref<string | null>(null)
// The last restore's journal group, while it can be undone as a whole.
const lastRestore = ref<{ group: string, count: number } | null>(null)
const undoingRestore = ref(false)

onMounted(async () => {
  try {
    snapshots.value = (await api<{ snapshots: Snapshot[] | null }>('snapshots')).snapshots ?? []
  }
  catch {
    snapshots.value = []
  }
  const id = Number(route.query.snapshot)
  if (id && snapshots.value.some(s => s.id === id)) {
    chosenSnapshot.value = id
    await compare({ snapshot: id })
  }
})

const when = (t: string) => formatTime(t)

const snapshotItems = computed(() => snapshots.value.map(s => ({
  label: when(s.taken),
  value: s.id,
})))

/** Wintex's factory defaults for this panel: PE64_V6_ENG.def for an Elite 64 on V6 firmware. */
const defaultsFile = computed(() => {
  const p = info.value?.panel
  const n = p?.model.match(/\d+/)?.[0]
  const v = p?.firmware.match(/\d+/)?.[0]
  return n && v
    ? `PE${n}_V${v}_ENG.def`
    : null
})

async function compare(from: { snapshot: number } | { file: File }) {
  if (restoring.value || comparing.value)
    return
  if ('snapshot' in from)
    file.value = null
  comparing.value = true
  error.value = null
  stopped.value = null
  result.value = null
  try {
    result.value = 'snapshot' in from
      ? await api<BackupCompare>(`backups/compare?snapshot=${from.snapshot}`, { method: 'POST' })
      : await api<BackupCompare>(`backups/compare?name=${encodeURIComponent(from.file.name)}`, { method: 'POST', body: from.file })
    picked.value = new Set()
    riskAccepted.value = false
  }
  catch (err) {
    error.value = explainError(err)
  }
  finally {
    comparing.value = false
  }
}

// Changing the source invalidates both the comparison and its approval.
watch(chosenSnapshot, () => {
  result.value = null
  file.value = null
}, { flush: 'sync' })

// A file dropped or chosen is compared at once.
watch(file, (f) => {
  if (f)
    void compare({ file: f })
  else if (result.value?.file.kind !== 'snapshot')
    result.value = null
})

const fileTitle = computed(() => {
  const f = result.value?.file
  if (!f)
    return ''
  switch (f.kind) {
    case 'def': return `Wintex's factory defaults (${f.name})`
    case 'account': return `Wintex account ${f.name ?? ''}`.trim()
    case 'tdf': return `Wintex settings file ${f.name ?? ''}`.trim()
    case 'snapshot': return `The snapshot of ${when(snapshots.value.find(s => s.id === f.snapshot)?.taken ?? '')}`
  }
  return f.name ?? ''
})

function field(resource: string, key: string): Field | undefined {
  return schema.value?.resources.find(r => r.key === resource)?.fields.find(f => f.key === key)
}

function shown(resource: string, key: string, v: FieldValue) {
  const f = field(resource, key)
  return f
    ? formatValue(f, v)
    : String(v)
}

function title(resource: string, number: number, item?: string) {
  const res = schema.value?.resources.find(r => r.key === resource)
  return res?.names?.[number - res.first] ?? viewFor(resource).title(number, item
    ? { name: item }
    : {})
}

const keyOf = (p: PlanItem) => `${p.resource}/${p.number}`

function toggle(p: PlanItem, on: boolean) {
  const s = new Set(picked.value)
  if (on)
    s.add(keyOf(p))
  else
    s.delete(keyOf(p))
  picked.value = s
}

function pickAll(on: boolean) {
  picked.value = new Set(on
    ? result.value?.plan.map(keyOf)
    : [])
}

const chosen = computed(() => result.value?.plan.filter(p => picked.value.has(keyOf(p))) ?? [])
const risky = computed(() => chosen.value.some(p => p.risks && Object.keys(p.risks).length))
watch([picked, result], () => {
  riskAccepted.value = false
}, { flush: 'sync',
})
const live = useLivePanel()

const HELD: Record<string, string> = {
  'read-only': 'Read-only: set by the panel',
  'secret': 'A secret',
  'inapplicable': 'Does not apply to the restored configuration',
  'protected': 'Protected by the alarm service',
}
const heldReason = (r: string) => HELD[r] ?? `Not checked at a keypad yet, so the app doesn't change it (${r.replace(/^not verified \((.*)\)$/, '$1')})`

type Held = BackupCompare['held'][number]
const heldColumns: TableColumn<Held>[] = [
  {
    id: 'item',
    header: 'Item',
    meta: {
      class: { td: 'font-medium text-highlighted' },
    },
  },
  { id: 'setting', header: 'Setting' },
  { id: 'old', header: 'On the panel' },
  { id: 'new', header: 'In the backup' },
  {
    id: 'why',
    header: 'Why',
    meta: {
      class: { td: 'text-xs' },
    },
  },
]

/** Sends the chosen items a few at a time, so a long restore shows how it's going. */
async function restore() {
  if (restoring.value || !chosen.value.length || !live.value || (risky.value && !riskAccepted.value))
    return
  confirming.value = false
  const items = chosen.value
  const approved = riskAccepted.value
  restoring.value = true
  stopped.value = null
  lastRestore.value = null
  progress.value = { done: 0, of: items.length }
  let group: string | undefined
  try {
    for (let i = 0; i < items.length; i += 5) {
      const chunk = items.slice(i, i + 5).map(({ resource, number, values, expect }) => ({ resource, number, values, expect }))
      try {
        const res = await api<{ group?: string }>('backups/restore', {
          method: 'POST',
          body: { plan: chunk, confirm_risk: approved, group },
        })
        group = res.group ?? group
        progress.value.done += chunk.length
      }
      catch (err) {
        const done = err instanceof ApiError && Array.isArray(err.data.done)
          ? err.data.done.length
          : 0
        progress.value.done += done
        if (err instanceof ApiError && typeof err.data.group === 'string')
          group = err.data.group
        throw err
      }
    }
    toast.add({
      title: items.length === 1
        ? '1 item restored'
        : `${items.length} items restored`,
      description: 'Each change is in Settings history, where it can be undone.',
      color: 'success',
      icon: 'i-lucide-check',
    })
    result.value = null
  }
  catch (err) {
    const why = err instanceof ApiError && err.status === 423
      ? 'The alarm is armed. Disarm it, then compare again.'
      : err instanceof ApiError && err.status === 409
        ? 'The panel has changed since the latest snapshot. Take a new one (Settings history, Read again), then compare again.'
        : explainError(err)
    stopped.value = `Stopped after ${progress.value.done} of ${progress.value.of}. ${why}`
  }
  finally {
    restoring.value = false
    savedAt.value = Date.now()
    if (group && progress.value.done)
      lastRestore.value = { group, count: progress.value.done }
  }
}

// Where the restore is: what to compare with, what to put back, putting it back.
const steps = [
  {
    title: 'Compare',
    description: 'With a snapshot or a Wintex file',
    icon: 'i-lucide-git-compare',
    value: 'compare',
  },
  {
    title: 'Choose',
    description: 'Choose items to restore',
    icon: 'i-lucide-list-checks',
    value: 'choose',
  },
  {
    title: 'Restore',
    description: 'One item at a time, recorded',
    icon: 'i-lucide-archive-restore',
    value: 'restore',
  },
]
const step = computed(() => restoring.value || lastRestore.value || stopped.value
  ? 'restore'
  : result.value ? 'choose' : 'compare')

/** The plan as before-and-after boxes. */
const planGroups = computed(() => (result.value?.plan ?? []).map(p => ({
  key: keyOf(p),
  title: title(p.resource, p.number, p.item),
  rows: Object.entries(p.values).map(([k, v]) => ({
    label: field(p.resource, k)
      ? fieldLabel(field(p.resource, k)!)
      : k,
    ref: field(p.resource, k)?.ref,
    before: shown(p.resource, k, p.expect[k]!),
    after: shown(p.resource, k, v),
    risk: p.risks?.[k],
  })),
})))

/** Puts back what the panel held before the last restore, newest change first. */
async function undoRestore() {
  if (!lastRestore.value || !live.value || restoring.value || undoingRestore.value)
    return
  undoingRestore.value = true
  try {
    const res = await api<{ undone: unknown[] }>('writes/undo-group', {
      method: 'POST',
      body: { group: lastRestore.value.group },
    })
    toast.add({ title: `Restore undone: ${res.undone.length} ${res.undone.length === 1
      ? 'item'
      : 'items'} put back as they were`, color: 'success', icon: 'i-lucide-undo-2' })
    lastRestore.value = null
    savedAt.value = Date.now()
    result.value = null
  }
  catch (err) {
    // A stopped undo reports what it had undone as done: [{ undone: [...] }].
    const first = err instanceof ApiError && Array.isArray(err.data.done)
      ? err.data.done[0] as { undone?: unknown[] } | undefined
      : undefined
    const done = first?.undone?.length ?? 0
    toast.add({
      title: done
        ? `Undo stopped after ${done}`
        : 'Not undone',
      description: `${explainError(err)} The rest can be undone one by one in Settings history.`,
      color: 'error',
      icon: 'i-lucide-circle-x',
    })
  }
  finally {
    undoingRestore.value = false
    savedAt.value = Date.now()
  }
}
</script>

<template>
  <PagePanel
    id="backups"
    title="Backup and restore"
    icon="i-lucide-archive-restore"
    description="Compare the panel's settings with a snapshot, a Wintex account or Wintex's factory defaults, and put back what differs. Codes are never in a backup, and never put back."
  >
    <UAlert
      v-if="info?.history === false"
      color="neutral"
      variant="subtle"
      icon="i-lucide-archive-x"
      title="The alarm service keeps no snapshots"
      description="Comparing needs a snapshot of the panel, and the alarm service isn't set up to keep them."
    />

    <template v-else>
      <UStepper
        :items="steps" :model-value="step" disabled size="sm" class="w-full"
        :ui="{ description: 'hidden @md/panel:block', wrapper: 'px-1' }"
      />

      <div class="grid gap-4 @min-[46rem]/panel:grid-cols-2" :inert="restoring || comparing">
        <UCard>
          <template #header>
            <CardTitle icon="i-lucide-camera">
              A snapshot
            </CardTitle>
          </template>
          <p class="mb-3 text-sm text-muted">
            One of the copies in Settings history, to undo what's changed since.
          </p>
          <div class="@container/backup flex flex-wrap gap-2">
            <USelect v-model="chosenSnapshot" aria-label="Backup snapshot" :items="snapshotItems" placeholder="Choose a snapshot" class="min-w-0 flex-[1_1_13rem]" :ui="{ value: 'whitespace-normal text-start', itemLabel: 'whitespace-normal' }" />
            <UButton
              label="Compare"
              class="w-full justify-center @min-[21rem]/backup:w-auto"
              icon="i-lucide-git-compare"
              :disabled="chosenSnapshot === undefined"
              :loading="comparing && !file"
              @click="chosenSnapshot !== undefined && compare({ snapshot: chosenSnapshot })"
            />
          </div>
        </UCard>

        <UCard>
          <template #header>
            <CardTitle icon="i-lucide-file-up">
              A Wintex file
            </CardTitle>
          </template>
          <UFileUpload
            v-model="file"
            accept=".tdf,.def,.zip"
            icon="i-lucide-file-up"
            label="Drop a Wintex file here, or choose one"
            :description="`An account's .tdf from Wintex's Customers folder, a zip downloaded from Settings history, or the factory defaults from Wintex's Defaults folder${defaultsFile ? ` (for this panel, ${defaultsFile})` : ''}.`"
            layout="list"
            :disabled="comparing"
            class="min-h-36 w-full"
          />
        </UCard>
      </div>
    </template>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't compare" :description="error" />
    <UAlert v-if="stopped" color="error" variant="subtle" icon="i-lucide-circle-x" title="Restore stopped" :description="stopped" />
    <UAlert
      v-if="lastRestore"
      color="neutral"
      variant="subtle"
      icon="i-lucide-undo-2"
      :title="`${lastRestore.count} ${lastRestore.count === 1 ? 'item' : 'items'} put back from the backup`"
      description="Undo puts every one back as the panel had it, as long as nothing has changed them since."
      :actions="[{ label: 'Undo this restore', icon: 'i-lucide-undo-2', color: 'neutral', variant: 'outline', loading: undoingRestore, disabled: !live || restoring, onClick: undoRestore }]"
    />

    <UCard v-if="result">
      <template #header>
        <CardTitle icon="i-lucide-git-compare">
          {{ fileTitle }}
        </CardTitle>
        <p class="mt-1 text-sm text-muted">
          Latest panel snapshot · {{ when(result.panel.taken) }}, updated with subsequent dashboard writes. The service rechecks each proposed change.
          If something has changed since, take a new snapshot first (Settings history, Read again).
        </p>
      </template>

      <div class="space-y-4">
        <UAlert
          v-if="result.file.kind === 'tdf'"
          color="warning"
          variant="subtle"
          icon="i-lucide-circle-help"
          title="The file doesn't say which panel it's for"
          description="It's the right size for this panel. Check it's this panel's before putting anything back: a Wintex account's .cif says, so a zip with both is checked."
        />
        <UAlert
          v-if="result.file.kind === 'def'"
          color="neutral"
          variant="subtle"
          icon="i-lucide-factory"
          title="Factory defaults"
          description="Everything an installer set differs from these: zone types, names, timers. Pick only what you mean to reset."
        />

        <UEmpty
          v-if="!result.plan.length && !result.held.length"
          icon="i-lucide-check"
          title="The panel matches it"
          description="No setting the app knows about differs."
          variant="naked"
        />

        <div v-if="result.plan.length" class="space-y-2" :inert="restoring">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-sm">
              {{ result.plan.length }} {{ result.plan.length === 1 ? 'item differs' : 'items differ' }}. Select the items to restore.
            </p>
            <div class="flex gap-1">
              <UButton size="xs" color="neutral" variant="ghost" label="All" @click="pickAll(true)" />
              <UButton size="xs" color="neutral" variant="ghost" label="None" @click="pickAll(false)" />
            </div>
          </div>
          <DiffList :groups="planGroups" before-label="Latest panel snapshot" after-label="Selected backup">
            <template #leading="{ group }">
              <UCheckbox
                :model-value="picked.has(group.key)"
                :aria-label="`Restore ${group.title}`"
                @update:model-value="v => toggle(result!.plan.find(p => keyOf(p) === group.key)!, v === true)"
              />
            </template>
          </DiffList>
        </div>

        <UCollapsible v-if="result.held.length">
          <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" :label="`${result.held.length} ${result.held.length === 1 ? 'difference' : 'differences'} the app won't put back`" />
          <template #content>
            <UTable :data="result.held" :columns="heldColumns" class="mt-2" :ui="{ th: 'py-2', td: 'py-2 align-top whitespace-normal break-words' }">
              <template #item-cell="{ row: { original: h } }">
                {{ title(h.resource, h.number, h.item) }}
              </template>
              <template #setting-cell="{ row: { original: h } }">
                {{ field(h.resource, h.field)?.label ?? h.field }}
              </template>
              <template #old-cell="{ row: { original: h } }">
                {{ shown(h.resource, h.field, h.old) }}
              </template>
              <template #new-cell="{ row: { original: h } }">
                <span class="text-highlighted">{{ shown(h.resource, h.field, h.new) }}</span>
              </template>
              <template #why-cell="{ row: { original: h } }">
                {{ heldReason(h.reason) }}
              </template>
            </UTable>
          </template>
        </UCollapsible>
        <p v-if="result.unmapped" class="text-xs text-muted">
          {{ result.unmapped }} more {{ result.unmapped === 1 ? 'range' : 'ranges' }} of memory differ that no setting covers yet. They aren't put back.
        </p>
        <p v-if="result.file.records" class="text-xs text-muted">
          The file also has {{ result.file.records }} of Wintex's own labels. They stay in Wintex: the panel doesn't keep them.
        </p>

        <template v-if="result.plan.length">
          <UAlert v-if="!info?.writes" color="neutral" variant="subtle" icon="i-lucide-lock" title="Changes are turned off on the service" description="Sending changes is turned off in the alarm service's settings, so this can be compared but not put back." />
          <UAlert v-else-if="risky" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Some of these are risky settings">
            <template #description>
              <p>Review the effects shown under each change.</p>
              <UCheckbox v-model="riskAccepted" :disabled="restoring" class="mt-2" label="I understand the effects of restoring these settings" />
            </template>
          </UAlert>
          <div class="flex items-center justify-end gap-3">
            <UProgress v-if="restoring" :model-value="progress.done" :max="progress.of" class="max-w-48" />
            <UButton
              color="primary"
              icon="i-lucide-archive-restore"
              :label="chosen.length === 1 ? 'Restore 1 item' : `Restore ${chosen.length} items`"
              :disabled="!live || !chosen.length || !info?.writes || (risky && !riskAccepted)"
              :loading="restoring"
              @click="confirming = true"
            />
          </div>
        </template>
      </div>
    </UCard>

    <UModal
      :open="confirming"
      title="Restore these settings to the panel?"
      :description="`${chosen.length} ${chosen.length === 1 ? 'item' : 'items'} · ${fileTitle}`"
      @update:open="v => { if (!v) confirming = false }"
    >
      <template #body>
        <p class="text-sm">
          The panel's settings change to the backup's, one item at a time, with every area disarmed.
          Each change is recorded in Settings history and can be undone there. The restore stops if a value has changed since comparison.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = false" />
          <UButton color="primary" icon="i-lucide-archive-restore" :label="`Restore ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}`" :disabled="!live" @click="restore" />
        </div>
      </template>
    </UModal>
  </PagePanel>
</template>
