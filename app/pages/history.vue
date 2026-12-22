<script setup lang="ts">
import type HistoryChanges from '~/components/HistoryChanges.vue'
import type HistorySnapshots from '~/components/HistorySnapshots.vue'

const { info } = usePanel()
const changes = useTemplateRef<InstanceType<typeof HistoryChanges>>('changes')
const live = useLivePanel()
const route = useRoute()
const router = useRouter()
const snapshots = useTemplateRef<InstanceType<typeof HistorySnapshots>>('snapshots')
const tabs = [
  { label: 'Snapshots', icon: 'i-lucide-camera', value: 'snapshots' },
  { label: 'Changes', icon: 'i-lucide-send', value: 'changes' },
]
const view = computed({
  get: () => route.query.tab === 'changes'
    ? 'changes'
    : 'snapshots',
  set: (tab: string) => void router.replace({
    query: {
      ...route.query,
      tab: tab === 'changes'
        ? tab
        : undefined,
      change: undefined,
    },
  }),
})

const refreshing = computed(() => !!(changes.value?.loading || snapshots.value?.loading))
function refresh() {
  void (changes.value ?? snapshots.value)?.load()
}
</script>

<template>
  <PagePanel id="history" title="Settings history" icon="i-lucide-history">
    <template v-if="info?.history !== false" #filters>
      <UTabs
        v-model="view" variant="link" :content="false" :items="tabs" aria-label="Settings history"
        :ui="{ trigger: 'px-2 @max-lg/panel:text-xs', leadingIcon: '@max-lg/panel:hidden' }"
      />
    </template>
    <template v-if="info?.history !== false" #actions>
      <PanelAction
        icon="i-lucide-refresh-cw" label="Refresh" hint="Refresh the saved history"
        :loading="refreshing" :disabled="snapshots?.taking || changes?.undoing" @click="refresh"
      />
      <PanelAction
        v-if="view === 'snapshots'" icon="i-lucide-camera" label="Take snapshot"
        hint="Read every setting from the panel and save a snapshot if anything changed"
        :loading="snapshots?.taking" :disabled="!live || refreshing || snapshots?.busy"
        @click="snapshots?.takeNow()"
      />
    </template>

    <UAlert
      v-if="info?.history === false"
      color="neutral"
      variant="subtle"
      icon="i-lucide-archive-x"
      title="The alarm service keeps no history"
      description="The alarm service isn't set up to keep history, so there's no event log archive, settings snapshots or record of changes."
    />
    <template v-else>
      <HistoryStrip />
      <HistorySnapshots v-if="view === 'snapshots'" ref="snapshots" />
      <HistoryChanges v-else ref="changes" />
    </template>
  </PagePanel>
</template>
