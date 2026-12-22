<script setup lang="ts">
import type { FieldValue } from '~/utils/types'

// A code, tag or password: hidden until its own button is clicked, and hidden again when the
// value changes or it leaves the page. The dots are always the same number, so they don't
// give its length away. `true` is one the alarm service keeps to itself (gateway.protected).
const props = defineProps<{
  value: FieldValue | undefined
  /** What it is, for the button: "Code", "UDL password, on panel". Never the value. */
  label: string
}>()

const shown = ref(false)
const secret = computed(() => typeof props.value === 'string' && props.value !== '')
watch(() => [props.value, props.label], () => {
  shown.value = false
}, { flush: 'sync' })
</script>

<template>
  <span v-if="secret" class="inline-flex max-w-full items-center gap-1">
    <span v-if="shown" class="min-w-0 font-mono whitespace-pre-wrap wrap-anywhere">{{ value }}</span>
    <template v-else>
      <span aria-hidden="true" class="font-mono tracking-wider">••••••</span>
      <span class="sr-only">Hidden</span>
    </template>
    <UButton
      size="xs" color="neutral" variant="ghost" class="shrink-0"
      :icon="shown ? 'i-lucide-eye-off' : 'i-lucide-eye'"
      :aria-label="`${shown ? 'Hide' : 'Show'} ${label}`"
      @click.stop.prevent="shown = !shown"
    />
  </span>
  <UBadge v-else-if="value === true" color="success" variant="subtle" size="sm" label="Set" />
  <span v-else class="text-muted">{{ value === undefined || value === null ? '—' : 'Not set' }}</span>
</template>
