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
const comparison = useTemplateRef('comparison')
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

const source = ref('snapshot')
const sources = [
  { label: 'Snapshot', icon: 'i-lucide-camera', value: 'snapshot' },
  { label: 'Wintex file', icon: 'i-lucide-file-up', value: 'file' },
]
const loading = ref(true)
const listError = ref<string | null>(null)
const selected = computed(() => snapshots.value.find(s => s.id === chosenSnapshot.value))
const when = (t: string) => formatTime(t, { seconds: true })

async function loadSnapshots() {
  loading.value = true
  listError.value = null
  try {
    snapshots.value = (await api<{ snapshots: Snapshot[] | null }>('snapshots')).snapshots ?? []
  }
  catch (err) {
    listError.value = explainError(err)
    return
  }
  finally {
    loading.value = false
  }
  if (route.query.snapshot && source.value === 'snapshot') {
    const id = Number(route.query.snapshot)
    if (snapshots.value.some(s => s.id === id)) {
      chosenSnapshot.value = id
      await compare({ snapshot: id })
    }
    else {
      error.value = 'This snapshot is no longer available. Choose another snapshot.'
    }
  }
}
onMounted(loadSnapshots)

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
  if (restoring.value || comparing.value || undoingRestore.value)
    return
  resetComparison()
  comparing.value = true
  try {
    result.value = 'snapshot' in from
      ? await api<BackupCompare>(`backups/compare?snapshot=${from.snapshot}`, { method: 'POST' })
      : await api<BackupCompare>(`backups/compare?name=${encodeURIComponent(from.file.name)}`, { method: 'POST', body: from.file })
  }
  catch (err) {
    error.value = explainError(err)
  }
  finally {
    comparing.value = false
  }
  await nextTick()
  const heading = comparison.value
  if (heading && !document.querySelector('[role="dialog"]')) {
    heading.focus({ preventScroll: true })
    if (heading.getBoundingClientRect().bottom > window.innerHeight - 150)
      heading.scrollIntoView({ block: 'start' })
  }
}

function resetComparison() {
  result.value = null
  error.value = null
  stopped.value = null
  picked.value = new Set()
  confirming.value = false
}

watch([chosenSnapshot, source], resetComparison, { flush: 'sync' })
watch(source, () => {
  file.value = null
})

function chooseFile(f?: File | null) {
  resetComparison()
  file.value = null
  if (!f)
    return
  if (!/\.(?:tdf|def|zip)$/i.test(f.name)) {
    error.value = 'Choose a Wintex settings file (.tdf), factory defaults (.def) or an account (.zip).'
    return
  }
  if (!f.size || f.size > (1 << 20)) {
    error.value = f.size ? 'Choose a file no larger than 1 MB.' : 'This file is empty. Choose another file.'
    return
  }
  file.value = f
  void compare({ file: f })
}

