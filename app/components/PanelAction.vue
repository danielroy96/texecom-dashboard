<script setup lang="ts">
// A secondary dashboard action. Keep a square, labelled target when only the
// icon fits, including while the icon changes to a loading spinner.
defineOptions({ inheritAttrs: false })
defineProps<{ label: string, icon: string, hint: string }>()
</script>

<template>
  <UTooltip :text="hint">
    <UButton
      v-bind="$attrs" color="neutral" variant="outline" :label="label" :icon="icon"
      :aria-label="label" class="@max-md/panel:px-1.5" :ui="{ label: 'hidden @md/panel:inline' }"
    />
  </UTooltip>
</template>
