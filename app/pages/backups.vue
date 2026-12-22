<script setup lang="ts">
import type { DiffGroup } from '~/components/DiffList.vue'
import type { BackupCompare } from '~/utils/types'
import { ApiError } from '~/utils/errors'

// Backups: compare the panel with a snapshot, a Wintex account or Wintex's factory defaults, and
// put back what differs. The service writes only fields the app can change anyway, one item at a
// time, each journalled (so it can be undone from Settings history), and only from what the
// latest snapshot says the panel holds. Codes, tags and the UDL password are put back too, and stay
// hidden here until shown.

const { api } = useApi()
const { readWrites, undoWrites } = useWriteHistory()
const { info, schema } = usePanel()
const { savedAt } = useChanges()
const toast = useToast()
const route = useRoute()

const { data: list, error: readError, loading, refresh } = usePanelRead('snapshots')
const snapshots = computed(() => list.value?.snapshots ?? [])
const listError = computed(() => readError.value && !loading.value
  ? explainError(readError.value)
  : null)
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
const stopped = ref<{ action: 'Restore' | 'Undo', message: string, checkWrites: boolean } | null>(null)
const completed = ref(false)
const outcome = useTemplateRef('outcome')
// The last restore's journal group, while it can be undone as a whole.
const lastRestore = ref<{ group: string, source: string } | null>(null)
const undoChanges = shallowRef<DiffGroup[]>([])
const readingUndo = ref(false)
const undoReadError = ref<string | null>(null)
const reviewUndo = ref(false)
const undoingRestore = ref(false)

const source = ref('snapshot')
const sources = [
  { label: 'Snapshot', icon: 'i-lucide-camera', value: 'snapshot' },
  { label: 'Wintex file', icon: 'i-lucide-file-up', value: 'file' },
]
const selected = computed(() => snapshots.value.find(s => s.id === chosenSnapshot.value))
const when = (t: string) => formatTime(t, { seconds: true })

