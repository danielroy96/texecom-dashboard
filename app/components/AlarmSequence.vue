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
const number = computed(() => props.area ?? choices.value.find(a => a.value === picked.value)?.value ?? choices.value[0]?.value ?? 1)

const start = ref<SequenceStart>('entry')
const starts = [
  { value: 'entry' as const, label: 'Entry/Exit 1 opens' },
  { value: 'entry2' as const, label: 'Entry/Exit 2 opens' },
  { value: 'other' as const, label: 'Immediate alarm' },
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
const reads = [areas, timers, config]
const loading = computed(() => reads.some(r => r.isLoading.value || r.checking.value))
const failed = computed(() => reads.some(r => r.error.value || (r.stale.value && !r.checking.value)))
function refresh() {
  for (const read of reads)
    void read.readAgain()
}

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
const axis = useTemplateRef('axis')
const ticks = computed(() => sequence.value?.steps.map(step => ({
  x: at.value(step.at),
  label: elapsed(step.at),
})) ?? [])

// Always leave room for the open-ended fade. The popover and list give exact
// timings even where a short interval is too narrow for a caption.
function caption(span: SequenceSpan) {
  const width = (at.value(span.to) - at.value(span.from)) * (axis.value?.width ?? 0)
  const time = brief(span.to - span.from)
  const candidates = span.open
    ? [span.label]
    : [
        `${span.label} · ${time}`,
        time,
        time.replaceAll(' ', ''),
      ]
  return candidates.find(text => text.length * 7 + 4 <= width * (span.open ? 0.7 : 1)) ?? ''
}

const popover = (label: string) => ({ 'collisionPadding': 12, 'aria-label': label })

function barName(span: SequenceSpan) {
  const label = caption(span)
  if (label.startsWith(span.label))
    return label
  return label
    ? `${span.label} · ${label}`
    : span.label
}

function timing(span: SequenceSpan) {
  return span.open
    ? `From ${elapsed(span.from)} until disarmed`
    : `${elapsed(span.from)}–${elapsed(span.to)} · ${spell(span.to - span.from)}`
}
</script>

<template>
  <section class="@container/sequence space-y-4" aria-label="If nobody disarms">
    <div class="flex flex-wrap items-center gap-2">
      <template v-if="area === undefined">
        <USelect v-if="choices.length > 1" :model-value="number" :items="choices" aria-label="Area" size="sm" class="w-full @min-[30rem]/sequence:w-44" @update:model-value="v => { picked = v as number }" />
        <span v-else class="w-full text-sm font-medium wrap-anywhere @min-[30rem]/sequence:w-auto">{{ areaName(number) }}</span>
      </template>
      <USelect v-model="start" :items="starts" aria-label="Alarm trigger" size="sm" class="w-full @min-[20rem]/sequence:w-44" />
      <USelect v-model="armed" :items="ways" aria-label="Arming mode" size="sm" class="w-full @min-[20rem]/sequence:w-28" />
      <UBadge v-if="changed" color="warning" variant="subtle" label="Includes unsent changes" />
    </div>

    <USkeleton v-if="!settings && loading" class="h-44" />
    <UAlert
      v-else-if="!sequence || failed" color="warning" variant="subtle" icon="i-lucide-circle-alert"
      title="Alarm sequence unavailable" description="Check the area delays, system timers and bell settings."
      :actions="[{ label: 'Read again', variant: 'outline', color: 'neutral', loading, onClick: refresh }]"
    />
    <template v-else>
      <p v-if="reads.some(r => r.stale.value)" role="status" class="text-sm text-muted">
        Checking the last settings read from the panel…
      </p>
      <figure class="grid grid-cols-1 gap-y-2 @min-[34rem]/sequence:grid-cols-[7.5rem_minmax(0,1fr)] @min-[34rem]/sequence:gap-x-3" aria-label="Time from the alarm trigger">
        <template v-for="lane in sequence.lanes" :key="lane.key">
          <span class="self-center text-xs font-medium text-toned @max-[34rem]/sequence:-mb-1">{{ lane.label }}</span>
          <div v-if="lane.note" class="flex min-h-8 items-center rounded-sm bg-muted px-2 text-xs text-muted">
            {{ lane.note }}
          </div>
          <div v-else class="relative h-8">
            <span
              v-for="tick in ticks" :key="tick.x" class="absolute inset-y-0 border-s border-default @min-[34rem]/sequence:-my-1"
              :style="{ left: percent(tick.x) }" aria-hidden="true"
            />
            <UPopover v-for="span in lane.spans" :key="span.label" :content="popover(lane.label)">
              <button
                type="button" class="absolute inset-y-0 flex cursor-pointer items-center justify-center rounded-sm text-xs whitespace-nowrap tabular-nums ring ring-inset hover:brightness-95 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                :class="[TONES[span.tone], { 'rounded-e-none mask-r-from-70%': span.open }]" :style="place(span)"
                :aria-label="`${lane.label}. ${barName(span)}. ${timing(span)}`"
              >
                {{ caption(span) }}
              </button>
              <template #content>
                <div class="max-w-60 space-y-1 p-3 text-sm">
                  <p class="font-medium">
                    {{ span.label }}
                  </p>
                  <p class="text-toned tabular-nums">
                    {{ timing(span) }}
                  </p>
                </div>
              </template>
            </UPopover>
          </div>
        </template>
        <ChartTimeAxis ref="axis" :marks="ticks" class="col-start-1 @min-[34rem]/sequence:col-start-2" />
      </figure>
      <p v-if="sequence.lanes.some(l => l.spans.length)" class="text-xs text-muted">
        Elapsed time from the trigger. Long intervals are compressed. Select a bar for exact times.
      </p>
      <UCollapsible :default-open="!compact" :ui="{ content: 'motion-reduce:animate-none' }">
        <UButton
          color="neutral" size="sm" variant="ghost" label="Step by step" trailing-icon="i-lucide-chevron-down"
          class="group -ms-2" :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180' }"
        />
        <template #content>
          <ol class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
            <li v-for="step in sequence.steps" :key="step.at" class="col-span-full grid grid-cols-subgrid">
              <span class="text-end text-muted tabular-nums">{{ elapsed(step.at) }}</span>
              <span>{{ step.text }}</span>
            </li>
          </ol>
        </template>
      </UCollapsible>
    </template>
  </section>
</template>
