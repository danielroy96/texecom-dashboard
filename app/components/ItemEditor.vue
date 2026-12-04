<script setup lang="ts">
import type { Item, Resource } from '~/utils/types'

// Every field of one item (a zone, a user...), in the manual's sections, editable where the
// service allows. Edits go to the staged changes, not the panel.

const props = defineProps<{ resource: Resource, item: Item, filter?: string }>()
const { stage, current } = useChanges()
const title = computed(() => itemTitle(props.resource, props.item.number, props.item.values))
// Badges only help when a page mixes confirmed and unconfirmed settings; when none are
// confirmed, the page says so once.
const mixed = computed(() => props.resource.fields.some(f => f.status === 'verified')
  && props.resource.fields.some(f => f.status === 'inferred'))
const groups = computed(() => sections(props.resource.fields
  .filter(f => applies(f, props.item.values) && matches(f, props.filter ?? ''))))
</script>

<template>
  <div class="space-y-8">
    <section v-for="group in groups" :key="group.name" class="space-y-5">
      <h3 v-if="group.name && groups.length > 1" class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        {{ group.name }}
      </h3>
      <FieldControl
        v-for="field in group.fields"
        :key="field.key"
        :field="field"
        :value="current(resource.key, item, field.key)"
        :original="item.values[field.key]"
        :show-status="mixed"
        @change="v => stage(resource, item, title, field.key, v)"
      />
    </section>
    <p v-if="!groups.length" class="py-8 text-center text-sm text-muted">
      No settings match “{{ filter }}”.
    </p>
  </div>
</template>
