<script setup lang="ts">
import type { SequenceSpan, SequenceStart, SequenceTone } from '~/utils/alarmSequence'
import { alarmSequence, brief, elapsed, sequenceScale, spell } from '~/utils/alarmSequence'

// What happens, and when, if the alarm goes off and nobody disarms: the area's delays, then the
// sounders and the bell. It follows staged changes, so moving a delay redraws it before anything
// is sent. The list under it says the same in words.

const props = defineProps<{
  /** Only this area (its own page); otherwise pick from the areas in use. */
  area?: number
  /** In an editor: the drawing, with the words folded away. */
  compact?: boolean
}>()

const { state } = usePanel()
const { effective, find } = useChanges()
const areaName = useAreaName()
const areas = useConfigItems('areas')
const timers = useConfigItems('system_timers')
const config = useConfigItems('system_config')

const picked = ref<number>()
const choices = computed(() => areasInUse(state.value).map(a => ({
  value: a.n,
  label: areaName(a.n),
})))
const number = computed(() => props.area ?? picked.value ?? choices.value[0]?.value ?? 1)

const start = ref<SequenceStart>('entry')
const starts = [
  { value: 'entry' as const, label: 'Entry door opens' },
  { value: 'entry2' as const, label: 'Second entry door opens' },
  { value: 'other' as const, label: 'Any other zone' },
]
const armed = ref<'full' | 'part'>('full')
const ways = [
  { value: 'full' as const, label: 'Full arm' },
  { value: 'part' as const, label: 'Part arm' },
]

const settings = computed(() => {
  const area = areas.items.value.find(i => i.number === number.value)
  const timer = timers.items.value[0]
  const option = config.items.value[0]
  return area && timer && option
    ? {
        area: effective('areas', area),
        timers: effective('system_timers', timer),
        config: effective('system_config', option),
      }
    : undefined
})
const sequence = computed(() => settings.value
  ? alarmSequence(settings.value, start.value, armed.value === 'part')
  : null)
const at = computed(() => sequenceScale(sequence.value?.marks ?? []))
const loading = computed(() => [areas, timers, config].some(r => r.isPending.value))

// Only the settings drawn here: a staged name shouldn't say the drawing has changed.
const DRAWN: Record<string, string[]> = {
  areas: [
    'entry_time',
    'entry_2_time',
    'second_entry_time',
    'bell_delay',
    'bell_duration',
    'part_bell_delay',
  ],
  system_timers: [
    'global_bell_delay',
    'global_bell_duration',
    'abort',
    'confirmation',
  ],
  system_config: ['bell_timers', 'bell_trigger', 'sounder_trigger'],
}
const changed = computed(() => Object.entries(DRAWN).some(([resource, keys]) => {
  const after = find(resource, resource === 'areas'
    ? number.value
    : 1)?.after ?? {}
  return keys.some(k => k in after)
}))

const TONES: Record<SequenceTone, string> = {
  entry: 'bg-warning/25 ring-warning/50',
  internal: 'bg-error/20 ring-error/40',
  alarm: 'bg-error text-inverted ring-error',
  wait: 'bg-default ring-accented',
  window: 'bg-elevated ring-accented',
}
const percent = (n: number) => `${n * 100}%`
function place(span: SequenceSpan) {
  const from = at.value(span.from)
  return {
    left: percent(from),
    width: percent(at.value(span.to) - from),
  }
}
function duration(span: SequenceSpan) {
  return span.open
    ? 'until disarmed'
    : spell(span.to - span.from)
}
const tip = (span: SequenceSpan) => `${span.label} · ${duration(span)}, from ${elapsed(span.from)}`

/** What fits in a bar: its name and time, or just the time when it's short. */
function caption(span: SequenceSpan) {
  if (span.open)
    return span.label
  const wide = at.value(span.to) - at.value(span.from) > (props.compact
    ? 0.4
    : 0.28)
  return wide
    ? `${span.label} · ${duration(span)}`
    : brief(span.to - span.from)
}

