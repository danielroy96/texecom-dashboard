<script setup lang="ts">
import type { Item, Resource } from '~/utils/types'
import { useQuery } from '@pinia/colada'

// One topic (TOPICS): the matching sections of the panel-wide lists (System timers, config and
// options) on one page, so a setting is found by what it does, not by its menu number. Edits
// stage like any other.

const route = useRoute()
const { schema } = usePanel()
const config = useConfig()
const { find } = useChanges()

const topic = computed(() => TOPICS[String(route.params.topic)])
const parts = computed(() => (topic.value?.parts ?? [])
  .map(p => ({
    ...p,
    resource: schema.value?.resources.find(r => r.key === p.resource),
  }))
  .filter((p): p is { resource: Resource, sections: string[] } => !!p.resource
    && p.resource.fields.some(f => p.sections.includes(f.section ?? ''))))
const filter = useSettingFilter()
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
// Each list's one item, from the shared reads (useConfig): the last read shows at once, and is
// read again behind it when it's old.
const keys = computed(() => parts.value.map(p => p.resource.key))
const { data, isLoading, error: readError, refetch } = useQuery(() => ({
  key: [
    CONFIG_KEY,
    'topic',
    String(route.params.topic),
    ...keys.value,
  ],
  query: async () => {
    const read = await Promise.all(keys.value.map(async k => [k, (await config.items(k))[0]] as const))
    return Object.fromEntries(read.filter(([, i]) => !!i)) as Record<string, Item>
  },
  enabled: keys.value.length > 0,
}))
const items = computed(() => data.value ?? {})
const readingAgain = ref(false)
const loading = computed(() => isLoading.value || readingAgain.value)
async function readAgain() {
  readingAgain.value = true
  try {
    await Promise.all(keys.value.map(k => config.readAgain(k)))
  }
  catch {
    // the failure shows below, from the read that follows
  }
  finally {
    readingAgain.value = false
  }
  await refetch()
}

const panelBusy = usePanelBusy(() => refetch())
watch(readError, (err) => {
  if (!err)
    panelBusy.clear()
  else
    panelBusy.handle(err)
})
const error = computed(() => readError.value && !panelBusy.busy.value
  ? readError.value.message
  : null)
</script>

<template>
  <PagePanel
    :id="`topic-${String(route.params.topic)}`"
    requires="schema"
    :title="topic?.label ?? 'Settings'"
    :icon="topic?.icon"
    :description="topic?.description"
  >
    <template v-if="topic && schema" #filters>
      <FilterInput v-model="filter" label="Find a setting" />
      <USwitch v-if="!filter" v-model="onlyChanged" label="Changed only" class="shrink-0 @max-[22rem]/panel:order-last @max-[22rem]/panel:basis-full" />
    </template>
    <template v-if="topic && schema" #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read these settings from the panel" :loading="loading" @click="readAgain" />
    </template>

    <UEmpty v-if="!topic" icon="i-lucide-settings" title="No such setting" />
    <UEmpty v-else-if="!schema" loading icon="i-lucide-settings" title="Loading…" />
    <template v-else>
      <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't read the panel" :description="error" />

      <UEmpty
        v-if="(filter || onlyChanged) && !shownParts.length"
        :icon="onlyChanged ? 'i-lucide-list-filter' : 'i-lucide-search-x'"
        :title="onlyChanged ? 'No changes in this topic' : `No settings match “${filter}”`"
        :actions="[{ label: 'Show every setting', icon: 'i-lucide-eye', color: 'neutral', variant: 'outline', onClick: () => { filter = ''; onlyChanged = false } }]"
      />

      <UCard v-for="part in shownParts" :key="part.resource.key" class="max-w-3xl">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <CardTitle :icon="viewFor(part.resource.key).icon">
              {{ resourceLabel(part.resource) }}
            </CardTitle>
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
            :icon="panelBusy.busy.value ? 'i-lucide-hourglass' : 'i-lucide-circle-x'"
            :description="panelBusy.busy.value ? 'Waiting for the panel…' : 'Nothing to show until the panel can be read.'"
            variant="naked"
          />
        </div>
        <ItemEditor v-else :resource="part.resource" :item="items[part.resource.key]!" :filter="filter" :only="part.sections" :only-changed="onlyChanged" />
      </UCard>
    </template>
  </PagePanel>
</template>
