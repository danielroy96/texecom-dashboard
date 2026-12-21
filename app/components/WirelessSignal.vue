<script setup lang="ts">
import type { RicochetStatus } from '~/utils/types'

const props = defineProps<{
  name: string
  /** The device's, from deviceIcon. */
  icon: string
  signal: number
  radio: RicochetStatus | null
  weak: boolean
  /** Each hop, from signalPath. */
  path: ReturnType<typeof signalPath>
}>()

// The service reports every hop in order, ending at the receiver.
const bars = computed(() => [1, WEAK_SIGNAL, 50, 75].filter(limit => props.signal >= limit).length)
</script>

<template>
  <UPopover :content="{ align: 'end', collisionPadding: 12 }">
    <UButton
      color="neutral" variant="ghost" size="sm"
      trailing-icon="i-lucide-chevron-down"
      class="group -my-1 -ms-2 inline-grid grid-cols-[auto_1fr_auto] gap-x-1.5 gap-y-0 align-middle text-sm font-normal tabular-nums @max-[44rem]/table:-me-2"
      :class="{ 'text-warning': weak }"
      :ui="{ trailingIcon: 'col-start-3 row-start-1 size-3 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none' }"
    >
      <span class="sr-only">{{ name }} signal</span>
      <span class="flex items-end gap-px" aria-hidden="true">
        <span
          v-for="b in 4"
          :key="b"
          class="w-1 rounded-sm"
          :class="b <= bars ? 'bg-current' : 'bg-accented'"
          :style="{ height: `${3 + b * 3}px` }"
        />
      </span>
      <span class="text-start whitespace-nowrap @max-xs/table:text-xs">
        {{ signal }}%<span v-if="weak" class="@min-[44rem]/table:@max-4xl/table:sr-only"> · Weak</span>
      </span>
      <span v-if="radio?.repeaters" class="col-span-full text-start text-xs whitespace-nowrap text-muted">
        {{ radio.repeaters }} repeater{{ radio.repeaters === 1 ? '' : 's' }}
      </span>
      <span class="sr-only">Show its route</span>
    </UButton>
    <template #content>
      <div class="w-72 max-w-[calc(100vw-2rem)] space-y-2 p-3 text-sm">
        <p class="font-medium text-highlighted">
          Route to the receiver
        </p>
        <WirelessRoute :from="name" :icon="icon" :path="path" />
      </div>
    </template>
  </UPopover>
</template>
