<script setup lang="ts">
// A setting embedded in another screen can fail independently of that screen's readings.
const props = defineProps<{
  error: Error
  loading: boolean
  previous: boolean
  title: string
}>()
const emit = defineEmits<{ retry: [] }>()
const panelBusy = usePanelBusy(() => emit('retry'))
watch(() => props.error, (error) => {
  if (!panelBusy.handle(error))
    panelBusy.clear()
}, { immediate: true })
</script>

<template>
  <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
  <UAlert
    v-else :color="previous ? 'warning' : 'error'" variant="subtle" icon="i-lucide-circle-x"
    :title="title" :description="explainError(error)"
  >
    <template #actions>
      <UButton color="neutral" variant="outline" size="sm" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="emit('retry')" />
    </template>
  </UAlert>
</template>
