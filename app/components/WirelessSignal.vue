<script setup lang="ts">
import type { RicochetStatus } from '~/utils/types'

const props = defineProps<{
  zone: number
  signal: number
  radio: RicochetStatus | null
  weak: boolean
}>()

// The service reports every hop in order, ending at the receiver.
const bars = computed(() => [1, WEAK_SIGNAL, 50, 75].filter(limit => props.signal >= limit).length)
</script>

<template>
  <UPopover :content="{ align: 'end', collisionPadding: 12 }">
    <UButton
      color="neutral" variant="ghost" size="sm"
      trailing-icon="i-lucide-chevron-down"
      class="group -my-1 -ms-2 align-middle text-sm font-normal tabular-nums @max-2xl/table:-me-2"
      :class="{ 'text-warning': weak }"
      :ui="{ trailingIcon: 'size-3 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none' }"
    >
      <span class="sr-only">Zone {{ zone }} signal</span>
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
        {{ signal }}%{{ weak ? ' · Weak' : '' }}
        <span v-if="radio?.repeaters" class="block text-xs text-muted">{{ radio.repeaters }} repeater{{ radio.repeaters === 1 ? '' : 's' }}</span>
      </span>
      <span class="sr-only">Show signal path</span>
    </UButton>
    <template #content>
      <div class="w-60 max-w-[calc(100vw-2rem)] space-y-2 p-3 text-sm">
        <p class="font-medium text-highlighted">
          Zone {{ zone }} · Signal path
        </p>
        <dl v-if="radio?.signal?.length" class="space-y-1">
          <div v-for="(level, i) in radio.signal" :key="i" class="flex items-center justify-between gap-4">
            <dt class="text-muted">
              {{ i < radio.signal.length - 1 ? `To repeater ${i + 1}` : 'To receiver' }}
            </dt>
            <dd class="tabular-nums" :class="{ 'text-warning': level < WEAK_SIGNAL }">
              {{ level }}%
            </dd>
          </div>
        </dl>
        <p v-else class="text-muted">
          No signal path reported.
        </p>
        <p v-if="weak" class="text-xs text-warning">
          Weak signal on at least one hop (below {{ WEAK_SIGNAL }}%).
        </p>
      </div>
    </template>
  </UPopover>
</template>
