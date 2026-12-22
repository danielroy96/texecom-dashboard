<script setup lang="ts">
import type { Field, Resource, Values, ZoneState } from '~/utils/types'

const props = defineProps<{
  resource: Resource
  number: number
  columns: { field: Field, header: string }[]
  values: Values
  draft?: Values
  target?: string
  zone?: ZoneState
  device?: ReturnType<typeof deviceReading>
  assignment?: string
}>()

const showName = computed(() => props.columns.some(c => c.field.key === 'name'))
const title = computed(() => itemTitle(props.resource, props.number, showName.value
  ? props.values
  : {}))
const grid = computed(() => props.resource.key === 'areas' || props.resource.key === 'control_timers')
const live = computed(() => props.zone && zoneLiveBadge(props.zone))
const unscheduled = computed(() => props.resource.key === 'control_timers' && !props.draft && !props.target
  && !hasTimerDays(props.values) && Object.values(props.values).every(v => v === 0 || Array.isArray(v)))
const details = computed(() => props.columns.filter(({ field }) => field.key !== 'name'
  && (props.resource.key !== 'outputs' || field.key === props.target || applies(field, props.values))))
</script>

<template>
  <div class="space-y-1.5 wrap-anywhere">
    <div class="flex flex-wrap items-center gap-1.5 font-medium text-highlighted">
      <span :class="{ 'text-primary': target === 'name' }">{{ device?.name ? `${title} · ${device.name}` : title }}</span>
      <DeviceReading v-if="device" :reading="device" inline />
      <UBadge v-if="live" v-bind="live" variant="subtle" size="sm" />
      <UBadge v-if="draft" label="Pending" size="sm" color="warning" variant="subtle" />
    </div>
    <p v-if="assignment" class="line-clamp-3 text-xs text-muted">
      {{ assignment }}
    </p>
    <p v-if="unscheduled" class="text-xs text-muted">
      No days selected
    </p>
    <dl v-else class="gap-x-3 gap-y-1.5 text-xs" :class="grid ? 'grid grid-cols-2' : 'flex flex-wrap'">
      <div v-for="{ field, header } in details" :key="field.key" class="min-w-0" :class="{ 'flex items-baseline gap-1': !grid }">
        <dt :class="[target === field.key ? 'font-medium text-primary' : 'text-muted', !grid && 'max-w-28 shrink-0']">
          {{ header }}
        </dt>
        <dd class="min-w-0 font-medium text-default">
          <SettingReading :resource="resource" :field="field" :values="values" :draft="draft" />
          <UBadge v-if="changedReading(resource.key, field.key, draft)" class="ms-1" size="sm" color="warning" variant="subtle" label="Changed" />
        </dd>
      </div>
    </dl>
  </div>
</template>
