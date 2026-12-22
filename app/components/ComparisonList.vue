<script setup lang="ts">
import type { DiffGroup } from './DiffList.vue'

const props = defineProps<{
  groups: DiffGroup[]
  label: string
  beforeLabel?: string
  afterLabel?: string
  settings?: boolean
}>()
const picked = defineModel<Set<string>>()
const search = ref('')
const page = ref(1)
const perPage = 8
const matches = computed(() => matchingGroups(props.groups, search.value))
const start = computed(() => (page.value - 1) * perPage)
const shown = computed(() => matches.value.slice(start.value, start.value + perPage))
const selectedHere = computed(() => matches.value.filter(g => picked.value?.has(g.key)).length)
const hidden = computed(() => (picked.value?.size ?? 0) - selectedHere.value)
const list = useTemplateRef('list')

watch(matches, () => page.value = 1)

function select(groups: DiffGroup[], on: boolean) {
  const next = new Set(picked.value)
  for (const group of groups) {
    if (on)
      next.add(group.key)
    else
      next.delete(group.key)
  }
  picked.value = next
}

async function changePage(n: number) {
  page.value = n
  await nextTick()
  list.value?.focus({ preventScroll: true })
  list.value?.scrollIntoView({ block: 'start' })
}
</script>

<template>
  <section ref="list" :aria-label="label" tabindex="-1" class="jump-target space-y-3">
    <div v-if="groups.length > 4 || (picked && groups.length > 1)" class="flex flex-wrap items-center justify-between gap-2">
      <FilterInput v-if="groups.length > 4" v-model="search" :label="`Search ${label.toLowerCase()}`" placeholder="Find an item or setting" />
      <div v-if="picked" class="flex flex-wrap items-center gap-1">
        <UButton
          color="neutral" variant="outline" size="sm"
          :label="search.trim() ? `Select matches (${matches.length})` : `Select all (${groups.length})`"
          :disabled="selectedHere === matches.length" @click="select(matches, true)"
        />
        <UButton
          color="neutral" variant="ghost" size="sm"
          label="Clear selection" :disabled="!picked.size" @click="picked = new Set()"
        />
      </div>
    </div>
    <p v-if="search.trim() || matches.length > perPage" class="text-xs text-muted tabular-nums" role="status">
      <template v-if="matches.length > perPage">
        {{ start + 1 }}–{{ start + shown.length }} of
      </template>
      {{ matches.length }} {{ matches.length === 1 ? 'item' : 'items' }}<template v-if="search.trim()">
        matching your search
      </template>
      <template v-if="hidden">
        · {{ hidden }} selected outside this search
      </template>
    </p>
    <UEmpty v-if="!matches.length" icon="i-lucide-search-x" title="No matching items" size="sm" variant="naked">
      <template #actions>
        <UButton label="Reset search" icon="i-lucide-x" variant="outline" color="neutral" @click="search = ''" />
      </template>
    </UEmpty>
    <DiffList v-else :groups="shown" :before-label="beforeLabel" :after-label="afterLabel">
      <template v-if="picked" #title="{ group }">
        <UCheckbox
          :model-value="picked.has(group.key)" :label="group.title" :aria-label="`Restore ${group.title}`"
          :ui="{ wrapper: 'min-w-0 flex-1', label: 'block wrap-anywhere' }" class="min-w-0 flex-1"
          @update:model-value="v => select([group], v === true)"
        />
      </template>
      <template v-if="settings" #setting="{ row }">
        <ULink v-if="row.to" :to="row.to" class="text-primary underline">
          {{ row.label }}
        </ULink>
        <template v-else>
          {{ row.label }}
        </template>
      </template>
      <template v-if="settings" #actions="{ group }">
        <UButton v-if="group.to" :to="group.to" size="xs" color="neutral" variant="ghost" trailing-icon="i-lucide-arrow-right" label="Settings" :aria-label="`Settings for ${group.title}`" />
      </template>
    </DiffList>
    <UPagination
      v-if="matches.length > perPage"
      :page="page" :total="matches.length" :items-per-page="perPage"
      :sibling-count="1" :show-controls="false" show-edges size="sm"
      :aria-label="`${label} pages`" class="flex justify-center" @update:page="changePage"
    />
  </section>
</template>
