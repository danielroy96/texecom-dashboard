<script setup lang="ts">
// A compact status with details that also work by touch and keyboard.
defineOptions({ inheritAttrs: false })
defineProps<{
  title: string
  label: string
  description: string
  color: 'primary' | 'neutral' | 'success' | 'warning'
}>()
</script>

<template>
  <UPopover :content="{ align: 'end', collisionPadding: 12 }">
    <UButton
      v-bind="$attrs" size="xs" variant="subtle" :color="color" :label="label" :aria-label="`${title} · ${label}`"
      trailing-icon="i-lucide-chevron-down" class="group gap-1 px-1.5"
      :ui="{ trailingIcon: 'size-3 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none' }"
    />
    <template #content>
      <div class="w-68 max-w-[calc(100vw-2rem)] space-y-2 p-3 text-sm wrap-anywhere">
        <p class="font-medium text-highlighted">
          {{ title }} · {{ label }}
        </p>
        <p>{{ description }}</p>
        <slot />
      </div>
    </template>
  </UPopover>
</template>
