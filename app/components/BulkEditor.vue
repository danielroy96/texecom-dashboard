<script setup lang="ts">
import type { Field, FieldValue, Item, Resource } from '~/utils/types'

const props = defineProps<{ resource: Resource, items: Item[], hidden: number }>()
const { stage, effective } = useChanges()
const records = computed(() => props.items.map(i => effective(props.resource.key, i)))
// Keep the effective draft at entry. Undo must also preserve edits made before opening.
const initial = records.value
const fields = computed(() => props.resource.fields.filter(f => f.writable && f.kind !== 'text' && f.kind !== 'secret' && !f.detail
  && records.value.every(v => applies(f, v))))
const changed = computed(() => initial.some((v, i) => props.resource.fields.some(f => !sameValue(v[f.key], records.value[i]?.[f.key]))))
function differs(f: Field) {
  return records.value.some(v => !sameValue(v[f.key], records.value[0]?.[f.key]))
}
function flag(f: Field, bit: number) {
  const states = records.value.map((v) => {
    const bits = v[f.key]
    return Array.isArray(bits) && bits.includes(bit)
  })
  return states.every(Boolean)
    ? true
    : states.some(Boolean)
      ? 'indeterminate'
      : false
}
function set(f: Field, value: (i: number) => FieldValue) {
  const next = props.items.map((_, i) => value(i))
  props.items.forEach((item, i) => {
    if (!sameValue(records.value[i]?.[f.key], next[i]))
      stage(props.resource, item, itemTitle(props.resource, item.number, item.values), f.key, next[i]!)
  })
}
function undo() {
  for (const f of props.resource.fields) {
    if (f.writable)
      set(f, i => initial[i]![f.key]!)
  }
}
</script>

<template>
  <div class="space-y-6">
    <p class="text-sm text-muted">
      Editing {{ items.length }} items together. {{ items.map(i => itemTitle(resource, i.number, i.values)).join(', ') }}
    </p>
    <UAlert v-if="hidden" color="warning" :title="`${hidden} selected outside the current filters`" />
    <UButton v-if="changed" label="Undo bulk edit" icon="i-lucide-undo-2" variant="outline" @click="undo" />
    <section v-for="group in sections(fields)" :key="group.name" class="space-y-5">
      <h3 class="font-semibold">
        {{ group.name }}
      </h3>
      <div v-for="field in group.fields" :key="field.key">
        <fieldset v-if="field.kind === 'bitmask'">
          <legend class="text-sm font-semibold">
            {{ field.label }}
          </legend>
          <p class="mb-2 text-sm text-muted">
            {{ field.help }}
          </p>
          <div class="space-y-2">
            <UCheckbox
              v-for="o in field.options" :key="o.value" :model-value="flag(field, o.value)" :label="o.label" :description="field.option_help?.[o.value]"
              @update:model-value="v => set(field, i => toggleFlag(records[i]?.[field.key], o.value, v === true))"
            />
          </div>
          <p v-if="field.risk" class="text-sm text-warning">
            {{ field.risk }}
          </p>
        </fieldset>
        <FieldControl
          v-else :field="field" :value="records[0]?.[field.key]" :mixed="differs(field)" :original="records[0]?.[field.key]"
          @change="v => set(field, () => v)"
        />
      </div>
    </section>
    <UEmpty v-if="!fields.length" title="No shared editable settings" />
  </div>
</template>
