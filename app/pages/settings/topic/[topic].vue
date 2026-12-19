<script setup lang="ts">
import type { Item, Resource } from '~/utils/types'

// One topic (TOPICS): the matching sections of the panel-wide lists (System timers, config and
// options) on one page, so a setting is found by what it does, not by its menu number. Edits
// stage like any other.

const route = useRoute()
const { schema } = usePanel()
const { api } = useApi()
const { savedAt, find } = useChanges()

const topic = computed(() => TOPICS[String(route.params.topic)])
const parts = computed(() => (topic.value?.parts ?? [])
  .map(p => ({
    ...p,
    resource: schema.value?.resources.find(r => r.key === p.resource),
  }))
  .filter((p): p is { resource: Resource, sections: string[] } => !!p.resource
    && p.resource.fields.some(f => p.sections.includes(f.section ?? ''))))
const filter = ref('')
const onlyChanged = ref(false)
watch([filter, topic], () => {
  onlyChanged.value = false
})
const shownParts = computed(() => {
  const exact = filter.value && filter.value === route.query.find && route.query.field
  return parts.value.filter(({ resource, sections }) => {
    const draft = find(resource.key, resource.first)
    return resource.fields.some(f => sections.includes(f.section ?? '')
      && (!onlyChanged.value || (draft && f.key in draft.after))
      && (exact
        ? f.key === exact
        : matches(f, filter.value)))
  })
})
const items = ref<Record<string, Item>>({})
const loading = ref(false)
const error = ref<string | null>(null)
const panelBusy = usePanelBusy(() => load())

async function load(fresh = false) {
  loading.value = true
  try {
    const read = await Promise.all(parts.value.map(p =>
      api<{ items: Item[] }>(`config/${p.resource.key}${fresh ? '?fresh=1' : ''}`)
        .then(res => [p.resource.key, res.items[0]] as const)))
    items.value = Object.fromEntries(read.filter(([, i]) => !!i)) as Record<string, Item>
    error.value = null
    panelBusy.clear()
  }
  catch (err) {
    if (panelBusy.handle(err))
      error.value = null
    else
      error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}
watch(() => parts.value.map(p => p.resource.key).join(), () => {
  items.value = {}
  filter.value = String(route.query.find ?? '')
  void load()
}, { immediate: true })
watch(savedAt, () => load(true))
watch(() => route.query.find, f => (filter.value = String(f ?? '')))
</script>

<template>
  <PagePanel
    :id="`topic-${String(route.params.topic)}`"
    :title="topic?.label ?? 'Settings'"
    :icon="topic?.icon"
    :description="topic?.description"
  >
    <template v-if="topic" #filters>
      <UInput v-model="filter" icon="i-lucide-search" placeholder="Find a setting" class="min-w-0 max-w-64 flex-[1_1_8rem]" aria-label="Find a setting" />
      <USwitch v-if="!filter" v-model="onlyChanged" label="Changed only" class="shrink-0 @max-[22rem]/panel:order-last @max-[22rem]/panel:basis-full" />
    </template>
    <template v-if="topic" #actions>
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" aria-label="Read again" :ui="{ label: 'hidden @md/panel:inline' }" :loading="loading" @click="load(true)" />
    </template>

    <UEmpty v-if="!topic" icon="i-lucide-settings" title="No such setting" />
    <template v-else>
      <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the panel" :description="error" />

      <UEmpty
        v-if="(filter || onlyChanged) && !shownParts.length"
        icon="i-lucide-search-x"
        :title="onlyChanged ? 'No changes in this topic' : `No settings match “${filter}”`"
        :actions="[{ label: 'Show every setting', color: 'neutral', variant: 'outline', onClick: () => { filter = ''; onlyChanged = false } }]"
      />

      <UCard v-for="part in shownParts" :key="part.resource.key" class="max-w-3xl">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold text-highlighted">
              {{ resourceLabel(part.resource) }}
            </h2>
            <UButton
              :to="`/settings/${part.resource.key}`" size="sm" variant="ghost" color="neutral"
              class="-me-2" label="View all" :aria-label="`View all ${resourceLabel(part.resource)}`" trailing-icon="i-lucide-arrow-right"
            />
          </div>
        </template>
        <div v-if="!items[part.resource.key]">
          <div v-if="loading" class="space-y-6">
            <USkeleton v-for="n in 3" :key="n" class="h-16" />
          </div>
          <UEmpty
            v-else
            icon="i-lucide-hourglass"
            :description="panelBusy.busy.value ? 'Waiting for the panel…' : 'Nothing to show until the panel can be read.'"
            variant="naked"
          />
        </div>
        <ItemEditor v-else :resource="part.resource" :item="items[part.resource.key]!" :filter="filter" :only="part.sections" :only-changed="onlyChanged" @clear="filter = ''" />
      </UCard>
    </template>
  </PagePanel>
</template>
