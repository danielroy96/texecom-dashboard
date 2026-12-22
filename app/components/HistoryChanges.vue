<script setup lang="ts">
import type { JournalItem, WriteFilter } from '~/utils/writeHistory'
import { ApiError } from '~/utils/errors'

const { undoWrites } = useWriteHistory()
const { schema, info } = usePanel()
const live = useLivePanel()
const { savedAt } = useChanges()
const toast = useToast()
// Older services return null for an empty journal. Nothing is undone while it's being read, so
// never from the journal of an earlier visit.
const { data: journalRead, error: readError, loading, refetch: load, refresh } = usePanelRead('writes')
const writes = computed(() => journalRead.value?.writes ?? [])
const error = computed(() => readError.value && !loading.value
  ? explainError(readError.value)
  : null)
const undoError = ref<string | null>(null)
const undoing = ref(false)
const open = ref(false)
const selection = shallowRef<JournalItem[]>([])
const selectedGroup = ref<string>()
const search = ref('')
const filter = ref<WriteFilter>('all')
const page = ref(1)
const perPage = 10
const list = useTemplateRef('list')
const options = computed(() => [
  { value: 'all', label: 'All changes' },
  ...(info.value?.writes
    ? [
        { value: 'available', label: 'Can undo' },
      ]
    : []),
  { value: 'restores', label: 'From a backup' },
  { value: 'undone', label: 'Undone' },
  { value: 'failed', label: 'Failed' },
])
const journal = computed(() => journalItems(writes.value, schema.value))
const restores = computed(() => pendingRestores(journal.value))
const matches = computed(() => matchingWrites(journal.value, filter.value, search.value))
const start = computed(() => (page.value - 1) * perPage)
const shown = computed(() => {
  const seen = new Set<string>()
  return matches.value.slice(start.value, start.value + perPage).map((item) => {
    const group = item.canUndo && item.group && !seen.has(item.group)
      ? restores.value.get(item.group)
      : undefined
    if (group && item.group)
      seen.add(item.group)
    return {
      ...item,
      single: item.change.rows.length === 1
        ? item.change.rows[0]
        : undefined,
      value: item.id,
      groupCount: group?.length ?? 0,
      ui: item.result === 'failed'
        ? { indicator: 'bg-error/10 text-error' }
        : undefined,
    }
  })
})
watch([search, filter], () => page.value = 1)
// A change picked on the strip above shows by itself; clearing the search shows them all again.
const route = useRoute()
const router = useRouter()
watch(() => route.query.change, (id) => {
  if (id) {
    filter.value = 'all'
    search.value = `#${Number(id)}`
  }
}, { immediate: true })
// Searching for something else lets go of it, so it can be picked again.
// A different filter should show all of its matches, even after a jump from the timeline.
watch(filter, (value) => {
  if (value !== 'all' && route.query.change)
    search.value = ''
})
watch(search, (text) => {
  if (route.query.change && text !== `#${Number(route.query.change)}`) {
    void router.replace({
      query: { ...route.query, change: undefined },
    })
  }
})
watch(matches, () => {
  if (start.value >= matches.value.length)
    page.value = 1
})

async function changePage(n: number) {
  page.value = n
  await nextTick()
  list.value?.focus({ preventScroll: true })
  list.value?.scrollIntoView({ block: 'start' })
}

// A send makes every read out of date (app.vue), this one included.
watch(savedAt, () => {
  if (!undoing.value)
    open.value = false
})
defineExpose({ undoing })

function review(item: JournalItem, whole = false) {
  if (!live.value || !info.value?.writes || loading.value || undoing.value || !item.canUndo)
    return
  const group = whole ? item.group : undefined
  selectedGroup.value = group
  selection.value = group
    ? restores.value.get(group) ?? []
    : [item]
  open.value = !!selection.value.length
}
const reviewChanges = computed(() => selection.value.map(item => item.change))
const description = computed(() => {
  const first = selection.value[0]
  if (!first)
    return ''
  return selectedGroup.value
    ? `All ${selection.value.length} remaining changes from this restore, including any outside the current search.`
    : `Change #${first.id} · ${first.date} · ${first.by}`
})

