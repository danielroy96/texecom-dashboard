<script setup lang="ts">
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
const fileInput = ref<HTMLInputElement | null>(null)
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
    snapshots.value = (await api<{ snapshots: Snapshot[] }>('snapshots')).snapshots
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

function when(t: string) {
  return new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}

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

function chooseFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f)
    compare({ file: f })
  ;(e.target as HTMLInputElement).value = ''
}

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
watch(risky, (r) => {
  if (!r)
    riskAccepted.value = false
})

const HELD: Record<string, string> = {
  'read-only': 'Read-only: set by the panel',
  'secret': 'A secret',
  'protected': 'Protected by the alarm service',
}
const heldReason = (r: string) => HELD[r] ?? `Not checked at a keypad yet, so the app doesn't change it (${r.replace(/^not verified \((.*)\)$/, '$1')})`

/** Sends the chosen items a few at a time, so a long restore shows how it's going. */
async function restore() {
  confirming.value = false
  const items = chosen.value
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
          body: { plan: chunk, confirm_risk: riskAccepted.value, group },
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
        ? '1 item put back'
        : `${items.length} items put back`,
      description: 'Each change is in Settings history, where it can be undone.',
      color: 'success',
      icon: 'i-lucide-check',
    })
    result.value = null
  }
  catch (err) {
    const why = err instanceof ApiError && err.status === 423
      ? 'The alarm is set. Unset it, then compare again.'
      : err instanceof ApiError && err.status === 409
        ? 'The panel has changed since the latest snapshot. Take a new one (Settings history, Check now), then compare again.'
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

/** Puts back what the panel held before the last restore, newest change first. */
async function undoRestore() {
  if (!lastRestore.value)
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
  <div class="space-y-4">
    <PageHeader
      title="Backup and restore"
      icon="i-lucide-archive-restore"
      description="Compare the panel's settings with a snapshot, a Wintex account or Wintex's factory defaults, and put back what differs. Codes are never in a backup, and never put back."
    />

    <UAlert
      v-if="info?.history === false"
      color="neutral"
      variant="subtle"
      icon="i-lucide-archive-x"
      title="The alarm service keeps no snapshots"
      description="Comparing needs a snapshot of the panel, and the alarm service has no data folder set."
    />

    <div v-else class="grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">
            A snapshot
          </h2>
        </template>
        <p class="mb-3 text-sm text-muted">
          One of the copies in Settings history, to undo what's changed since.
        </p>
        <div class="flex gap-2">
          <USelect v-model="chosenSnapshot" :items="snapshotItems" placeholder="Choose a snapshot" class="min-w-0 flex-1" />
          <UButton
            label="Compare"
            icon="i-lucide-git-compare"
            :disabled="chosenSnapshot === undefined"
            :loading="comparing"
            @click="chosenSnapshot !== undefined && compare({ snapshot: chosenSnapshot })"
          />
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">
            A Wintex file
          </h2>
        </template>
        <p class="mb-3 text-sm text-muted">
          An account's <span class="font-mono">.tdf</span> from Wintex's Customers folder, a zip downloaded from Settings history,
          or the factory defaults from Wintex's Defaults folder.
          <template v-if="defaultsFile">
            For this panel that's <span class="font-mono">{{ defaultsFile }}</span>.
          </template>
        </p>
        <input ref="fileInput" type="file" accept=".tdf,.def,.zip" class="hidden" @change="chooseFile">
        <UButton label="Choose a file…" icon="i-lucide-file-up" color="neutral" variant="outline" :loading="comparing" @click="fileInput?.click()" />
      </UCard>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't compare" :description="error" />
    <UAlert v-if="stopped" color="error" variant="subtle" icon="i-lucide-circle-x" title="Not all put back" :description="stopped" />
    <UAlert
      v-if="lastRestore"
      color="neutral"
      variant="subtle"
      icon="i-lucide-undo-2"
      :title="`${lastRestore.count} ${lastRestore.count === 1 ? 'item' : 'items'} put back from the backup`"
      description="Undo puts every one back as the panel had it, as long as nothing has changed them since."
      :actions="[{ label: 'Undo this restore', color: 'neutral', variant: 'outline', loading: undoingRestore, onClick: undoRestore }]"
    />

    <UCard v-if="result">
      <template #header>
        <h2 class="font-semibold text-highlighted">
          {{ fileTitle }}
        </h2>
        <p class="mt-1 text-sm text-muted">
          Compared with the panel as the snapshot of {{ when(result.panel.taken) }} has it.
          If something has changed since, take a new snapshot first (Settings history, Check now).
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

        <p v-if="!result.plan.length && !result.held.length" class="text-sm text-muted">
          The panel matches it: no setting the app knows about differs.
        </p>

        <div v-if="result.plan.length" class="space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-sm">
              {{ result.plan.length }} {{ result.plan.length === 1 ? 'item differs' : 'items differ' }}. Tick what to put back.
            </p>
            <div class="flex gap-1">
              <UButton size="xs" color="neutral" variant="ghost" label="All" @click="pickAll(true)" />
              <UButton size="xs" color="neutral" variant="ghost" label="None" @click="pickAll(false)" />
            </div>
          </div>
          <div v-for="p in result.plan" :key="keyOf(p)" class="rounded-lg border border-default">
            <div class="flex items-center gap-2 border-b border-default px-4 py-2">
              <UCheckbox :model-value="picked.has(keyOf(p))" @update:model-value="v => toggle(p, v === true)" />
              <span class="font-medium text-highlighted">{{ title(p.resource, p.number, p.item) }}</span>
            </div>
            <dl class="divide-y divide-default">
              <div v-for="(v, k) in p.values" :key="k" class="grid grid-cols-3 gap-2 px-4 py-2 text-sm">
                <dt class="text-muted">
                  {{ field(p.resource, String(k))?.label ?? k }}
                </dt>
                <dd class="text-muted line-through">
                  {{ shown(p.resource, String(k), p.expect[k]!) }}
                </dd>
                <dd class="font-medium text-highlighted">
                  {{ shown(p.resource, String(k), v) }}
                </dd>
                <p v-if="p.risks?.[k]" class="col-span-3 flex items-start gap-1.5 text-xs text-warning">
                  <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-3.5 shrink-0" />
                  {{ p.risks[k] }}
                </p>
              </div>
            </dl>
          </div>
        </div>

        <UCollapsible v-if="result.held.length">
          <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" :label="`${result.held.length} ${result.held.length === 1 ? 'difference' : 'differences'} the app won't put back`" />
          <template #content>
            <ul class="mt-2 space-y-1 text-sm">
              <li v-for="h in result.held" :key="`${h.resource}/${h.number}/${h.field}`">
                <span class="font-medium">{{ title(h.resource, h.number, h.item) }}</span>
                · {{ field(h.resource, h.field)?.label ?? h.field }}:
                <span class="text-muted line-through">{{ shown(h.resource, h.field, h.old) }}</span> → {{ shown(h.resource, h.field, h.new) }}
                <span class="block text-xs text-muted">{{ heldReason(h.reason) }}</span>
              </li>
            </ul>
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
              <p>Read what each risks, above.</p>
              <UCheckbox v-model="riskAccepted" class="mt-2" label="I understand, put them back anyway" />
            </template>
          </UAlert>
          <div class="flex items-center justify-end gap-3">
            <UProgress v-if="restoring" :model-value="progress.done" :max="progress.of" class="max-w-48" />
            <UButton
              color="warning"
              icon="i-lucide-archive-restore"
              :label="chosen.length === 1 ? 'Put back 1 item' : `Put back ${chosen.length} items`"
              :disabled="!chosen.length || !info?.writes || (risky && !riskAccepted)"
              :loading="restoring"
              @click="confirming = true"
            />
          </div>
        </template>
      </div>
    </UCard>

    <UModal
      :open="confirming"
      title="Put these back on the panel?"
      :description="`${chosen.length} ${chosen.length === 1 ? 'item' : 'items'} · ${fileTitle}`"
      @update:open="v => { if (!v) confirming = false }"
    >
      <template #body>
        <p class="text-sm">
          The panel's settings change to the backup's, one item at a time, with every area unset.
          Each change is recorded in Settings history and can be undone there. If the panel no longer
          holds what the snapshot says, it stops rather than overwrite something newer.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = false" />
          <UButton color="warning" icon="i-lucide-archive-restore" label="Put back" @click="restore" />
        </div>
      </template>
    </UModal>
  </div>
</template>
