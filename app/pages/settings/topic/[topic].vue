<script setup lang="ts">
import type { Resource } from '~/utils/types'

// One topic (TOPICS): the matching sections of the panel-wide lists (System timers, config and
// options) on one page, so a setting is found by what it does, not by its menu number. Edits
// stage like any other.

const route = useRoute()
const { schema } = usePanel()
const { find } = useChanges()

const topic = computed(() => TOPICS[String(route.params.topic)])
const related = computed(() => schema.value?.resources.find(r => r.key === topic.value?.related))
const clock = useTemplateRef('clock')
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
  return parts.value.map(({ resource, sections }) => {
    const draft = find(resource.key, resource.first)
    const total = resource.fields.filter(f => sections.includes(f.section ?? '')
      && (!onlyChanged.value || (draft && f.key in draft.after))
      && (exact
        ? f.key === exact && f.label === filter.value
        : matches(f, filter.value))).length
    return { resource, sections, total }
  }).filter(part => part.total)
})
const matchesCount = computed(() => shownParts.value.reduce((sum, part) => sum + part.total, 0))
// Use the same reactive entries as the full lists. A failed fresh read
// must not be replaced with a successful cached response, or hide the
// other two lists. Subscribe once in setup, enabling only this topic's lists.
const lists = new Set(Object.values(TOPICS).flatMap(t => t.parts.map(p => p.resource)))
const reads = Object.fromEntries(Array.from(lists, key => [
  key,
  useConfigItems(() => parts.value.some(p => p.resource.key === key)
    ? key
    : undefined),
] as const))
const active = computed(() => parts.value.map(p => reads[p.resource.key]!))
const loading = computed(() => active.value.some(r => r.isLoading.value))
const cards = computed(() => shownParts.value.map((part) => {
  const read = reads[part.resource.key]!
  return {
    ...part,
    item: read.items.value[0],
    loading: read.isLoading.value,
    error: read.error.value,
  }
}))
const links = computed(() => filter.value || onlyChanged.value
  ? []
  : cards.value.flatMap(part => part.item
      ? settingSections(part.resource, part.sections)
      : []))
async function readAgain() {
  await Promise.all([
    clock.value?.load(),
    ...active.value.map(r => r.readAgain()),
  ])
}

const panelBusy = usePanelBusy(readAgain)
watch(() => active.value.map(r => r.error.value).find(err => errorCode(err) === 'udl_busy'), (err) => {
  if (err)
    panelBusy.handle(err)
  else
    panelBusy.clear()
}, { immediate: true })
</script>

<template>
  <PagePanel
    :id="`topic-${String(route.params.topic)}`"
    requires="schema"
    :title="topic?.label ?? 'Settings'"
    :icon="topic?.icon"
    :description="topic?.description"
  >
    <template v-if="topic && related && !filter && !onlyChanged" #description>
      {{ topic.description }}
      <ULink :to="`/settings/${related.key}`" class="inline-block text-primary underline underline-offset-2">
        View {{ resourceLabel(related) }}
      </ULink>
    </template>
    <template v-if="topic && schema" #filters>
      <SettingTools v-model:filter="filter" v-model:changed="onlyChanged" numbered :links="links" :matches="matchesCount" />
    </template>
    <template v-if="topic && schema" #actions>
      <PanelAction icon="i-lucide-refresh-cw" label="Read again" hint="Read these settings from the panel" :loading="loading" @click="readAgain" />
    </template>

    <UEmpty v-if="!topic" icon="i-lucide-settings" title="No such setting" />
    <UEmpty v-else-if="!schema" loading icon="i-lucide-settings" title="Loading…" />
    <template v-else>
      <CommunicationsLinks v-if="route.params.topic === 'reporting' && !filter && !onlyChanged" />
      <PanelBusyAlert v-if="panelBusy.busy.value" :seconds-left="panelBusy.secondsLeft.value" />

      <UEmpty
        v-if="(filter || onlyChanged) && !shownParts.length"
        :icon="onlyChanged ? 'i-lucide-list-filter' : 'i-lucide-search-x'"
        :title="onlyChanged ? 'No changes in this topic' : 'No matching settings'"
        :actions="[{ label: 'Show every setting', icon: 'i-lucide-eye', color: 'neutral', variant: 'outline', onClick: () => { filter = ''; onlyChanged = false } }]"
      />

      <SettingLayout v-if="cards.length" :links="links">
        <UCard v-if="route.params.topic === 'clock' && !filter && !onlyChanged" :ui="{ body: 'p-4 sm:p-4' }">
          <PanelClock ref="clock" settings />
        </UCard>
        <UCard v-if="route.params.topic === 'bells' && !filter && !onlyChanged">
          <template #header>
            <CardTitle icon="i-lucide-siren">
              If nobody disarms
            </CardTitle>
          </template>
          <AlarmSequence />
        </UCard>
        <UCard v-for="part in cards" :id="`list-${part.resource.key}`" :key="part.resource.key" tabindex="-1" class="jump-target">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <CardTitle :icon="viewFor(part.resource.key).icon">
                {{ resourceLabel(part.resource) }}
              </CardTitle>
              <UButton
                :to="`/settings/${part.resource.key}`" size="sm" variant="ghost" color="neutral"
                label="View all" :aria-label="`View all ${resourceLabel(part.resource)}`" trailing-icon="i-lucide-arrow-right"
              />
            </div>
          </template>
          <UAlert
            v-if="part.error && errorCode(part.error) !== 'udl_busy'" color="error" variant="subtle"
            icon="i-lucide-circle-x" :class="{ 'mb-4': part.item }"
            :title="`Couldn't read ${resourceLabel(part.resource)}${part.item ? ' · Showing the last read' : ''}`"
            :description="explainError(part.error)"
            :actions="[{ label: 'Try again', variant: 'outline', loading: part.loading, onClick: () => reads[part.resource.key]!.readAgain() }]"
          />
          <div v-if="!part.item && (!part.error || errorCode(part.error) === 'udl_busy')">
            <div v-if="part.loading" class="space-y-6">
              <USkeleton v-for="n in 3" :key="n" class="h-16" />
            </div>
            <UEmpty
              v-else
              :icon="panelBusy.busy.value ? 'i-lucide-hourglass' : 'i-lucide-circle-x'"
              :description="panelBusy.busy.value ? 'Waiting for the panel…' : 'Nothing to show until the panel can be read.'"
              variant="naked"
            />
          </div>
          <ItemEditor v-if="part.item" :resource="part.resource" :item="part.item" :filter="filter" :only="part.sections" :only-changed="onlyChanged" :hide-section="part.sections.length === 1" />
        </UCard>
      </SettingLayout>
    </template>
  </PagePanel>
</template>
