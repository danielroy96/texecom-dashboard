<script setup lang="ts">
import type { DiffGroup } from './DiffList.vue'

const props = defineProps<{ groups: DiffGroup[], label: string, disabled?: boolean }>()
const accepted = defineModel<boolean>({ required: true })
const risks = computed(() => [
  ...new Set(props.groups.flatMap(g => g.rows.flatMap(r => r.risk
    ? [r.risk]
    : []))),
])
</script>

<template>
  <UAlert
    v-if="risks.length" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
    title="Check the effects of these changes"
  >
    <template #description>
      <ul class="list-disc space-y-1 ps-4">
        <li v-for="risk in risks" :key="risk">
          {{ risk }}
        </li>
      </ul>
      <UCheckbox v-model="accepted" class="mt-3" :label="label" :disabled="disabled" />
    </template>
  </UAlert>
</template>
