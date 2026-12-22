<script setup lang="ts">
import type { Coverage } from '~/utils/partArm'
import type { ArmMode, Item } from '~/utils/types'
import { ARM_MODES, coverageRows, partArmNames, watched } from '~/utils/partArm'

// Only the area's settings editor previews drafts. An arm command uses the settings
// on the panel, including zones already omitted, even with unsent edits in this tab.
const props = defineProps<{ area: number, mode?: ArmMode, preview?: boolean }>()

const { effective, find } = useChanges()
const { state } = usePanel()
const live = useLivePanel()
const zones = useConfigItems('zones')
const texts = useConfigItems('messages')
const options = useConfigItems('area_options')
function values(key: string, item: Item) {
  return props.preview
    ? effective(key, item)
    : item.values
}
const reads = [zones, texts, options]
const failed = computed(() => reads.filter(r => r.error.value || (r.stale.value && !r.checking.value)))
const loading = computed(() => reads.some(r => r.isLoading.value || r.checking.value))
const unavailable = computed(() => !!zones.error.value || zones.stale.value || (!props.preview && !live.value))
function retry() {
  for (const r of failed.value)
    void r.readAgain()
}

const omitted = computed(() => props.preview
  ? undefined
  : new Set(Object.entries(state.value?.zones ?? {})
      .filter(([, z]) => z.bypassed)
      .map(([n]) => Number(n))))
const rows = computed(() => coverageRows(
  zones.items.value.map(i => ({
    number: i.number,
    values: values('zones', i),
  })),
  props.area,
  omitted.value,
))
const names = computed(() => partArmNames(texts.items.value[0] && values('messages', texts.items.value[0])))
const modes = computed(() => props.mode
  ? [props.mode]
  : ARM_MODES)
const changed = computed(() => {
  const areas = find('area_options', 1)
  if (areas?.after.part_arm_enabled || [1, 2, 3].some(n => `part_arm_${n}` in (find('messages', 1)?.after ?? {})))
    return true
  return zones.items.value.some((item) => {
    const after = find('zones', item.number)?.after
    return after && [item.values.areas, after.areas].some(a => Array.isArray(a) && a.includes(props.area))
      && [
        'type',
        'attributes_1',
        'custom_attributes',
        'areas',
        'name',
      ].some(k => k in after)
  })
})
const allowed = computed(() => {
  const item = options.items.value[0]
  const areas = item && values('area_options', item).part_arm_enabled
  return Array.isArray(areas) && !options.error.value && !options.stale.value
    ? areas.includes(props.area)
    : undefined
})

const LOOK: Record<Coverage, { label: string, icon: string, class: string }> = {
  alarm: { label: 'Watched', icon: 'i-lucide-shield-check', class: 'bg-secondary/15 text-secondary' },
  entry: { label: 'Watched with entry delay', icon: 'i-lucide-timer', class: 'bg-secondary/15 text-secondary' },
  always: { label: 'Watched day and night', icon: 'i-lucide-clock', class: 'bg-secondary/15 text-secondary' },
  out: { label: 'Left out', icon: 'i-lucide-minus', class: 'bg-elevated/50 text-muted' },
  omitted: { label: 'Omitted now', icon: 'i-lucide-circle-minus', class: 'bg-warning/10 text-warning' },
}
const legend = computed(() => (Object.keys(LOOK) as Coverage[])
  .filter(c => rows.value.some(r => modes.value.some(m => r.modes[m] === c)))
  .map(c => LOOK[c]))
const count = (mode: ArmMode) => rows.value.filter(r => watched(r.modes[mode])).length
const short = (mode: ArmMode) => names.value[mode].replace(/ \(part arm (\d)\)$/, '')
function numbered(mode: ArmMode) {
  return mode === 'full'
    ? 'Full arm'
    : mode.replace('part', 'Part arm ')
}
const named = computed(() => modes.value.filter(m => short(m) !== names.value[m]))
const groups = computed(() => {
  const mode = props.mode
  if (!mode)
    return []
  return [
    {
      title: `Watches ${count(mode)} of ${rows.value.length} zones`,
      items: rows.value.filter(r => watched(r.modes[mode])),
      color: 'secondary',
    },
    {
      title: 'Left out in this part arm',
      items: rows.value.filter(r => r.modes[mode] === 'out'),
      color: 'neutral',
    },
    {
      title: 'Omitted now',
      items: rows.value.filter(r => r.modes[mode] === 'omitted'),
      color: 'warning',
    },
  ] as const
})
</script>

