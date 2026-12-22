<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SnapshotDiff } from '~/utils/types'

type MemoryRange = SnapshotDiff['unmapped'][number]
const props = defineProps<{ ranges: MemoryRange[] }>()
const page = ref(1)
const perPage = 10
const rows = computed(() => props.ranges.slice((page.value - 1) * perPage, page.value * perPage))
const columns: TableColumn<MemoryRange>[] = [
  {
    id: 'address',
    header: 'Address',
    cell: ({ row }) => `0x${row.original.address.toString(16).toUpperCase().padStart(4, '0')}`,
    meta: {
      class: { th: 'w-20' },
    },
  },
  {
    accessorKey: 'old',
    header: 'Was',
    meta: {
      class: { td: 'line-through' },
    },
  },
  {
    accessorKey: 'new',
    header: 'Now',
    meta: {
      class: { td: 'text-highlighted' },
    },
  },
]
</script>

<template>
  <UAccordion
    :items="[{ label: `${ranges.length} unmapped memory ${ranges.length === 1 ? 'range' : 'ranges'}`, icon: 'i-lucide-memory-stick' }]"
    :ui="{ label: 'whitespace-normal text-start' }"
  >
    <template #body>
      <p class="mb-2 text-xs text-muted">
        These bytes changed in configuration memory. No known setting covers them.
      </p>
      <UTable
        :data="rows" :columns="columns"
        :ui="{ base: 'table-fixed', th: 'px-2 py-2 text-xs', td: 'px-2 py-1.5 align-top font-mono text-xs break-all whitespace-normal' }"
      />
      <UPagination
        v-if="ranges.length > perPage" v-model:page="page" :total="ranges.length" :items-per-page="perPage"
        :sibling-count="1" :show-controls="false" show-edges size="sm" class="mt-2 flex justify-center"
        aria-label="Unmapped memory pages"
      />
    </template>
  </UAccordion>
</template>
