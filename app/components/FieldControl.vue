<script setup lang="ts">
import type { Field, FieldValue } from '~/utils/types'

// One setting, as the control that suits its kind. Fields the service can't write (not yet
// checked on the panel, or writes off) show their value read-only, with why. Risky ones say what
// a change could do, and say it again once changed.

const props = defineProps<{
  field: Field
  value: FieldValue | undefined
  original: FieldValue | undefined
  /** Mark unconfirmed fields (when the page mixes them with confirmed ones). */
  showStatus?: boolean
}>()
const emit = defineEmits<{ change: [value: FieldValue] }>()

const changed = computed(() => !sameValue(props.value, props.original))
const { schema } = usePanel()
const linked = useLinked()

// An option's label with the name the panel gives it elsewhere: "A · Downstairs".
function optionLabel(o: { value: number, label: string }) {
  const link = props.field.option_names?.[String(o.value)]
  const name = link
    ? linked.value(link)
    : undefined
  return typeof name === 'string' && name.trim()
    ? `${o.label} · ${name.trim()}`
    : o.label
}
const options = computed(() => props.field.options?.map(o => ({
  label: optionLabel(o),
  value: o.value,
})) ?? [])
// UCheckboxGroup works in strings; the gateway in numbers.
const bitmaskItems = computed(() => props.field.options?.map(o => ({
  label: optionLabel(o),
  value: String(o.value),
  description: props.field.option_help?.[String(o.value)],
})) ?? [])
// What the chosen option does, for a list of choices.
const chosenHelp = computed(() => props.field.kind === 'enum'
  ? props.field.option_help?.[String(props.value)]
  : undefined)

// Whether a setting elsewhere leaves this one unused just now (an area's bell times while the
// panel uses global ones), and where that setting is.
const unused = computed(() => {
  const u = props.field.used_if
  if (!u)
    return null
  const now = linked.value(u)
  if (now === undefined || sameValue(now, u.equals))
    return null
  const res = schema.value?.resources.find(r => r.key === u.resource)
  const other = res?.fields.find(f => f.key === u.field)
  if (!res || !other)
    return null
  return `Not used now: ${other.label}${other.ref
    ? ` (${other.ref})`
    : ''}, in ${res.label}, is ${formatValue(other, now)}.`
})

// Long help shows its first sentence, with More for the rest.
const showAllHelp = ref(false)
const shortHelp = computed(() => {
  const h = props.field.help ?? ''
  const cut = h.search(/\.\s/) // the end of the first sentence
  return h.length > 160 && cut > 0 && cut < h.length - 2
    ? h.slice(0, cut + 1)
    : null
})

// Common times, one click each, for timers.
const CHIPS: Record<string, number[]> = {
  s: [10, 20, 30, 45, 60, 120],
  min: [1, 2, 3, 5, 10, 15, 20],
}
const chips = computed(() => (CHIPS[props.field.unit ?? ''] ?? [])
  .filter(v => (props.field.min ?? 0) <= v && v <= (props.field.max ?? Infinity)))
const bitmaskValue = computed(() => ((props.value as number[] | undefined) ?? []).map(String))
</script>

<template>
  <UFormField
    :label="field.label"
    :hint="field.kind === 'text' && field.writable ? `${field.size} characters` : undefined"
  >
    <template #label>
      <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
        {{ field.label }}
        <UBadge v-if="changed" color="warning" variant="subtle" size="sm" label="Changed" />
        <UTooltip v-if="showStatus && field.status === 'inferred'" text="Where this lives in the panel's memory hasn't been checked yet, so it's read-only">
          <UBadge color="neutral" variant="subtle" size="sm" icon="i-lucide-flask-conical" label="Unconfirmed" />
        </UTooltip>
        <UTooltip v-if="showStatus && field.status === 'derived'" text="Placed on this model from Wintex's own tables, but not yet checked on one by changing it at the keypad">
          <UBadge color="neutral" variant="subtle" size="sm" icon="i-lucide-flask-conical" label="Not checked on this model" />
        </UTooltip>
        <UTooltip v-if="field.writable && field.risk" :text="field.risk">
          <UBadge color="warning" variant="outline" size="sm" icon="i-lucide-triangle-alert" label="Risky" />
        </UTooltip>
        <UTooltip v-if="field.ref" text="Its name and number in the installation manual and the keypad's programming menu">
          <span class="text-xs font-normal text-dimmed">{{ field.ref }}</span>
        </UTooltip>
      </span>
    </template>
    <template v-if="field.help" #description>
      <span>{{ shortHelp && !showAllHelp ? shortHelp : field.help }}</span>
      <UButton
        v-if="shortHelp"
        variant="link"
        size="xs"
        class="ml-1 p-0 align-baseline"
        :label="showAllHelp ? 'Less' : 'More'"
        @click="showAllHelp = !showAllHelp"
      />
    </template>

    <p v-if="unused" class="mb-2 flex items-center gap-1.5 text-xs text-muted">
      <UIcon name="i-lucide-info" class="size-3.5 shrink-0" />
      {{ unused }}
    </p>

    <div v-if="!field.writable" class="text-sm text-default">
      <UBadge v-if="field.kind === 'secret'" :color="value ? 'success' : 'neutral'" variant="subtle" :label="formatValue(field, value)" />
      <span v-else>{{ formatValue(field, value) }}</span>
    </div>
    <UInput
      v-else-if="field.kind === 'text'"
      :model-value="String(value ?? '')"
      :maxlength="field.size"
      class="w-full font-mono"
      @update:model-value="v => emit('change', String(v))"
    />
    <USelect
      v-else-if="field.kind === 'enum'"
      :model-value="value as number"
      :items="options"
      class="w-full"
      @update:model-value="v => emit('change', v as number)"
    />
    <div v-else-if="field.kind === 'int'" class="flex flex-wrap items-center gap-2">
      <UInputNumber
        :model-value="value as number"
        :min="field.min"
        :max="field.max"
        class="w-40"
        @update:model-value="v => emit('change', v ?? 0)"
      />
      <span v-if="field.unit" class="text-sm text-muted">{{ field.unit }}</span>
      <div v-if="chips.length" class="flex flex-wrap gap-1">
        <UButton
          v-for="c in chips"
          :key="c"
          size="xs"
          :color="value === c ? 'primary' : 'neutral'"
          :variant="value === c ? 'soft' : 'ghost'"
          :label="String(c)"
          :aria-label="`${c} ${field.unit}`"
          @click="emit('change', c)"
        />
      </div>
    </div>
    <USwitch
      v-else-if="field.kind === 'bool'"
      :model-value="value as boolean"
      @update:model-value="v => emit('change', v)"
    />
    <UCheckboxGroup
      v-else-if="field.kind === 'bitmask'"
      :model-value="bitmaskValue"
      :items="bitmaskItems"
      orientation="horizontal"
      @update:model-value="v => emit('change', (v as string[]).map(Number))"
    />
    <p v-if="chosenHelp" class="mt-1.5 text-xs text-muted">
      {{ chosenHelp }}
    </p>
    <UAlert
      v-if="changed && field.writable && field.risk"
      class="mt-2"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :description="field.risk"
    />
  </UFormField>
</template>
