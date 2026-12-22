<script setup lang="ts">
import type { Snapshot, SnapshotDiff } from '~/utils/types'

const { api } = useApi()
const { schema } = usePanel()
const live = useLivePanel()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const snapshots = shallowRef<Snapshot[]>([])
const loading = ref(true)
const listError = ref<string | null>(null)
const taking = ref(false)
const takeError = ref<string | null>(null)
const panelBusy = usePanelBusy(() => takeNow())
const when = (s: Snapshot) => snapshotOption(s).label
const selected = computed({
  get: () => route.query.snapshot
    ? Number(route.query.snapshot)
    : snapshots.value[0]?.id,
  set: (id: number | undefined) => {
    if (id !== undefined && id !== selected.value) {
      void router.replace({
        query: {
          ...route.query,
          snapshot: String(id),
        },
      })
    }
  },
})
const index = computed(() => snapshots.value.findIndex(s => s.id === selected.value))
const current = computed(() => snapshots.value[index.value])
const previous = computed(() => current.value
  ? snapshots.value[index.value + 1]
  : undefined)
const newer = computed(() => snapshots.value[index.value - 1])

async function load() {
  loading.value = true
  listError.value = null
  try {
    snapshots.value = (await api<{ snapshots: Snapshot[] | null }>('snapshots')).snapshots ?? []
  }
  catch (err) {
    listError.value = explainError(err)
  }
  finally {
    loading.value = false
  }
}
onMounted(load)
let unmounted = false
onBeforeUnmount(() => {
  unmounted = true
})

async function takeNow() {
  panelBusy.clear()
  if (!live.value || taking.value)
    return
  takeError.value = null
  taking.value = true
  try {
    const res = await api<{ snapshot: Snapshot, new: boolean }>('snapshots', { method: 'POST', body: {} })
    if (unmounted)
      return
    toast.add(res.new
      ? { title: `Snapshot #${res.snapshot.id} saved`, color: 'success', icon: 'i-lucide-camera' }
      : { title: `No changes since snapshot #${res.snapshot.id}`, color: 'neutral', icon: 'i-lucide-check' })
    await load()
    if (!unmounted)
      selected.value = res.snapshot.id
  }
  catch (err) {
    if (!unmounted && !panelBusy.handle(err))
      takeError.value = explainError(err)
  }
  finally {
    taking.value = false
  }
}

defineExpose({
  load,
  loading,
  taking,
  takeNow,
  busy: panelBusy.busy,
})

const diff = shallowRef<SnapshotDiff | null>(null)
const diffError = ref<string | null>(null)
const diffing = ref(false)
const retry = ref(0)
const groups = computed(() => comparisonGroups(diff.value?.changes ?? [], schema.value))

// Only the currently selected pair can supply its differences or errors. A
// slow response for an older selection must never appear under a new heading.
watch([current, previous, retry], async ([to, from], _, cleanup) => {
  diff.value = null
  diffError.value = null
  diffing.value = !!to && !!from
  if (!from || !to)
    return
  const controller = new AbortController()
  const { signal } = controller
  cleanup(() => controller.abort())
  try {
    const data = await api<SnapshotDiff>(`snapshots/${from.id}/diff/${to.id}`, { signal })
    if (!signal.aborted)
      diff.value = data
  }
  catch (err) {
    if (!signal.aborted)
      diffError.value = explainError(err)
  }
  finally {
    if (!signal.aborted)
      diffing.value = false
  }
})

const exporting = ref(false)
const exportOpen = ref(false)
const { token } = useAuth()

async function exportWintex() {
  const id = current.value?.id
  if (!id || exporting.value)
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
    // Let the browser start reading the file before releasing the URL.
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  catch (err) {
    toast.add({
      title: 'Download failed',
      description: explainError(err),
      color: 'error',
      icon: 'i-lucide-circle-x',
    })
  }
  finally {
    exporting.value = false
  }
}
</script>

