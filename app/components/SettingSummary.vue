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
}>()

const showName = computed(() => props.columns.some(c => c.field.key === 'name'))
const title = computed(() => itemTitle(props.resource, props.number, showName.value
  ? props.values
  : {}))
const live = computed(() => props.zone && zoneLiveBadge(props.zone))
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
    <dl class="gap-x-3 gap-y-1.5 text-xs" :class="resource.key === 'areas' ? 'grid grid-cols-2' : 'flex flex-wrap'">
      <div v-for="{ field, header } in details" :key="field.key" class="min-w-0" :class="{ 'flex items-baseline gap-1': resource.key !== 'areas' }">
        <dt :class="[target === field.key ? 'font-medium text-primary' : 'text-muted', resource.key !== 'areas' && 'max-w-28 shrink-0']">
          {{ header }}
        </dt>
        <dd class="min-w-0 font-medium text-default">
          <SettingReading :resource="resource" :field="field" :values="values" :draft="draft" />
          <UBadge v-if="draft?.[field.key] !== undefined" class="ms-1" size="sm" color="warning" variant="subtle" label="Changed" />
        </dd>
      </div>
    </dl>
  </div>
</template>
