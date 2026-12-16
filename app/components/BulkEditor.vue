<script setup lang="ts">
import type { Field, FieldValue, Item, Resource } from '~/utils/types'

// Several items of one kind (zones, users...) edited together: a change stages for every one of
// them. Names and other text stay per item. A setting that differs between them says so, and
// shows the first one's value until it's set.

const props = defineProps<{ resource: Resource, items: Item[] }>()
const { stage, current } = useChanges()

const fields = computed(() => props.resource.fields.filter(f => f.writable && f.kind !== 'text' && f.kind !== 'secret' && !f.detail
  && props.items.every(i => applies(f, i.values))))
const groups = computed(() => sections(fields.value))

function values(f: Field) {
  return props.items.map(i => current(props.resource.key, i, f.key))
}
function differs(f: Field) {
  const [first, ...rest] = values(f)
  return rest.some(v => !sameValue(v, first))
}
function set(f: Field, v: FieldValue) {
  for (const i of props.items)
    stage(props.resource, i, itemTitle(props.resource, i.number, i.values), f.key, v)
}
</script>

<template>
  <div class="space-y-8">
    <p class="text-sm text-muted">
      A change here is staged for all {{ items.length }}: {{ items.map(i => itemTitle(resource, i.number, i.values)).join(', ') }}.
    </p>
    <section v-for="group in groups" :key="group.name" class="space-y-5">
      <h3 v-if="group.name && groups.length > 1" class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        {{ group.name }}
      </h3>
      <div v-for="field in group.fields" :key="field.key">
        <p v-if="differs(field)" class="mb-1 text-xs text-warning">
          Differs between them: setting it makes them all the same.
        </p>
        <FieldControl
          :field="field"
          :value="values(field)[0]"
          :original="items[0]!.values[field.key]"
          @change="v => set(field, v)"
        />
      </div>
    </section>
    <p v-if="!groups.length" class="py-8 text-center text-sm text-muted">
      Nothing here can be changed for all of them at once.
    </p>
  </div>
</template>