<template>
  <p class="max-w-3xl text-sm text-muted">
    The service checks the panel at startup, daily and after keypad changes. It keeps a snapshot when settings change. User codes are excluded.
  </p>
  <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
  <UAlert
    v-if="takeError" color="error" variant="subtle" icon="i-lucide-circle-x"
    title="Couldn’t take a snapshot" :description="takeError"
  />
  <div v-if="taking" role="status" class="space-y-2 text-sm text-muted">
    Reading the panel. This can take about a minute.
    <UProgress size="xs" aria-label="Taking a snapshot" />
  </div>
  <UAlert
    v-if="listError" color="error" variant="subtle" icon="i-lucide-circle-x"
    title="Couldn’t load snapshots" :description="listError"
    :actions="[{ label: 'Retry', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: load }]"
  />
  <div v-else-if="loading && !snapshots.length" class="space-y-3">
    <USkeleton v-for="n in 3" :key="n" class="h-16" />
  </div>
  <UEmpty
    v-else-if="!snapshots.length" icon="i-lucide-camera" title="No snapshots yet"
    description="The first copy is saved when the service can read the panel."
    :actions="[{ label: 'Take snapshot now', icon: 'i-lucide-camera', loading: taking, disabled: !live || panelBusy.busy.value, onClick: takeNow }]"
  />
  <template v-else>
    <UCard :ui="{ body: 'space-y-2' }">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-[1_1_19rem] space-y-2 @min-[51rem]/panel:max-w-sm">
          <div class="flex items-center gap-2">
            <SnapshotPicker v-model="selected" :snapshots="snapshots" label="Settings snapshot" class="flex-1" :disabled="taking" />
            <UFieldGroup>
              <UTooltip text="Older snapshot">
                <UButton
                  aria-label="Older snapshot" icon="i-lucide-chevron-left" color="neutral" variant="outline"
                  :disabled="!previous || taking" @click="selected = previous?.id"
                />
              </UTooltip>
              <UTooltip text="Newer snapshot">
                <UButton
                  aria-label="Newer snapshot" icon="i-lucide-chevron-right" color="neutral" variant="outline"
                  :disabled="!newer || taking" @click="selected = newer?.id"
                />
              </UTooltip>
            </UFieldGroup>
          </div>
          <p v-if="current" class="text-xs text-muted">
            {{ snapshotOption(current).description }} · {{ current.panel }} {{ current.firmware }}
          </p>
          <p v-else role="alert" class="text-sm text-muted">
            This snapshot is no longer available. Choose another snapshot.
          </p>
        </div>
        <div v-if="current" class="flex flex-wrap gap-2 *:grow *:justify-center @max-[51rem]/panel:w-full">
          <UButton
            color="neutral" variant="outline" icon="i-lucide-archive-restore" label="Compare and restore…"
            :to="`/backups?snapshot=${current.id}`" :disabled="taking"
          />
          <UButton
            color="neutral" variant="outline" icon="i-lucide-download" label="Download for Wintex"
            :loading="exporting" :disabled="taking" @click="exportOpen = true"
          />
        </div>
      </div>
    </UCard>

    <UCard v-if="current">
      <template #header>
        <CardTitle icon="i-lucide-git-compare">
          {{ previous ? `Changes in snapshot #${current.id}` : 'First snapshot' }}
        </CardTitle>
        <p v-if="previous" class="mt-1 text-sm text-muted">
          Compared with snapshot #{{ previous.id }} from {{ when(previous) }}.
        </p>
      </template>
      <UEmpty
        v-if="!previous" icon="i-lucide-camera" variant="naked" size="sm" title="No earlier snapshot"
        description="You can compare this copy with the panel. Later snapshots show what changed since the previous one."
      />
      <div v-else-if="diffing" class="space-y-2">
        <USkeleton v-for="n in 2" :key="n" class="h-20" />
      </div>
      <UAlert
        v-else-if="diffError" color="error" variant="subtle" icon="i-lucide-circle-x"
        title="Couldn’t compare snapshots" :description="diffError"
        :actions="[{ label: 'Retry', color: 'neutral', variant: 'outline', icon: 'i-lucide-refresh-cw', onClick: () => retry++ }]"
      />
      <div v-else-if="diff" class="space-y-4">
        <ComparisonList v-if="groups.length" :groups="groups" label="Snapshot changes" settings />
        <p v-else class="text-sm text-muted">
          No known settings changed.
        </p>
        <SnapshotMemory v-if="diff.unmapped?.length" :ranges="diff.unmapped" />
      </div>
    </UCard>

    <UModal
      v-if="current" v-model:open="exportOpen" title="Download for Wintex"
      :description="`Snapshot #${current.id} · ${when(current)}`"
    >
      <template #body>
        <div tabindex="0" role="region" aria-label="Wintex export instructions" class="jump-target space-y-3 text-sm">
          <p>
            The ZIP contains .cif and .tdf files with blank codes, tags, keyfobs and UDL password.
          </p>
          <UAlert
            color="warning" variant="subtle" icon="i-lucide-triangle-alert"
            title="Sending the whole account would clear all codes"
            description="This includes the engineer and master codes and the UDL password. Send individual pages only. Never send User Codes or UDL options."
          />
          <p class="text-muted">
            Unzip the file. In Wintex, choose Accounts → Restore Account Data and select the folder.
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="exportOpen = false" />
          <UButton icon="i-lucide-download" label="Download" @click="exportWintex" />
        </div>
      </template>
    </UModal>
  </template>
</template>