// The time labels sit on the marks, but not where two would overlap.
const labels = computed(() => {
  const marks = sequence.value?.marks ?? []
  const shown: Array<{ mark: number, x: number }> = []
  for (const mark of marks) {
    const x = at.value(mark)
    if (!shown.length || x - shown.at(-1)!.x > 0.09)
      shown.push({ mark, x })
  }
  return shown
})
</script>

<template>
  <section class="@container/sequence space-y-4" aria-label="If nobody disarms">
    <div class="flex flex-wrap items-center gap-2">
      <USelect v-if="area === undefined && choices.length > 1" :model-value="number" :items="choices" aria-label="Area" size="sm" class="min-w-32" @update:model-value="v => { picked = v as number }" />
      <USelect v-model="start" :items="starts" aria-label="What sets it off" size="sm" class="min-w-48" />
      <USelect v-model="armed" :items="ways" aria-label="How it’s armed" size="sm" class="min-w-28" />
      <UBadge v-if="changed" color="warning" variant="subtle" label="Shows changes not sent yet" />
    </div>

    <USkeleton v-if="!settings && loading" class="h-44" />
    <UEmpty
      v-else-if="!sequence" icon="i-lucide-circle-help" variant="naked" size="sm"
      title="Can’t draw this yet" description="Some of the delays it needs couldn’t be read from the panel."
    />
    <template v-else>
      <figure aria-hidden="true" class="grid grid-cols-1 gap-y-2 @min-[34rem]/sequence:grid-cols-[7.5rem_minmax(0,1fr)] @min-[34rem]/sequence:gap-x-3">
        <template v-for="lane in sequence.lanes" :key="lane.key">
          <span class="self-center text-xs text-muted @max-[34rem]/sequence:-mb-1">{{ lane.label }}</span>
          <div class="relative h-7">
            <span
              v-for="{ mark, x } in labels" :key="mark" class="absolute inset-y-0 -my-1 border-s border-default"
              :style="{ left: percent(x) }"
            />
            <span v-if="lane.note" class="absolute inset-y-0 flex items-center rounded-sm bg-default pe-2 text-xs text-muted" :style="{ left: percent(lane.key === 'delay' ? 0 : at(sequence.alarmAt)) }">
              {{ lane.note }}
            </span>
            <UTooltip v-for="span in lane.spans" :key="span.label" :text="tip(span)">
              <span
                class="absolute inset-y-0 flex items-center overflow-hidden rounded-sm px-1.5 text-xs whitespace-nowrap ring ring-inset"
                :class="[TONES[span.tone], { 'rounded-e-none mask-r-from-70%': span.open }]" :style="place(span)"
              >
                <span class="truncate">{{ caption(span) }}</span>
              </span>
            </UTooltip>
          </div>
        </template>
        <div class="relative col-start-1 h-4 text-xs text-muted tabular-nums @min-[34rem]/sequence:col-start-2">
          <span
            v-for="{ mark, x } in labels" :key="mark" class="absolute" :class="x > 0.95 ? '-translate-x-full' : x > 0.02 && '-translate-x-1/2'"
            :style="{ left: percent(x) }"
          >{{ elapsed(mark) }}</span>
        </div>
      </figure>
      <component :is="compact ? 'details' : 'div'" class="text-sm">
        <summary v-if="compact" class="cursor-pointer text-muted">
          Step by step
        </summary>
        <ol class="space-y-1" :class="{ 'mt-2': compact }">
          <li v-for="(step, i) in sequence.steps" :key="i" class="grid grid-cols-[4rem_1fr] gap-2">
            <span class="text-muted tabular-nums">{{ elapsed(step.at) }}</span>
            <span>{{ step.text }}</span>
          </li>
        </ol>
      </component>
      <p class="text-xs text-muted">
        Longer waits are drawn longer, but not to scale. Disarming at any point stops the sequence.
      </p>
    </template>
  </section>
</template>
