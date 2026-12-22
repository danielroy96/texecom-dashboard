<script setup lang="ts">
import type { Cluster, Moment } from '~/utils/historyStrip'

const { schema } = usePanel()
const snapshots = usePanelRead('snapshots')
const writes = usePanelRead('writes')
const route = useRoute()
const router = useRouter()
const now = useNow()
const loading = computed(() => snapshots.loading.value || writes.loading.value)
function refresh() {
  void snapshots.refetch()
  void writes.refetch()
}
defineExpose({ loading, refresh })

interface Dot extends Moment {
  label: string
  description: string
  failed: boolean
}

const lanes = computed(() => [
  {
    key: 'snapshots' as const,
    label: 'Snapshots',
    icon: 'i-lucide-camera',
    error: !!snapshots.error.value,
    dots: (snapshots.data.value?.snapshots ?? []).map((s): Dot => ({
      ...snapshotOption(s),
      id: s.id,
      at: Date.parse(s.taken),
      failed: false,
    })).filter(d => Number.isFinite(d.at)),
  },
  {
    key: 'changes' as const,
    label: 'Changes',
    icon: 'i-lucide-send',
    error: !!writes.error.value,
    dots: (writes.data.value?.writes ?? []).map((w): Dot => ({
      id: w.id,
      at: Date.parse(w.time),
      label: formatTime(w.time, { seconds: true }),
      description: `#${w.id} · ${journalTitle(w, schema.value)}${w.result === 'failed'
        ? ' · Failed'
        : ''}`,
      failed: w.result === 'failed',
    })).filter(d => Number.isFinite(d.at)),
  },
])
const all = computed(() => lanes.value.flatMap(l => l.dots))
const days = ref(0)
const ranges = [
  { label: 'All', value: 0 },
  { label: '1 year', value: 365 },
  { label: '30 days', value: 30 },
  { label: '7 days', value: 7 },
]
// Recalculate relative periods on selection, on refresh and once per minute.
const until = ref(Date.now())
watch([
  all,
  days,
  () => Math.floor(now.value / 60_000),
], () => until.value = Date.now())
const span = computed(() => stripSpan(all.value, until.value, days.value || null))

const axis = useTemplateRef<{ width: number }>('axis')
const width = computed(() => axis.value?.width ?? 0)
const diameter = computed(() => Math.max(30, String(all.value.length).length * 10 + 12))
const drawn = computed(() => lanes.value.map((lane) => {
  const groups = clusters(lane.dots, span.value.from, span.value.to, (diameter.value + 6) / Math.max(1, width.value))
  return {
    ...lane,
    groups,
    failures: groups.reduce((n, c) => n + c.items.filter(d => d.failed).length, 0),
  }
}))
const empty = computed(() => drawn.value.every(l => !l.groups.length && !l.error))
const marks = computed(() => timeMarks(span.value.from, span.value.to, Math.max(3, Math.floor(width.value / 60)))
  .map(m => ({ ...m, x: (m.at - span.value.from) / (span.value.to - span.value.from) })))

const selected = computed(() => route.query.tab === 'changes'
  ? {
      key: 'changes',
      id: Number(route.query.change),
    }
  : {
      key: 'snapshots',
      id: Number(route.query.snapshot ?? snapshots.data.value?.snapshots?.[0]?.id),
    })
const isPicked = (key: string, c: Cluster<Dot>) => selected.value.key === key && c.items.some(d => d.id === selected.value.id)

function open(key: 'snapshots' | 'changes', id: number) {
  void router.replace({
    query: key === 'snapshots'
      ? {
          snapshot: String(id),
        }
      : {
          tab: 'changes',
          change: String(id),
        },
  })
}
function searchInput(key: string) {
  return { 'aria-label': `Search grouped ${key}`, 'placeholder': 'Date, name or #ID' }
}
function summary(key: string, c: Cluster<Dot>) {
  const first = c.items[0]!
  const last = c.items.at(-1)!
  if (first === last) {
    return `${key === 'snapshots'
      ? 'Snapshot'
      : 'Change'} ${first.description}, ${first.label}`
  }
  const failed = c.items.filter(d => d.failed).length
  return `${c.items.length} ${key}, ${first.label} to ${last.label}${failed
    ? `, ${failed} failed`
    : ''}`
}
</script>

