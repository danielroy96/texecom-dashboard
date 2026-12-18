<script setup lang="ts">
import type { Field, FieldValue, Values } from '~/utils/types'

// One setting, as the control that suits its kind. Fields the service can't write (not yet
// checked on the panel, or writes off) show their value read-only, with why. Risky ones say what
// a change could do, and say it again once changed. A changed one says what it was, with an
// undo. One the panel isn't using just now (another setting decides) is dimmed, saying why.

const props = defineProps<{
  field: Field
  value: FieldValue | undefined
  original: FieldValue | undefined
  /** The item's values with its staged changes, for settings that depend on another of its own. */
  values?: Values
  /** Mark unconfirmed fields (when the page mixes them with confirmed ones). */
  showStatus?: boolean
  /** Leave the manual reference out (its section heading shows it). */
  hideRef?: boolean
}>()
const emit = defineEmits<{ change: [value: FieldValue] }>()

const changed = computed(() => !sameValue(props.value, props.original))
// The manual's reference, unless it only repeats the label ("Digi options").
const shownRef = computed(() => props.field.ref && !props.hideRef
  && props.field.ref.trim().toLowerCase() !== props.field.label.trim().toLowerCase()
  ? props.field.ref
  : undefined)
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
// Long lists (zone types, output types) get a search.
const searchable = computed(() => options.value.length > 8)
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

// Whether another setting leaves this one unused just now: one elsewhere (an area's bell times
// while the panel uses global ones), or one of the same item (an area's exit delay unless it
// arms by Timed exit or Deferred).
const unused = computed(() => {
  const w = props.field.used_when
  if (w && props.values) {
    const now = props.values[w.field]
    if (now !== undefined && !w.in.some(v => sameValue(v, now))) {
      const other = resourceOf(props.field)?.fields.find(f => f.key === w.field)
      if (other)
        return { text: `Not used now: ${other.label} is ${formatValue(other, now)}.` }
    }
  }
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
  const place = settingPlace(res, other)
  return {
    text: `Not used now: ${other.label}${other.ref
      ? ` (${other.ref})`
      : ''} is ${formatValue(other, now)}.`,
    link: { label: `Go to ${other.label}`, to: place.to },
  }
})
function resourceOf(f: Field) {
  return schema.value?.resources.find(r => r.fields.includes(f))
}

// Help, with the settings it names by keypad number linked. Long help shows its first sentence,
// with More for the rest.
const showAllHelp = ref(false)
const shortHelp = computed(() => {
  const h = props.field.help ?? ''
  const cut = h.search(/\.\s/) // the end of the first sentence
  return h.length > 160 && cut > 0 && cut < h.length - 2
    ? h.slice(0, cut + 1)
    : null
})
const helpShown = computed(() => helpParts(shortHelp.value && !showAllHelp.value
  ? shortHelp.value
  : props.field.help ?? '', schema.value?.resources ?? []))

// Common times, one click each, for timers.
const CHIPS: Record<string, number[]> = {
  s: [10, 20, 30, 45, 60, 120],
  min: [1, 2, 3, 5, 10, 15, 20],
}
const chips = computed(() => (CHIPS[props.field.unit ?? ''] ?? [])
  .filter(v => (props.field.min ?? 0) <= v && v <= (props.field.max ?? Infinity)))
const bitmaskValue = computed(() => ((props.value as number[] | undefined) ?? []).map(String))
const textLength = computed(() => String(props.value ?? '').length)
</script>

<template>
  <UFormField
    :label="field.label"
    :class="unused ? 'opacity-70' : ''"
    :hint="field.kind === 'text' && field.writable ? `${textLength}/${field.size}` : undefined"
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
        <UTooltip v-if="shownRef" text="Its name and number in the installation manual and the keypad's programming menu">
          <span class="text-xs font-normal text-dimmed">{{ shownRef }}</span>
        </UTooltip>
      </span>
    </template>
    <template v-if="field.help" #description>
      <span>
        <template v-for="(p, i) in helpShown" :key="i">
          <ULink v-if="p.link" :to="settingPlace(p.link.resource, p.link.field).to" class="text-primary underline-offset-2 hover:underline">{{ p.text }}</ULink>
          <template v-else>{{ p.text }}</template>
        </template>
      </span>
      <UButton
        v-if="shortHelp"
        variant="link"
        size="xs"
        class="ml-1 p-0 align-baseline"
        :label="showAllHelp ? 'Less' : 'More'"
        @click="showAllHelp = !showAllHelp"
      />
    </template>

    <p v-if="unused" class="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <UIcon name="i-lucide-info" class="size-3.5 shrink-0" />
      {{ unused.text }}
      <ULink v-if="unused.link" :to="unused.link.to" class="text-primary">
        {{ unused.link.label }}
      </ULink>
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
    <template v-else-if="field.kind === 'enum'">
      <USelectMenu
        v-if="searchable"
        :model-value="value as number"
        :items="options"
        value-key="value"
        :search-input="{ placeholder: 'Search' }"
        class="w-full"
        @update:model-value="(v: unknown) => emit('change', v as number)"
      />
      <USelect
        v-else
        :model-value="value as number"
        :items="options"
        class="w-full"
        @update:model-value="v => emit('change', v as number)"
      />
    </template>
    <div v-else-if="field.kind === 'int'" class="flex flex-wrap items-center gap-2">
      <UFieldGroup>
        <UInputNumber
          :model-value="value as number"
          :min="field.min"
          :max="field.max"
          class="w-36"
          @update:model-value="v => emit('change', v ?? 0)"
        />
        <UBadge v-if="field.unit" color="neutral" variant="outline" size="lg" :label="field.unit" />
      </UFieldGroup>
      <div v-if="chips.length" class="flex flex-wrap gap-1" role="group" :aria-label="`Common values for ${field.label}`">
        <UButton
          v-for="c in chips"
          :key="c"
          size="xs"
          :color="value === c ? 'primary' : 'neutral'"
          :variant="value === c ? 'soft' : 'outline'"
          :label="`${c} ${field.unit}`"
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
    <p v-if="changed && field.writable" class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      Was {{ formatValue(field, original) }}.
      <UButton size="xs" color="neutral" variant="link" icon="i-lucide-undo-2" label="Undo" class="p-0" @click="emit('change', original as FieldValue)" />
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