async function undo() {
  const group = selectedGroup.value
  const first = selection.value[0]
  if (!open.value || !first || !live.value || !info.value?.writes || undoing.value || loading.value)
    return
  undoing.value = true
  undoError.value = null
  try {
    const count = await undoWrites(group ?? first.id)
    toast.add({
      title: group
        ? 'Restore undone'
        : `Change #${first.id} undone`,
      description: group
        ? (count === 1
            ? '1 change undone.'
            : `${count} changes undone.`)
        : first.change.title,
      icon: 'i-lucide-undo-2',
      color: 'success',
    })
  }
  catch (err) {
    const why = err instanceof ApiError && err.status === 423
      ? 'All areas must be disarmed first.'
      : explainError(err, { changed_since: 'The panel no longer holds the written value. Undo stopped to protect the newer setting.' })
    const n = undoneCount(err)
    undoError.value = n
      ? `${n} of ${selection.value.length} confirmed undone. ${why}`
      : why
  }
  finally {
    // A failure can leave some settings undone and a failed attempt in the journal.
    savedAt.value = Date.now()
    await nextTick() // app.vue has started the read
    await refresh()
    open.value = false
    undoing.value = false
    if (undoError.value)
      await changePage(1)
  }
}
onBeforeRouteLeave(() => !undoing.value)
</script>