<template>
  <UCard v-if="all.length > 1 || lanes.some(l => l.error)" class="@container/history shrink-0" :ui="{ body: 'space-y-2' }">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-highlighted">
        Settings activity
      </h2>
      <USelect v-model="days" :items="ranges" size="sm" aria-label="Time to show" class="w-24" />
    </div>
    <div v-if="empty" class="flex flex-wrap items-center gap-2 text-sm text-muted" role="status">
      No snapshots or changes in this period.
      <UButton size="sm" variant="link" label="Show all" @click="days = 0" />
    </div>
    <div v-else class="grid gap-x-3 @min-[28rem]/history:grid-cols-[auto_minmax(0,1fr)]">
      <template v-for="lane in drawn" :key="lane.key">
        <div class="flex flex-wrap items-center gap-1.5 text-sm text-toned">
          <UIcon :name="lane.icon" class="size-4 shrink-0" />
          {{ lane.label }}
          <UBadge v-if="lane.failures" size="sm" color="error" variant="subtle" :label="`${lane.failures} failed`" />
        </div>
        <div class="relative flex h-11 items-center" :style="{ marginInline: `${diameter / 2}px` }">
          <span v-if="lane.error" class="text-xs text-error">Couldn’t refresh {{ lane.key }}</span>
          <span v-else-if="!lane.groups.length" class="text-xs text-muted">None in this period</span>
          <template v-else>
            <span class="absolute inset-x-0 top-1/2 h-px bg-accented" aria-hidden="true" />
            <div
              v-for="c in lane.groups" :key="c.items[0]!.id" class="absolute top-1/2 -translate-1/2 rounded-full bg-default"
              :style="{ left: `${c.x * 100}%` }"
            >
              <UTooltip v-if="c.items.length === 1" :text="summary(lane.key, c)">
                <UButton
                  :color="c.items[0]!.failed ? 'error' : 'primary'" :variant="isPicked(lane.key, c) ? 'solid' : 'subtle'"
                  class="size-7 justify-center rounded-full p-0" :aria-label="summary(lane.key, c)"
                  :aria-current="isPicked(lane.key, c) || undefined" @click="open(lane.key, c.items[0]!.id)"
                >
                  <span class="size-2 rounded-full bg-current" />
                </UButton>
              </UTooltip>
              <USelectMenu
                v-else :model-value="isPicked(lane.key, c) ? selected.id : undefined"
                :items="[...c.items].reverse()" value-key="id" :filter-fields="['label', 'description']"
                :search-input="c.items.length > 5 ? searchInput(lane.key) : false"
                :virtualize="c.items.length > 100" :aria-label="summary(lane.key, c)" :aria-current="isPicked(lane.key, c) || undefined"
                :content="{ align: 'center', collisionPadding: 12 }" :trailing="false" size="sm" variant="none"
                class="h-7 min-w-7 cursor-pointer justify-center rounded-full px-1.5 font-medium tabular-nums hover:brightness-95 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-default"
                :class="isPicked(lane.key, c) ? 'bg-primary text-inverted' : c.items.some(d => d.failed) ? 'bg-error/15 text-error' : 'bg-elevated text-highlighted ring ring-inset ring-accented'"
                :ui="{ content: 'w-[min(19rem,calc(100vw-2rem))]', itemLabel: 'whitespace-normal', itemDescription: 'whitespace-normal wrap-anywhere', trailing: 'hidden' }"
                @update:model-value="id => id && open(lane.key, id)"
              >
                {{ c.items.length }}
              </USelectMenu>
            </div>
          </template>
        </div>
      </template>
      <ChartTimeAxis ref="axis" :marks="marks" class="@min-[28rem]/history:col-start-2" :style="{ marginInline: `${diameter / 2}px` }" />
    </div>
  </UCard>
</template>