async function loadSnapshots() {
  // A snapshot in the last list still exists (they're kept). One that isn't may be new.
  if (!snapshots.value.some(s => s.id === Number(route.query.snapshot))) {
    const { status } = await refresh()
    if (status !== 'success')
      return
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
  if (restoring.value || comparing.value || undoingRestore.value || readingUndo.value)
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
  if (heading && document.activeElement === document.body) {
    heading.focus({ preventScroll: true })
    if (heading.getBoundingClientRect().bottom > window.innerHeight - 150)
      heading.scrollIntoView({ block: 'start' })
  }
}

function resetComparison() {
  result.value = null
  error.value = null
  stopped.value = null
  completed.value = false
  lastRestore.value = null
  undoReadError.value = null
  undoChanges.value = []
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

const planGroups = computed(() => comparisonGroups(planChanges(result.value?.plan ?? []), schema.value))
const heldGroups = computed(() => comparisonGroups(result.value?.held ?? [], schema.value))
const chosen = computed(() => result.value?.plan.filter(p => picked.value.has(`${p.resource}/${p.number}`)) ?? [])
const review = computed(() => planGroups.value.filter(g => picked.value.has(g.key)))
const risky = computed(() => review.value.some(g => g.rows.some(r => r.risk)))
watch([picked, result, confirming], () => {
  riskAccepted.value = false
}, { flush: 'sync' })
const live = useLivePanel()

const canRestore = computed(() => live.value && info.value?.writes && chosen.value.length > 0
  && !restoring.value && !undoingRestore.value && (!risky.value || riskAccepted.value))

/** Sends the chosen items a few at a time, so a long restore shows how it's going. */
async function restore() {
  if (!canRestore.value || !confirming.value)
    return
  const items = chosen.value
  const approved = riskAccepted.value
  restoring.value = true
  stopped.value = null
  lastRestore.value = null
  progress.value = { done: 0, of: items.length }
  let group: string | undefined
  let confirmed = false
  try {
    for (let i = 0; i < items.length; i += 5) {
      if (!live.value || !info.value?.writes)
        throw new Error('The panel connection was lost. Check Settings history before comparing again.')
      const chunk = items.slice(i, i + 5).map(({ resource, number, values, expect }) => ({ resource, number, values, expect }))
      try {
        const res = await api<{ group?: string }>('backups/restore', {
          method: 'POST',
          body: {
            plan: chunk,
            confirm_risk: approved,
            group,
            codes_to_come: codesToCome(items.slice(i + 5)),
          },
        })
        group = res.group ?? group
        progress.value.done += chunk.length
      }
      catch (err) {
        const done = err instanceof ApiError && Array.isArray(err.data.done)
          ? err.data.done.length
          : 0
        progress.value.done += done
        // A lost reply can hide additional writes in the group. Only offer
        // an immediate Undo when we know exactly which items it covers.
        confirmed = err instanceof ApiError && (typeof err.data.stopped_at === 'number' || errorCode(err) === 'in_use')
        if (err instanceof ApiError && typeof err.data.group === 'string')
          group = err.data.group
        throw err
      }
    }
    confirmed = true
    completed.value = true
  }
  catch (err) {
    const partial = err instanceof ApiError && Array.isArray(err.data.written) && err.data.written.length > 0
    const lost = err instanceof ApiError && (!err.status || err.status === 504)
    let why = explainError(err)
    if (partial)
      why = 'Some fields in this item were written. Check Changes in Settings history for the exact settings.'
    else if (lost)
      why = 'No reply from the alarm service. More settings may have changed. Check Changes in Settings history before comparing again.'
    else if (err instanceof ApiError && err.status === 423)
      why = 'All areas must be disarmed. Check the area status, then compare again.'
    else if (err instanceof ApiError && err.status === 409 && !errorCode(err))
      why = 'Settings changed after the comparison. In Settings history, choose Take snapshot, then compare again.'
    const item = review.value[progress.value.done]
    const where = item && err instanceof ApiError && typeof err.data.stopped_at === 'number'
      ? ` Stopped at ${item.title}.`
      : ''
    stopped.value = {
      action: 'Restore',
      checkWrites: partial || lost,
      message: `${progress.value.done} of ${progress.value.of} confirmed restored.${where} ${why}`,
    }
  }
  finally {
    // A failed request can include successful writes. Retire this plan even
    // when the final reply was lost so a retry always needs a fresh comparison.
    confirming.value = false
    restoring.value = false
    if (confirmed && group)
      lastRestore.value = { group, source: fileTitle.value }
    result.value = null
    picked.value = new Set()
    savedAt.value = Date.now()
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
  if (restoring.value || stopped.value || completed.value)
    return 'restore'
  if (result.value)
    return 'choose'
  return 'compare'
})

// Preview the journal, not the plan. There can be multiple writes per
// item, including a field the service saved before another field failed.
async function reviewLastRestore() {
  const last = lastRestore.value
  if (!last || readingUndo.value || undoingRestore.value || comparing.value)
    return
  readingUndo.value = true
  undoReadError.value = null
  try {
    // Straight from the service, never the cache: this is what gets undone.
    const journal = journalItems(await readWrites(), schema.value)
    const remaining = pendingRestores(journal).get(last.group)
    if (!remaining?.length) {
      undoReadError.value = 'No changes remain to undo for this restore. Check Settings history.'
      return
    }
    undoChanges.value = remaining.map(row => row.change)
    reviewUndo.value = true
  }
  catch (err) {
    undoReadError.value = `Couldn’t load the changes to undo. ${explainError(err)}`
  }
  finally {
    readingUndo.value = false
  }
}

/** Puts back what the panel held before the last restore, newest change first. */
async function undoRestore() {
  if (!reviewUndo.value || !lastRestore.value || !live.value || !info.value?.writes || restoring.value || undoingRestore.value || comparing.value)
    return
  undoingRestore.value = true
  try {
    const n = await undoWrites(lastRestore.value.group)
    toast.add({
      title: 'Restore undone',
      description: n === 1
        ? '1 change undone.'
        : `${n} changes undone.`,
      color: 'success',
      icon: 'i-lucide-undo-2',
    })
    resetComparison()
  }
  catch (err) {
    const done = undoneCount(err)
    resetComparison()
    stopped.value = {
      action: 'Undo',
      checkWrites: true,
      message: `${done} ${done === 1
        ? 'change'
        : 'changes'} confirmed undone. ${explainError(err)} Check the remaining changes in Settings history.`,
    }
  }
  finally {
    reviewUndo.value = false
    undoingRestore.value = false
    savedAt.value = Date.now()
    await nextTick()
    showOutcome()
  }
}

// Keep the running operation on screen. Escape, Back and a second click
// must not interrupt the review while the service is still writing.
onBeforeRouteLeave(() => !restoring.value && !undoingRestore.value)
function showOutcome() {
  if (!stopped.value && !completed.value)
    return
  outcome.value?.focus({ preventScroll: true })
  outcome.value?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <PagePanel
    id="backups"
    title="Backup and restore"
    icon="i-lucide-archive-restore"
    requires="schema"
    description="Compare settings and codes before choosing what to restore."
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

      <UCard :inert="restoring || comparing || undoingRestore || readingUndo" :ui="{ body: 'space-y-4' }">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <UTabs
            v-model="source" variant="link" :items="sources" :content="false" aria-label="Backup source"
            class="w-full @md/panel:w-auto"
            :ui="{ trigger: 'px-2 @max-xs/panel:text-xs' }"
          />
          <UButton
            to="/history" variant="link" color="neutral" size="sm" trailing-icon="i-lucide-arrow-right"
            label="Settings history" class="-mx-2 @max-md/panel:hidden"
          />
        </div>
        <USkeleton v-if="loading && !snapshots.length" class="h-10 w-full" />
        <UAlert
          v-else-if="listError && source === 'snapshot'"
          title="Couldn’t load snapshots" :description="listError" color="error" variant="subtle" icon="i-lucide-circle-x"
          :actions="[{ label: 'Retry', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: loadSnapshots }]"
        />
        <UEmpty
          v-else-if="!listError && !snapshots.length"
          title="No snapshots yet" icon="i-lucide-camera" variant="naked" size="sm"
          description="The first comparison needs a snapshot. Open Settings history and choose Take snapshot."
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
    <div v-if="stopped || completed" ref="outcome" class="jump-target" tabindex="-1" role="status">
      <UAlert
        :color="stopped ? 'error' : 'success'" variant="subtle"
        :icon="stopped ? 'i-lucide-circle-x' : 'i-lucide-check'"
        :title="stopped ? `${stopped.action} interrupted` : (progress.done === 1 ? '1 item restored' : `${progress.done} items restored`)"
        :description="stopped?.message ?? 'Each change is recorded in Settings history, where you can also undo it.'"
      >
        <template #actions>
          <UButton
            v-if="lastRestore" label="Undo this restore" icon="i-lucide-undo-2" color="neutral" variant="outline" size="sm"
            :disabled="!live || !info?.writes || comparing" :loading="readingUndo || undoingRestore" @click="reviewLastRestore"
          />
          <UButton
            label="Settings history" :to="completed || stopped?.checkWrites ? '/history?tab=changes' : '/history'" trailing-icon="i-lucide-arrow-right" color="neutral" variant="outline" size="sm"
          />
        </template>
      </UAlert>
    </div>
    <UAlert
      v-if="undoReadError" color="error" variant="subtle" icon="i-lucide-circle-x"
      title="Undo unavailable" :description="undoReadError"
    />
    <UndoReview
      v-if="lastRestore" v-model:open="reviewUndo" :changes="undoChanges" :description="lastRestore.source"
      restore :busy="undoingRestore" @confirm="undoRestore"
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
          description="Check the file belongs to this panel. To verify the model and version, upload a zip containing the matching .cif and .tdf files."
        />
        <UAlert
          v-if="result.file.kind === 'def'"
          color="neutral"
          variant="subtle"
          icon="i-lucide-factory"
          title="Factory defaults"
          description="Restoring defaults can reset zone types, names and timers. Select only the items you want to reset. Codes and passwords aren’t compared."
        />
        <UAlert
          v-else-if="result.file.secrets === false"
          color="warning"
          variant="subtle"
          icon="i-lucide-key-round"
          title="This backup doesn’t include all codes"
          description="Some or all of the user codes, tags and UDL password are missing from it. They aren’t compared, and restoring leaves them as they are."
        />

        <UEmpty
          v-if="!result.plan.length && !result.held.length"
          icon="i-lucide-check"
          title="No differences in known settings"
          description="There are no settings to restore."
          variant="naked"
        />

        <template v-if="result.plan.length">
          <UAlert
            v-if="!info?.writes" color="neutral" variant="subtle" icon="i-lucide-lock"
            title="Read-only comparison" description="The alarm service has settings changes turned off."
          />
          <p v-else class="text-sm text-muted">
            Select an item to restore all its listed changes.
          </p>
          <ComparisonList
            :model-value="info?.writes ? picked : undefined" :groups="planGroups"
            label="Backup changes" before-label="On panel" after-label="In backup"
            @update:model-value="v => { if (v) picked = v }"
          />
        </template>
        <UAccordion
          v-if="result.held.length"
          :items="[{ label: `${result.held.length} ${result.held.length === 1 ? 'difference' : 'differences'} excluded from restore`, icon: 'i-lucide-lock' }]"
          :ui="{ label: 'whitespace-normal text-start' }"
        >
          <template #body>
            <ComparisonList :groups="heldGroups" label="Excluded differences" before-label="On panel" after-label="In backup" />
          </template>
        </UAccordion>
        <p v-if="result.unmapped" class="text-xs text-muted">
          {{ result.unmapped }} more {{ result.unmapped === 1 ? 'range' : 'ranges' }} of memory differ that no setting covers yet. They aren't put back.
        </p>
        <p v-if="result.file.records" class="text-xs text-muted">
          The file also has {{ result.file.records }} of Wintex's own labels. They stay in Wintex: the panel doesn't keep them.
        </p>
      </div>
    </UCard>

    <template v-if="result?.plan.length && info?.writes" #footer>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span role="status" class="text-sm text-muted tabular-nums @max-xs/panel:text-xs">
          {{ chosen.length }} of {{ result.plan.length }} selected
        </span>
        <UButton
          label="Review restore" icon="i-lucide-git-compare"
          :disabled="!chosen.length || restoring || undoingRestore" @click="confirming = true"
        />
      </div>
    </template>

    <UModal
      v-model:open="confirming" :dismissible="!restoring" :close="!restoring"
      :title="restoring ? 'Restoring settings' : 'Review restore'" :description="fileTitle"
      :ui="{ content: 'sm:max-w-2xl' }"
      @after:leave="showOutcome"
    >
      <template #body>
        <div v-if="restoring" class="space-y-3">
          <p role="status" class="text-sm tabular-nums">
            {{ progress.done }} of {{ progress.of }} restored
          </p>
          <UProgress :model-value="progress.done" :max="progress.of" aria-label="Restore progress" />
        </div>
        <div v-else tabindex="0" role="region" aria-label="Restore details" class="jump-target space-y-4">
          <p class="text-sm">
            All areas must be disarmed. Restoring stops if a value has changed.
            Completed changes are recorded in Settings history.
          </p>
          <ChangeRisks v-model="riskAccepted" :groups="review" label="I understand the effects of restoring these settings" />
          <ComparisonList :groups="review" label="Selected items" before-label="On panel" after-label="In backup" />
        </div>
      </template>
      <template v-if="!restoring" #footer>
        <div class="w-full space-y-2">
          <p v-if="!live" role="status" class="text-sm text-muted">
            Waiting for a live connection to the panel.
          </p>
          <div class="flex flex-wrap justify-end gap-2">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="confirming = false" />
            <UButton
              icon="i-lucide-archive-restore"
              :label="`Restore ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}`"
              :disabled="!canRestore" @click="restore"
            />
          </div>
        </div>
      </template>
    </UModal>
  </PagePanel>
</template>
