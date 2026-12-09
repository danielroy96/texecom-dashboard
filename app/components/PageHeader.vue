<script setup lang="ts">
// The top of every page but the overview: what the page is, in a line or two, and its actions
// on the right.

defineProps<{ title: string, icon: string, description?: string }>()
</script>

<template>
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-xl font-semibold text-highlighted">
        <UIcon :name="icon" class="size-5 shrink-0" />
        {{ title }}
      </h1>
      <p v-if="description || $slots.description" class="mt-1 max-w-3xl text-sm text-muted">
        <slot name="description">
          {{ description }}
        </slot>
      </p>
    </div>
    <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
