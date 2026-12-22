<script setup lang="ts">
import type { Item, Resource } from '~/utils/types'

const props = defineProps<{ resource: Resource, item: Item, filter: string }>()
const { find } = useChanges()
const draft = computed(() => find(props.resource.key, props.item.number))
const expanded = ref<string[]>([])
const onlyChanged = ref(false)
watch(() => props.filter, () => onlyChanged.value = false)

const guide: Record<string, { icon: string, summary: string }> = {
  'Digi': { icon: 'i-lucide-phone-outgoing', summary: 'Dialling options and the MSN/pre-dial number' },
  'UDL': { icon: 'i-lucide-arrow-down-up', summary: 'Wintex access, answering and call-back numbers' },
  'Radio-Pad': { icon: 'i-lucide-radio-tower', summary: 'ARC numbers, prefixes and attempts' },
  'AV module': { icon: 'i-lucide-audio-lines', summary: 'Numbers, dial attempts and re-dial delay' },
  'GPRS': { icon: 'i-lucide-signal', summary: 'Access point name and user name' },
  'Modules': { icon: 'i-lucide-cpu', summary: 'SMS service centres and modem setup' },
  'Com ports': { icon: 'i-lucide-cable', summary: 'Onboard digicom, port assignments and encryption' },
}
const groups = computed(() => sections(props.resource.fields).map(({ name, fields }) => ({
  label: name || props.resource.label,
  value: name,
  icon: guide[name]?.icon ?? 'i-lucide-settings',
  summary: guide[name]?.summary,
  count: fields.filter(f => draft.value && f.key in draft.value.after).length,
})))
const allOpen = computed(() => groups.value.every(g => expanded.value.includes(g.value)))
</script>

<template>
  <ItemEditor v-if="filter" :resource="resource" :item="item" :filter="filter" section-heading="h2" />
  <div v-else class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <USwitch v-model="onlyChanged" label="Changed only" size="sm" />
      <UButton
        v-if="!onlyChanged" variant="ghost" color="neutral" size="sm"
        :label="allOpen ? 'Collapse all' : 'Expand all'"
        :icon="allOpen ? 'i-lucide-chevrons-down-up' : 'i-lucide-chevrons-up-down'"
        @click="expanded = allOpen ? [] : groups.map(g => g.value)"
      />
    </div>
    <UEmpty v-if="onlyChanged && !draft" variant="naked" title="No changes to Communications" icon="i-lucide-list-filter">
      <template #actions>
        <UButton label="Show all settings" color="neutral" variant="outline" @click="onlyChanged = false" />
      </template>
    </UEmpty>
    <ItemEditor
      v-else-if="onlyChanged" :resource="resource" :item="item"
      :only="groups.map(g => g.value)" only-changed section-heading="h2"
    />
    <UAccordion
      v-else v-model="expanded" type="multiple" :items="groups"
      :ui="{ trigger: 'gap-3 py-3', label: 'min-w-0 flex-1 text-start whitespace-normal', body: 'px-1 pt-1 pb-5' }"
    >
      <template #default="{ item: section }">
        <span class="flex flex-wrap items-center gap-2 font-semibold text-highlighted">
          {{ section.label }}
          <UBadge v-if="section.count" color="warning" variant="subtle" size="sm" :label="`${section.count} changed`" />
        </span>
        <span v-if="section.summary" class="mt-0.5 block text-xs font-normal text-muted">
          {{ section.summary }}
        </span>
      </template>
      <template #body="{ item: section }">
        <ItemEditor :resource="resource" :item="item" :only="[section.value]" hide-section />
      </template>
    </UAccordion>
  </div>
</template>
