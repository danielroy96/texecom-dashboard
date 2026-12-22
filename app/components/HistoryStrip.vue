<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Cluster, Moment } from '~/utils/historyStrip'
import { useElementSize } from '@vueuse/core'

// Every snapshot and change on one line of time, to see when the settings were worked on and go
// straight there. Those too close together share a dot with a count, which opens as a list.

const { schema } = usePanel()
const snapshots = usePanelRead('snapshots')
const writes = usePanelRead('writes')
const route = useRoute()
const router = useRouter()
const now = useNow()
const until = computed(() => Math.floor(now.value / 600_000) * 600_000 + 600_000)

interface Dot extends Moment {
  label: string
  detail: string
  failed: boolean
}
const lanes = computed(() => [
  {
    key: 'snapshots' as const,
    label: 'Snapshots',
    icon: 'i-lucide-camera',
    dots: (snapshots.data.value?.snapshots ?? []).map((s): Dot => ({
      id: s.id,
      at: Date.parse(s.taken),
      label: snapshotOption(s).label,
      detail: snapshotOption(s).description,
      failed: false,
    })),
  },
  {
    key: 'changes' as const,
    label: 'Changes',
    icon: 'i-lucide-send',
    dots: journalItems(writes.data.value?.writes ?? [], schema.value).map((w): Dot => ({
      id: w.id,
      at: Date.parse((writes.data.value?.writes ?? []).find(x => x.id === w.id)?.time ?? ''),
      label: w.date,
      detail: `#${w.id} · ${w.change.title}${w.result === 'failed'
        ? ' · failed'
        : ''}`,
      failed: w.result === 'failed',
    })).filter(d => !Number.isNaN(d.at)),
  },
])
const all = computed(() => lanes.value.flatMap(l => l.dots))

const days = ref<number>(0)
const ranges = [
  { label: 'All', value: 0 },
  { label: '1 year', value: 365 },
  { label: '30 days', value: 30 },
  { label: '7 days', value: 7 },
]
const span = computed(() => stripSpan(all.value, until.value, days.value || null))

const strip = useTemplateRef('strip')
const { width } = useElementSize(strip)
const DOT = 26
const drawn = computed(() => width.value
  ? lanes.value.map(l => ({
      ...l,
      clusters: clusters(l.dots, span.value.from, span.value.to, DOT / width.value),
    }))
  : [])
const marks = computed(() => timeMarks(span.value.from, span.value.to, Math.max(3, Math.floor(width.value / 60)))
  .map(m => ({ ...m, x: (m.at - span.value.from) / (span.value.to - span.value.from) }))
  .filter(m => m.x > 0.03 && m.x < 0.97))

const selected = computed(() => {
  if (route.query.tab === 'changes') {
    return {
      key: 'changes',
      id: Number(route.query.change),
    }
  }
  return {
    key: 'snapshots',
    id: Number(route.query.snapshot ?? snapshots.data.value?.snapshots?.[0]?.id),
  }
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
function items(key: 'snapshots' | 'changes', c: Cluster<Dot>): DropdownMenuItem[] {
  return [...c.items].reverse().map(d => ({
    label: d.label,
    description: d.detail,
    onSelect: () => open(key, d.id),
  }))
}
function summary(key: string, c: Cluster<Dot>) {
  const [first] = c.items
  const last = c.items.at(-1)!
  return c.items.length === 1
    ? `${key === 'snapshots'
      ? 'Snapshot'
      : 'Change'} ${first!.detail}, ${first!.label}`
    : `${c.items.length} ${key}, ${first!.label} to ${last.label}`
}
function tone(key: string, c: Cluster<Dot>) {
  return c.items.every(d => d.failed)
    ? 'error' as const
    : key === 'snapshots'
      ? 'primary' as const
      : 'neutral' as const
}
</script>

<template>
  <UCard v-if="all.length > 1" :ui="{ body: 'space-y-1' }">
    <div class="flex items-center justify-between gap-2 pb-1">
      <h2 class="text-sm font-semibold text-highlighted">
        Over time
      </h2>
      <USelect v-model="days" :items="ranges" size="sm" aria-label="Time to show" class="w-24" />
    </div>
    <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4">
      <template v-for="(l, i) in lanes" :key="l.key">
        <div class="flex items-center gap-1.5 text-sm text-muted" :style="{ gridRow: i + 1 }">
          <UIcon :name="l.icon" class="size-4 shrink-0" />
          <span class="@max-md/panel:sr-only">{{ l.label }}</span>
        </div>
        <div :ref="i === 0 ? 'strip' : undefined" class="relative h-10" :style="{ gridRow: i + 1 }">
          <span class="absolute inset-x-0 top-1/2 h-px bg-accented" aria-hidden="true" />
          <template v-for="c in drawn[i]?.clusters" :key="c.items[0]!.id">
            <div class="absolute top-1/2 -translate-1/2" :style="{ left: `${c.x * 100}%` }">
              <UTooltip v-if="c.items.length === 1" :text="`${c.items[0]!.label} · ${c.items[0]!.detail}`">
                <UButton
                  :color="tone(l.key, c)" :variant="isPicked(l.key, c) ? 'solid' : 'subtle'" class="size-6 justify-center rounded-full p-0"
                  :aria-label="summary(l.key, c)" :aria-current="isPicked(l.key, c) || undefined" @click="open(l.key, c.items[0]!.id)"
                >
                  <span class="size-2 rounded-full bg-current" />
                </UButton>
              </UTooltip>
              <UDropdownMenu v-else :items="items(l.key, c)" :content="{ align: 'center', collisionPadding: 12 }" :ui="{ content: 'max-h-80' }">
                <UButton
                  :color="tone(l.key, c)" :variant="isPicked(l.key, c) ? 'solid' : 'subtle'" :label="String(c.items.length)" size="xs"
                  class="h-6 min-w-6 justify-center rounded-full px-1.5 tabular-nums" :aria-label="summary(l.key, c)"
                />
              </UDropdownMenu>
            </div>
          </template>
        </div>
      </template>
      <div class="relative col-start-2 row-start-3 h-5 text-xs text-muted tabular-nums" aria-hidden="true">
        <span v-for="m in marks" :key="m.at" class="absolute -translate-x-1/2 whitespace-nowrap" :style="{ left: `${m.x * 100}%` }">{{ m.label }}</span>
      </div>
    </div>
  </UCard>
</template>
