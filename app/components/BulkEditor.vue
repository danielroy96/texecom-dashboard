<script setup lang="ts">
import type { Field, FieldValue, Item, Resource } from '~/utils/types'

const props = defineProps<{ resource: Resource, items: Item[], hidden: Set<number> }>()
const { stage, effective } = useChanges()
const records = computed(() => props.items.map(i => effective(props.resource.key, i)))
// Keep the effective draft at entry. Undo must also preserve edits made before opening.
const initial = records.value
const missingTypes = computed(() => records.value.filter((values) => {
  const choice = outputChoice(props.resource, values)
  return choice?.field.writable && !choice.option
}).length)
const showStored = ref(false)
const editable = computed(() => props.resource.fields.filter(f => f.writable && f.kind !== 'text' && f.kind !== 'secret' && !f.detail
  && records.value.every(v => applies(f, v))))
// Editing a shared field affects all selected ARCs, even if only
// some protocols use it. Keep changes visible after a protocol change.
const inactive = computed(() => new Map(props.resource.key === 'arcs'
  ? editable.value.map(f => [f.key, records.value.filter(v => inactiveBecause(f, v, props.resource.fields)).length] as const)
  : []))
const stored = computed(() => editable.value.filter(f => inactive.value.get(f.key) === records.value.length))
const fields = computed(() => editable.value.filter(f => showStored.value || !stored.value.includes(f)
  || props.items.some((item, i) => !sameValue(item.values[f.key], records.value[i]?.[f.key]))))
const reportRisk = computed(() => sharedReportRisk(props.resource.key, fields.value))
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
  <div class="@container/editor space-y-6">
    <div class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2">
      <UCollapsible
        :default-open="items.length <= 4"
        class="contents"
        :ui="{ content: 'col-span-full row-start-2 motion-reduce:animate-none' }"
      >
        <UButton
          color="neutral" size="sm" variant="outline"
          :label="`Selected (${items.length})`" trailing-icon="i-lucide-chevron-down"
          class="group justify-self-start" :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180' }"
        />
        <template #content>
          <ul class="space-y-1 pt-3 text-sm text-muted">
            <li v-for="item in items" :key="item.number" class="flex flex-wrap items-center gap-x-2 wrap-anywhere">
              {{ itemTitle(resource, item.number, item.values) }}
              <UBadge v-if="hidden.has(item.number)" label="Outside filter" color="warning" variant="subtle" size="sm" />
            </li>
          </ul>
        </template>
      </UCollapsible>
      <UButton label="Undo bulk edit" size="sm" color="neutral" icon="i-lucide-undo-2" variant="outline" :disabled="!changed" @click="undo" />
    </div>
    <UAlert
      v-if="hidden.size"
      color="warning" variant="subtle" icon="i-lucide-list-filter"
      :title="`Changes include ${hidden.size} ${hidden.size === 1 ? 'item' : 'items'} hidden by the current filters.`"
    />
    <UAlert
      v-if="reportRisk" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      title="Check report codes with the ARC" :description="reportRisk"
    />
    <UAlert
      v-if="resource.key === 'keypads' && items.length > 1 && fields.some(f => f.key === 'zone_1')"
      color="warning" variant="subtle" icon="i-lucide-cable"
      title="Check zone mappings individually"
      description="A change to a keypad zone here assigns the same zone number to every selected keypad. Each input needs its own system zone."
    />
    <section v-for="group in sections(fields)" :key="group.name" class="space-y-5">
      <h3 v-if="group.name" class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        {{ group.name }}
      </h3>
      <div v-for="field in group.fields" :key="field.key">
        <p v-if="inactive.get(field.key)" class="mb-1 text-xs text-muted">
          Inactive on {{ inactive.get(field.key) }} of {{ items.length }} ARCs. Editing this setting changes it on all selected ARCs.
        </p>
        <fieldset v-if="field.kind === 'bitmask'">
          <legend class="text-sm font-medium">
            {{ field.label }}
            <UBadge v-if="differs(field)" label="Mixed values" color="neutral" variant="subtle" class="ms-1 align-middle" />
          </legend>
          <p class="mb-2 text-sm text-muted">
            {{ field.help }}
          </p>
          <BitmaskOptions
            :field="field"
            :flag="bit => flag(field, bit)"
            @toggle="(bit, checked) => set(field, i => toggleFlag(records[i]?.[field.key], bit, checked))"
          />
          <UAlert v-if="field.risk" class="mt-2" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="field.risk" />
        </fieldset>
        <FieldControl
          v-else :field="field" :value="records[0]?.[field.key]" :mixed="differs(field)" :original="records[0]?.[field.key]" :times-near="Number(initial[0]?.[field.key])"
          :report-code="isReportList(resource.key)" :shared-risk="reportRisk"
          @change="v => set(field, () => v)"
        />
        <UAlert
          v-if="field.key === 'group' && missingTypes" class="mt-3" color="warning" variant="subtle"
          icon="i-lucide-list-filter" title="Check output types"
          :description="`${missingTypes} of ${items.length} selected outputs have a type outside their group’s list. Choose a valid type before sending.`"
        />
        <USwitch
          v-if="field.key === 'protocol' && stored.length" v-model="showStored" class="mt-4"
          :label="`Show inactive settings (${stored.length})`"
          description="These settings are inactive on every selected ARC. Changes stay visible."
        />
      </div>
    </section>
    <UEmpty v-if="!fields.length" icon="i-lucide-settings" title="No shared editable settings" />
  </div>
</template>
