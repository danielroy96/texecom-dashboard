<script setup lang="ts">
// A card's heading, with its subject's icon: for a settings resource, the one the sidebar has
// for it (viewFor).
defineProps<{ icon: string }>()
</script>

<template>
  <h2 class="flex min-w-0 items-center gap-2 font-semibold text-highlighted">
    <UIcon :name="icon" class="size-5 shrink-0 text-muted" />
    <span class="min-w-0 wrap-anywhere"><slot /></span>
  </h2>
</template>