const fileTitle = computed(() => {
  const f = result.value?.file
  if (!f)
    return ''
  switch (f.kind) {
    case 'def': return `Wintex's factory defaults (${f.name})`
    case 'account': return `Wintex account ${f.name ?? ''}`.trim()
    case 'tdf': return `Wintex settings file ${f.name ?? ''}`.trim()
    case 'snapshot': return `Snapshot #${f.snapshot} · ${when(selected.value?.taken ?? '')}`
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
    title: 'Source',
    icon: 'i-lucide-git-compare',
    value: 'compare',
  },
  {
    title: 'Choose items',
    icon: 'i-lucide-list-checks',
    value: 'choose',
  },
  {
    title: 'Restore',
    icon: 'i-lucide-archive-restore',
    value: 'restore',
  },
]
const step = computed(() => {
  if (restoring.value || stopped.value)
    return 'restore'
  if (result.value)
    return 'choose'
  return !comparing.value && lastRestore.value && !error.value
    ? 'restore'
    : 'compare'
})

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
    requires="schema"
    description="Compare settings before choosing what to restore. User codes are excluded."
  >
    <UAlert
      v-if="info?.history === false"
      color="neutral" variant="subtle" icon="i-lucide-archive-x"
      title="Snapshots are turned off"
      description="The alarm service needs a panel snapshot to compare settings, including Wintex files."
    />

    <template v-else>
      <UStepper
        :items="steps" :model-value="step" disabled size="sm" class="mx-auto w-full max-w-3xl"
        :ui="{ wrapper: 'px-0.5' }"
      />

      <UCard :inert="restoring || comparing || undoingRestore" :ui="{ body: 'space-y-4' }">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <UTabs
            v-model="source" :items="sources" :content="false" aria-label="Backup source"
            class="w-full @md/panel:w-auto"
            :ui="{ trigger: 'px-2 @max-xs/panel:text-xs' }"
          />
          <UButton
            to="/history" variant="link" color="neutral" size="sm" trailing-icon="i-lucide-arrow-right"
            label="Settings history" class="-mx-2 @max-md/panel:hidden"
          />
        </div>
        <USkeleton v-if="loading" class="h-10 w-full" />
        <UAlert
          v-else-if="listError && source === 'snapshot'"
          title="Couldn’t load snapshots" :description="listError" color="error" variant="subtle" icon="i-lucide-circle-x"
          :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: loadSnapshots }]"
        />
        <UEmpty
          v-else-if="!listError && !snapshots.length"
          title="No snapshots yet" icon="i-lucide-camera" variant="naked" size="sm"
          description="The first comparison needs a snapshot. Open Settings history and choose Read again to take one."
          :actions="[{ label: 'Settings history', to: '/history', trailingIcon: 'i-lucide-arrow-right' }]"
        />
        <div v-else-if="source === 'snapshot'" class="@container/backup flex flex-wrap items-start gap-2">
          <div class="min-w-0 flex-[1_1_15rem] space-y-2">
            <SnapshotPicker v-model="chosenSnapshot" :snapshots="snapshots" label="Backup snapshot" class="w-full" />
            <p class="text-xs text-muted">
              <template v-if="selected">
                {{ snapshotOption(selected).description }} · {{ selected.panel }} {{ selected.firmware }}
              </template>
              <template v-else>
                Compare the panel with a copy from Settings history.
              </template>
            </p>
          </div>
          <UButton
            label="Compare" class="w-full justify-center @min-[23rem]/backup:w-auto"
            icon="i-lucide-git-compare" :disabled="!selected" :loading="comparing"
            @click="selected && compare({ snapshot: selected.id })"
          />
        </div>
        <template v-else>
          <UFileUpload
            :model-value="file" accept=".tdf,.def,.zip" reset :file-image="false"
            :icon="file ? false : 'i-lucide-file-up'"
            :label="file ? 'Choose another file' : 'Choose or drop a Wintex file to compare'"
            :description="file ? undefined : 'Settings (.tdf), factory defaults (.def) or an account (.zip) · Up to 1 MB'"
            :ui="file ? { base: 'p-1', wrapper: 'p-1', label: 'mt-0' } : undefined"
            layout="list" :disabled="comparing" class="w-full"
            @update:model-value="chooseFile"
            @reject="files => chooseFile(files[0] ?? null)"
          />
          <p v-if="!file" class="text-xs wrap-anywhere text-muted">
            For an account, include the .cif and .tdf files in the same zip.
            <template v-if="defaultsFile">
              Factory defaults for this panel use {{ defaultsFile }}.
            </template>
          </p>
          <UButton v-if="file" :loading="comparing" class="justify-center @max-md/panel:w-full" label="Compare again" icon="i-lucide-git-compare" @click="compare({ file })" />
        </template>
      </UCard>
      <UProgress v-if="comparing" aria-label="Comparing settings" size="xs" />
    </template>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn’t compare" :description="error" />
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
        <div ref="comparison" class="jump-target" tabindex="-1" role="group" :aria-label="fileTitle">
          <CardTitle icon="i-lucide-git-compare">
            {{ fileTitle }}
          </CardTitle>
          <p class="mt-1 text-sm text-muted">
            Compared with panel snapshot #{{ result.panel.id }} from {{ when(result.panel.taken) }} and any later changes sent from the dashboard.
          </p>
        </div>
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
