<script setup lang="ts">
import type { Field, Item, Resource } from '~/utils/types'

const props = defineProps<{ resource: Resource, field: Field, affected?: Item[], total: number }>()
const emit = defineEmits<{ undo: [] }>()
const label = computed(() => fieldLabel(props.field))
const summary = computed(() => `Changed on ${props.affected?.length} of ${props.total}`)
</script>

<template>
  <div v-if="affected?.length" class="flex flex-wrap items-center gap-1.5">
    <UPopover :content="{ align: 'start', collisionPadding: 12 }">
      <UButton
        icon="i-lucide-list-checks" color="primary" variant="soft" size="xs"
        :label="summary" :aria-label="`${summary} · ${label}`" trailing-icon="i-lucide-chevron-down"
      />
      <template #content>
        <div
          role="region" tabindex="0" :aria-label="`${label} · ${summary}`"
          class="max-h-[min(20rem,var(--reka-popover-content-available-height))] max-w-[min(20rem,calc(100vw-2rem))] space-y-2 overflow-auto rounded-md p-3 text-sm wrap-anywhere focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <p class="font-semibold text-highlighted">
            {{ label }}
          </p>
          <ul class="space-y-1 text-muted">
            <li v-for="item in affected" :key="item.number">
              {{ itemTitle(resource, item.number, item.values) }}
            </li>
          </ul>
        </div>
      </template>
    </UPopover>
    <UButton color="neutral" variant="ghost" size="xs" icon="i-lucide-undo-2" label="Undo" :aria-label="`Undo ${label}`" @click="emit('undo')" />
  </div>
</template>
