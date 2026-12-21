<script setup lang="ts">
defineOptions({ inheritAttrs: false })
defineProps<{
  label: string
  sorted: false | 'asc' | 'desc'
}>()
</script>

<template>
  <!-- The compact layout has a separate picker. Keep header names for assistive technology. -->
  <span class="@min-[44rem]/table:hidden">{{ label }}</span>
  <UButton
    v-bind="$attrs"
    color="neutral" variant="ghost" size="sm" class="-mx-2 -my-1 px-2 text-sm font-semibold text-highlighted @max-[44rem]/table:hidden"
    :aria-label="`Sort by ${label.toLowerCase()}`"
    :trailing-icon="sorted ? (sorted === 'asc' ? 'i-lucide-arrow-up-narrow-wide' : 'i-lucide-arrow-down-wide-narrow') : 'i-lucide-arrow-up-down'"
    :ui="{ trailingIcon: 'size-3.5 text-muted' }"
  >
    <slot>{{ label }}</slot>
  </UButton>
</template>
