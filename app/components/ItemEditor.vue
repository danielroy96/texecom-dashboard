<script setup lang="ts">
import type { Item, Resource } from '~/utils/types'

// Every field of one item (a zone, a user...), editable where the service allows. Edits go to
// the staged changes, not the panel.

const props = defineProps<{ resource: Resource, item: Item }>()
const { stage, current } = useChanges()
const view = computed(() => viewFor(props.resource.key))
const title = computed(() => view.value.title(props.item.number, props.item.values))
</script>

<template>
  <div class="space-y-5">
    <FieldControl
      v-for="field in resource.fields.filter(f => applies(f, item.values))"
      :key="field.key"
      :field="field"
      :value="current(resource.key, item, field.key)"
      :original="item.values[field.key]"
      @change="v => stage(resource, item, title, field.key, v)"
    />
  </div>
</template>