<template>
  <p class="max-w-3xl text-sm text-muted">
    Changes sent from the dashboard, newest first. Undo is possible only while the panel still holds the written values.
  </p>
  <section ref="list" class="jump-target space-y-4" tabindex="-1" aria-label="Changes sent from the dashboard">
    <UAlert
      v-if="undoError" color="error" variant="subtle" icon="i-lucide-circle-x"
      title="Undo interrupted" :description="undoError" close @update:open="undoError = null"
    />
    <UAlert
      v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn’t load changes" :description="error"
      :actions="[{ label: 'Retry', variant: 'outline', color: 'neutral', icon: 'i-lucide-refresh-cw', onClick: load }]"
    />
    <div v-else-if="loading && !writes.length" class="space-y-2">
      <USkeleton v-for="n in 3" :key="n" class="h-16" />
    </div>
    <UEmpty
      v-else-if="!writes.length" icon="i-lucide-send" title="No changes sent"
      description="Settings changes sent from the dashboard will appear here."
    />
    <UCard v-else>
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <FilterInput v-model="search" label="Search changes" placeholder="Item, setting, name or #ID" class="@max-md/panel:max-w-full" />
          <USelect
            v-model="filter" aria-label="Filter changes" :items="options"
            class="w-44 @max-md/panel:w-full" icon="i-lucide-list-filter"
          />
          <p role="status" class="text-xs text-muted tabular-nums @md/panel:ms-auto">
            <template v-if="matches.length > perPage">
              {{ start + 1 }}–{{ start + shown.length }} of
            </template>
            {{ matches.length }} {{ matches.length === 1 ? 'change' : 'changes' }}
          </p>
        </div>
      </template>
      <UEmpty v-if="!matches.length" size="sm" variant="naked" title="No matching changes" icon="i-lucide-search-x">
        <template #actions>
          <UButton label="Clear filters" color="neutral" variant="outline" icon="i-lucide-x" @click="search = ''; filter = 'all'" />
        </template>
      </UEmpty>
      <UTimeline
        v-else :items="shown" size="xs"
        :ui="{ wrapper: 'min-w-0 flex-1 pb-4 group-last:pb-0', item: 'gap-2 @md/panel:gap-3' }"
      >
        <template #wrapper="{ item }">
          <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <div class="min-w-0 flex-[1_1_18rem] space-y-1 wrap-anywhere">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="text-sm font-medium text-highlighted">{{ item.change.title }}</span>
                <template v-if="item.single">
                  <ULink v-if="item.single.to" :to="item.single.to" class="text-sm text-primary underline">
                    {{ item.single.label }}
                  </ULink>
                  <span v-else class="text-sm text-muted">{{ item.single.label }}</span>
                </template>
                <UBadge v-if="item.result === 'failed'" label="Failed" color="error" variant="subtle" size="sm" />
                <UBadge v-else-if="!item.result" label="Result unknown" color="neutral" variant="subtle" size="sm" />
                <UBadge v-if="item.group" label="Restore" color="neutral" variant="subtle" size="sm" />
                <UBadge
                  v-if="item.undoneBy" :label="item.undoUnconfirmed ? 'Undo unconfirmed' : `Undone by #${item.undoneBy}`"
                  color="neutral" variant="subtle" size="sm"
                />
                <UBadge
                  v-if="item.undoOf" :label="item.result === 'sent' ? `Undid #${item.undoOf}` : `Undo of #${item.undoOf}`"
                  color="neutral" variant="subtle" size="sm"
                />
              </div>
              <p class="text-xs text-muted tabular-nums">
                #{{ item.id }} · {{ item.date }} · {{ item.by }}
              </p>
              <p v-if="!item.change.rows.length" class="text-sm text-muted">
                User code. The code wasn’t kept, so this can’t be undone.
              </p>
              <ul v-else class="space-y-1 text-sm">
                <li v-for="(row, i) in item.change.rows" :key="i">
                  <ULink v-if="!item.single && row.to" :to="row.to" class="text-primary underline">
                    {{ row.label }}
                  </ULink>
                  <span v-else-if="!item.single" class="text-muted">{{ row.label }}</span>
                  <span v-if="item.result !== 'sent'" class="me-1 text-xs text-muted">Attempted</span>
                  <SecretValue v-if="row.secret" :value="row.secret.before" :label="`${row.label}, before`" class="me-1 text-muted" />
                  <span v-else class="me-1 text-muted" :class="{ 'line-through': item.result === 'sent' }">{{ row.before }}</span>
                  <UIcon name="i-lucide-arrow-right" class="inline-block size-3.5 align-middle text-muted" />
                  <SecretValue v-if="row.secret" :value="row.secret.after" :label="`${row.label}, after`" class="ms-1 text-highlighted" />
                  <span v-else class="ms-1 text-highlighted">{{ row.after }}</span>
                </li>
              </ul>
              <p v-if="item.result === 'failed'" class="text-xs text-error">
                {{ item.failure || 'The panel did not confirm this change.' }}
              </p>
            </div>
            <div v-if="info?.writes && item.canUndo" class="flex flex-wrap gap-2">
              <UButton
                size="sm" color="neutral" variant="outline" icon="i-lucide-undo-2"
                label="Undo" :aria-label="`Undo change #${item.id} for ${item.change.title}`"
                :disabled="!live || loading || undoing" @click="review(item)"
              />
              <UButton
                v-if="item.groupCount > 1"
                size="sm" color="neutral" variant="outline" icon="i-lucide-archive-restore"
                :label="`Undo restore (${item.groupCount})`" :disabled="!live || loading || undoing"
                @click="review(item, true)"
              />
            </div>
          </div>
        </template>
      </UTimeline>
      <template v-if="matches.length > perPage" #footer>
        <UPagination
          :page="page" :items-per-page="perPage" :total="matches.length" :show-controls="false" show-edges
          :sibling-count="1" size="sm" aria-label="Change history pages" class="flex justify-center"
          @update:page="changePage"
        />
      </template>
    </UCard>
  </section>
  <UndoReview
    v-model:open="open" :changes="reviewChanges" :restore="!!selectedGroup" :busy="undoing"
    :description="description" @confirm="undo"
  />
</template>
