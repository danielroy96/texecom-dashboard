<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ArchivedEntry } from '~/utils/types'

const props = defineProps<{ events: ArchivedEntry[] }>()
const page = ref(1)
const perPage = 5
const start = computed(() => (page.value - 1) * perPage)
const rows = computed(() => props.events.slice(start.value, start.value + perPage))
watch(() => props.events.length, (length) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(length / perPage)))
})
const columns: TableColumn<ArchivedEntry>[] = [
  {
    id: 'event',
    header: 'Event',
    meta: {
      class: { td: 'wrap-anywhere @max-lg/table:col-span-2 @max-lg/table:font-medium @max-lg/table:text-highlighted' },
    },
  },
  {
    id: 'device',
    header: 'Device',
    meta: {
      class: { td: 'whitespace-nowrap text-muted @max-lg/table:text-xs' },
    },
  },
  {
    id: 'when',
    header: 'When',
    meta: {
      class: { th: 'text-right', td: 'text-right tabular-nums text-muted @max-lg/table:text-xs @lg/table:whitespace-nowrap' },
    },
  },
]
</script>

<template>
  <UTable
    role="region" aria-label="Recent tampers and trouble"
    :data="rows" :columns="columns" :get-row-id="e => String(e.id)"
    :ui="{
      ...cardTableUI,
      base: '@max-lg/table:block',
      thead: '@max-lg/table:sr-only',
      tbody: '@max-lg/table:block',
      tr: '@max-lg/table:grid @max-lg/table:grid-cols-[auto_minmax(0,1fr)] @max-lg/table:gap-x-3 @max-lg/table:gap-y-1 @max-lg/table:px-4 sm:@max-lg/table:px-6 @max-lg/table:py-2',
      td: 'p-0 whitespace-normal @lg/table:p-2 @lg/table:first:ps-4 @lg/table:last:pe-4 sm:@lg/table:first:ps-6 sm:@lg/table:last:pe-6',
    }"
  >
    <template #event-cell="{ row: { original: e } }">
      {{ eventText(e) }}
    </template>
    <template #device-cell="{ row: { original: e } }">
      Device {{ e.parameter }}
    </template>
    <template #when-cell="{ row: { original: e } }">
      <time :datetime="e.panel_time" :title="formatTime(e.panel_time, { seconds: true })">{{ formatTime(e.panel_time) }}</time>
    </template>
  </UTable>
  <div v-if="events.length > perPage" class="mt-3 flex flex-wrap items-center justify-between gap-2">
    <span class="text-xs text-muted tabular-nums" role="status">{{ start + 1 }}–{{ start + rows.length }} of {{ events.length }}</span>
    <UPagination v-model:page="page" :items-per-page="perPage" :total="events.length" :show-controls="false" size="sm" aria-label="Network event pages" />
  </div>
</template>
