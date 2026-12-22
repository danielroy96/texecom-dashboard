<script setup lang="ts">
import type { ChartTick } from '~/utils/chartLabels'
import { useElementSize } from '@vueuse/core'
import { chartLabels } from '~/utils/chartLabels'

const props = defineProps<{ marks: ChartTick[] }>()
const { width } = useElementSize(useTemplateRef('axis'))
const labels = computed(() => chartLabels(props.marks, width.value))
defineExpose({ width })
</script>

<template>
  <div ref="axis" class="relative h-4 text-xs whitespace-nowrap text-muted tabular-nums" aria-hidden="true">
    <span
      v-for="m in labels" :key="m.x" class="absolute"
      :style="{ left: `${100 * m.x}%`, transform: `translateX(-${100 * m.shift}%)` }"
    >{{ m.label }}</span>
  </div>
</template>