<template>
  <div class="@container/coverage space-y-3 text-sm">
    <UAlert
      v-if="failed.length" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      :title="unavailable ? 'Couldn’t check zone coverage' : 'Some settings couldn’t be checked'"
      :description="unavailable ? 'Check the zones at a keypad before arming.' : 'The part arm names or area options may be out of date.'"
      :actions="[{ label: 'Read again', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading, onClick: retry }]"
    />
    <USkeleton v-if="zones.isPending.value || (unavailable && loading)" class="h-24" />
    <template v-else-if="!unavailable">
      <UAlert
        v-if="allowed === false" color="neutral" variant="subtle" icon="i-lucide-info"
        title="Part arm is off for this area" description="Check Part arm enabled in Area options."
      />
      <UBadge v-if="changed && preview" color="warning" variant="subtle" label="Shows changes not sent yet" />
      <UAlert
        v-else-if="changed" color="info" variant="subtle" icon="i-lucide-info"
        title="Using the panel’s settings" description="Unsent changes won’t apply when you arm."
      />
      <p v-if="!rows.length" class="text-muted">
        No detectors in this area.
      </p>
      <template v-else-if="mode">
        <template v-for="(group, i) in groups" :key="group.color">
          <div v-if="!i || group.items.length" class="space-y-1.5">
            <p class="font-medium text-highlighted">
              {{ group.title }}
            </p>
            <ul v-if="group.items.length" class="flex flex-wrap gap-1.5">
              <li v-for="r in group.items" :key="r.zone" class="min-w-0">
                <UBadge :color="group.color" variant="subtle" :icon="LOOK[r.modes[mode]].icon" class="max-w-full">
                  <span class="sr-only">{{ LOOK[r.modes[mode]].label }} · Zone {{ r.zone }} · </span>
                  <span class="wrap-anywhere whitespace-normal">{{ r.name }}</span>
                </UBadge>
              </li>
            </ul>
          </div>
        </template>
      </template>
      <template v-else>
        <dl v-if="named.length" class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs @min-[28rem]/coverage:hidden">
          <template v-for="m in named" :key="m">
            <dt class="text-muted">
              {{ numbered(m) }}
            </dt>
            <dd class="wrap-anywhere text-highlighted">
              {{ short(m) }}
            </dd>
          </template>
        </dl>
        <table class="w-full table-fixed border-separate border-spacing-1">
          <caption class="sr-only">
            Zone coverage by arm mode
          </caption>
          <thead>
            <tr>
              <th scope="col" class="w-[37%] text-start align-bottom text-xs font-medium text-muted @min-[28rem]/coverage:w-[26%]">
                Zone
              </th>
              <th v-for="m in modes" :key="m" scope="col" class="pb-1 align-bottom text-xs font-medium text-highlighted" :aria-label="names[m]">
                <span class="wrap-anywhere @max-[28rem]/coverage:hidden">{{ short(m) }}</span>
                <span v-if="named.includes(m)" class="block font-normal text-muted @max-[28rem]/coverage:hidden">{{ numbered(m) }}</span>
                <span class="block @min-[28rem]/coverage:hidden">{{ m === 'full' ? 'Full' : m.replace('part', 'Part ') }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.zone">
              <th scope="row" class="py-1 pe-1 text-start text-xs font-medium wrap-anywhere @min-[28rem]/coverage:text-sm">
                {{ r.name }}
                <span v-if="r.name !== `Zone ${r.zone}`" class="block text-xs font-normal text-muted">Zone {{ r.zone }}</span>
              </th>
              <td v-for="m in modes" :key="m" class="h-9 rounded-md text-center" :class="LOOK[r.modes[m]].class" :title="`${r.name}, ${short(m)} · ${LOOK[r.modes[m]].label}`">
                <UIcon :name="LOOK[r.modes[m]].icon" class="size-4 align-middle" />
                <span class="sr-only">{{ LOOK[r.modes[m]].label }}</span>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="text-xs text-muted">
              <th scope="row" class="py-1 text-start font-medium">
                Watched
              </th>
              <td v-for="m in modes" :key="m" class="text-center tabular-nums">
                {{ count(m) }}<span class="@max-[28rem]/coverage:sr-only"> of {{ rows.length }}</span>
              </td>
            </tr>
          </tfoot>
        </table>
        <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Key">
          <li v-for="l in legend" :key="l.label" class="flex items-center gap-1.5">
            <span class="flex size-5 items-center justify-center rounded-sm" :class="l.class"><UIcon :name="l.icon" class="size-3.5" /></span>{{ l.label }}
          </li>
        </ul>
      </template>
    </template>
    <p v-else-if="!failed.length" role="status" class="text-muted">
      Waiting for current panel status.
    </p>
  </div>
</template>
