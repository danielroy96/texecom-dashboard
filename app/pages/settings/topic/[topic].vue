<script setup lang="ts">
import type { Item, Resource } from '~/utils/types'

// One topic (TOPICS): the matching sections of the panel-wide lists (System timers, config and
// options) on one page, so a setting is found by what it does, not by its menu number. Edits
// stage like any other.

const route = useRoute()
const { schema } = usePanel()
const { api } = useApi()
const { savedAt } = useChanges()

const topic = computed(() => TOPICS[String(route.params.topic)])
const parts = computed(() => (topic.value?.parts ?? [])
  .map(p => ({
    ...p,
    resource: schema.value?.resources.find(r => r.key === p.resource),
  }))
  .filter((p): p is { resource: Resource, sections: string[] } => !!p.resource
    && p.resource.fields.some(f => p.sections.includes(f.section ?? ''))))
// While finding a setting, only the parts that have it.
const shownParts = computed(() => filter.value
  ? parts.value.filter(p => p.resource.fields.some(f => p.sections.includes(f.section ?? '') && matches(f, filter.value)))
  : parts.value)
const items = ref<Record<string, Item>>({})
const loading = ref(false)
const error = ref<string | null>(null)
const filter = ref('')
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
  <div v-if="!topic" class="py-24 text-center text-muted">
    No such setting.
  </div>
  <div v-else class="space-y-4">
    <PageHeader :title="topic.label" :description="topic.description" :icon="topic.icon">
      <template #actions>
        <UInput v-model="filter" icon="i-lucide-search" placeholder="Find a setting" class="w-48" aria-label="Find a setting" />
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read again" :loading="loading" @click="load(true)" />
      </template>
    </PageHeader>

    <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the panel" :description="error" />

    <UCard v-for="part in shownParts" :key="part.resource.key">
      <template #header>
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-xs text-muted">From {{ part.resource.label }}</span>
          <NuxtLink :to="`/settings/${part.resource.key}`" class="text-xs text-primary">
            All of {{ part.resource.label }}
          </NuxtLink>
        </div>
      </template>
      <div v-if="!items[part.resource.key]" class="flex justify-center py-8 text-sm text-muted">
        <UIcon v-if="loading" name="i-lucide-loader" class="size-6 animate-spin text-dimmed" />
        <span v-else-if="panelBusy.busy.value">Waiting for the panel…</span>
        <span v-else-if="error">Nothing to show until the panel can be read.</span>
      </div>
      <ItemEditor v-else :resource="part.resource" :item="items[part.resource.key]!" :filter="filter" :only="part.sections" />
    </UCard>
  </div>
</template>
