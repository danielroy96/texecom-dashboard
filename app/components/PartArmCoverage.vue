<script setup lang="ts">
import type { Coverage } from '~/utils/partArm'
import type { ArmMode } from '~/utils/types'
import { ARM_MODES, coverageRows, partArmNames } from '~/utils/partArm'

// Which zones each kind of arming watches, so "Bedtime" can be checked before it's used. It
// follows staged changes to the zones. With `mode`, only that one: what's about to be armed.

const props = defineProps<{ area: number, mode?: ArmMode }>()

const { effective, find } = useChanges()
const zones = useConfigItems('zones')
const texts = useConfigItems('messages')
const options = useConfigItems('area_options')

const rows = computed(() => coverageRows(
  zones.items.value.map(i => ({
    number: i.number,
    values: effective('zones', i),
  })),
  props.area,
))
const names = computed(() => partArmNames(texts.items.value[0] && effective('messages', texts.items.value[0])))
const modes = computed(() => props.mode
  ? [props.mode]
  : ARM_MODES)
const changed = computed(() => rows.value.some(r => ['type', 'attributes_1', 'areas'].some(k => k in (find('zones', r.zone)?.after ?? {}))))
/** Whether the area can be part armed at all; undefined when that couldn't be read. */
const allowed = computed(() => {
  const item = options.items.value[0]
  const areas = item && effective('area_options', item).part_arm_enabled
  return Array.isArray(areas)
    ? areas.includes(props.area)
    : undefined
})

const LOOK: Record<Coverage, { label: string, icon: string, class: string }> = {
  alarm: { label: 'Watched', icon: 'i-lucide-shield-check', class: 'bg-secondary/15 text-secondary' },
  entry: { label: 'Watched, entry delay first', icon: 'i-lucide-timer', class: 'bg-secondary/15 text-secondary' },
  always: { label: 'Watched day and night', icon: 'i-lucide-clock', class: 'bg-secondary/15 text-secondary' },
  out: { label: 'Left out', icon: 'i-lucide-minus', class: 'text-dimmed' },
}
const legend = computed(() => (Object.keys(LOOK) as Coverage[])
  .filter(c => rows.value.some(r => modes.value.some(m => r.modes[m] === c)))
  .map(c => LOOK[c]))
const watched = (mode: ArmMode) => rows.value.filter(r => r.modes[mode] !== 'out').length
const short = (mode: ArmMode) => names.value[mode].replace(/ \(part arm (\d)\)$/, '')
const leftOut = computed(() => props.mode
  ? rows.value.filter(r => r.modes[props.mode!] === 'out')
  : [])
</script>

<template>
  <div class="space-y-3 text-sm">
    <USkeleton v-if="!zones.items.value.length && zones.isPending.value" class="h-24" />
    <p v-else-if="!rows.length" class="text-muted">
      {{ zones.error.value ? 'Couldn’t read which zones this watches.' : 'No detectors in this area.' }}
    </p>
    <template v-else-if="mode">
      <p class="font-medium text-highlighted">
        Watches {{ watched(mode) }} of {{ rows.length }} zones
      </p>
      <ul class="flex flex-wrap gap-1.5">
        <li v-for="r in rows" :key="r.zone">
          <UBadge
            :color="r.modes[mode] === 'out' ? 'neutral' : 'secondary'" :variant="r.modes[mode] === 'out' ? 'outline' : 'subtle'"
            :icon="LOOK[r.modes[mode]].icon" :class="{ 'opacity-75': r.modes[mode] === 'out' }"
          >
            <span class="sr-only">{{ LOOK[r.modes[mode]].label }}: </span>
            <span class="wrap-anywhere whitespace-normal">{{ r.name }}</span>
          </UBadge>
        </li>
      </ul>
      <p class="text-xs text-muted">
        {{ leftOut.length ? `Left out: ${leftOut.map(r => r.name).join(', ')}.` : 'Nothing is left out.' }}
      </p>
    </template>
    <template v-else>
      <UAlert
        v-if="allowed === false" color="neutral" variant="subtle" icon="i-lucide-info"
        title="Part arm is off for this area" description="Turn on Part arm enabled under Area options to use it."
      />
      <UBadge v-if="changed" color="warning" variant="subtle" label="Shows changes not sent yet" />
      <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Zones watched by each kind of arming">
        <table class="w-full border-separate border-spacing-1">
          <thead>
            <tr>
              <th scope="col" class="text-start text-xs font-medium text-muted">
                Zone
              </th>
              <th v-for="m in modes" :key="m" scope="col" class="w-1/5 px-1 pb-1 align-bottom text-xs font-medium text-highlighted">
                {{ short(m) }}
                <span v-if="short(m) !== names[m]" class="block font-normal text-muted">{{ m.replace('part', 'Part arm ') }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.zone">
              <th scope="row" class="pe-2 text-start font-normal wrap-anywhere">
                {{ r.name }} <span class="text-xs text-muted">{{ r.zone }}</span>
              </th>
              <td v-for="m in modes" :key="m" class="h-9 rounded-md text-center" :class="LOOK[r.modes[m]].class" :title="`${r.name}, ${short(m)}: ${LOOK[r.modes[m]].label}`">
                <UIcon :name="LOOK[r.modes[m]].icon" class="size-4 align-middle" />
                <span class="sr-only">{{ LOOK[r.modes[m]].label }}</span>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="text-xs text-muted">
              <th scope="row" class="text-start font-normal">
                Zones watched
              </th>
              <td v-for="m in modes" :key="m" class="text-center tabular-nums">
                {{ watched(m) }} of {{ rows.length }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Key">
        <li v-for="l in legend" :key="l.label" class="flex items-center gap-1.5">
          <span class="flex size-5 items-center justify-center rounded-sm" :class="l.class"><UIcon :name="l.icon" class="size-3.5" /></span>{{ l.label }}
        </li>
      </ul>
    </template>
  </div>
</template>
