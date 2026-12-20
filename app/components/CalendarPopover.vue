<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'

const props = defineProps<{ label: string }>()

// The toolbar and the drawer leave too little space below a date on a short
// screen. Put the calendar alongside its button when there is room there.
const beside = useMediaQuery('(max-height: 32rem) and (min-width: 32rem)')
const content = computed(() => ({
  'side': beside.value ? 'right' : 'bottom',
  'align': 'start',
  'aria-label': props.label,
} as const))
</script>

<template>
  <UPopover :content="content">
    <UButton icon="i-lucide-calendar" color="neutral" variant="outline" :aria-label="label" />
    <template #content="{ close }">
      <div class="flex gap-2 p-2" :class="beside ? 'flex-row-reverse' : 'flex-col'">
        <div v-if="$slots.shortcuts" class="flex gap-2" :class="{ 'flex-col': beside }">
          <slot name="shortcuts" :close="close" />
        </div>
        <slot :close="close" />
      </div>
    </template>
  </UPopover>
</template>
