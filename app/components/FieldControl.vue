<script setup lang="ts">
import type { Field, FieldValue, Values } from '~/utils/types'
import { Time } from '@internationalized/date'

// One setting, as the control that suits its kind. Fields the service can't write (not yet
// checked on the panel, or writes off) show their value read-only, with why. Risky ones say what
// a change could do, and say it again once changed. A changed one says what it was, with an
// undo. One the panel isn't using just now (another setting decides) is dimmed, saying why.

const props = defineProps<{
  field: Field
  mixed?: boolean
  value: FieldValue | undefined
  original: FieldValue | undefined
  /** The value to offer common times around, if it isn't `original` (several items at once). */
  timesNear?: number
  /** The item's values with its staged changes, for settings that depend on another of its own. */
  values?: Values
  /** Mark unconfirmed fields (when the page mixes them with confirmed ones). */
  savedSummary?: boolean
  showStatus?: boolean
  /** Leave the manual reference out (its section heading shows it). */
  hideRef?: boolean
  reportCode?: boolean
  /** The period heading and day selection instructions are shared. */
  scheduleGroup?: boolean
  resourceKey?: string
  /** Shown once above all the report codes in this editor. */
  sharedRisk?: string
}>()
const emit = defineEmits<{ change: [value: FieldValue] }>()

// Put each switch beside its label. Descriptions, warnings and undo
// continue across the full width below, including in a narrow drawer.
const isSwitch = computed(() => props.field.writable && props.field.kind === 'bool' && !props.mixed)
const switchUI = {
  root: 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1',
  wrapper: 'contents',
  label: 'cursor-pointer wrap-anywhere',
  labelWrapper: 'col-start-1 row-start-1',
  description: 'col-span-full',
  container: 'contents',
  help: 'col-span-full mt-1',
}
const changed = computed(() => !sameValue(props.value, props.original))
// The manual's reference, unless it only repeats the label ("Digi options").
const shownRef = computed(() => props.field.ref && !props.hideRef
  && props.field.ref.trim().toLowerCase() !== props.field.label.trim().toLowerCase()
  ? props.field.ref
  : undefined)
const { schema } = usePanel()
const linked = useLinked()

const options = computed(() => props.field.options?.map(o => ({
  label: linked.optionLabel(props.field, o),
  value: o.value,
})) ?? [])
// Two options can start with the same words. Show the full choice even on a narrow screen.
const optionUI = {
  value: 'whitespace-normal text-start wrap-anywhere',
  itemLabel: 'whitespace-normal wrap-anywhere',
}
// Both choices fit on a System config screen. If the stored value
// isn't recognised, retain the select's fallback and recovery path.
const paired = computed(() => props.resourceKey === 'system_config' && !props.mixed && options.value.length === 2
  && options.value.some(o => o.value === props.value))
const longChoices = computed(() => options.value.some(o => o.label.length > 17))
// Long lists (zone types, output types) get a search.
const searchable = computed(() => options.value.length > 8)
// A stored type number can be outside the new output group's list.
// Leave the picker empty until the user selects an applicable option.
const enumPlaceholder = computed(() => {
  if (props.mixed)
    return 'Mixed values'
  if (props.field.when?.field === 'group' && !options.value.some(o => o.value === props.value))
    return `Choose ${fieldLabel(props.field).toLowerCase()}`
  return undefined
})
const zoneInput = computed(() => (props.field.key === 'zone_1' || props.field.key === 'zone_2')
  && props.field.option_names && props.field.kind === 'enum')
const mappedZone = computed(() => zoneInput.value && !props.mixed
  ? props.field.option_names?.[String(props.value)]?.number
  : undefined)
const optionSearch = computed(() => ({
  'placeholder': props.reportCode
    ? 'Code or description'
    : zoneInput.value ? 'Zone number or name' : 'Search',
  'aria-label': `Search ${fieldLabel(props.field)}`,
}))
const localRisk = computed(() => props.field.writable && props.field.risk !== props.sharedRisk
  ? props.field.risk
  : undefined)
const chosenHelp = computed(() => !props.mixed && props.field.kind === 'enum'
  ? props.field.option_help?.[String(props.value)]
  : undefined)

// Whether another setting leaves this one unused just now: one elsewhere (an area's bell times
// while the panel uses global ones), or one of the same item (an area's exit delay unless it
// arms by Timed exit or Deferred).
const unused = computed(() => {
  if (props.field.used_when && props.values) {
    const other = inactiveBecause(props.field, props.values, resourceOf(props.field)?.fields ?? [])
    if (other)
      return { text: `Not used now. ${other.label} is set to “${formatValue(other, props.values[other.key])}”.` }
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
    text: `Not used now. The panel uses “${formatValue(other, now)}” for ${other.label}${other.ref
      ? ` (${other.ref})`
      : ''}.`,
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

// Common times, one click each, for timers. They follow the panel's value, not the edit, so they
// stay put while someone tries them.
const chips = computed(() => commonTimes(props.field, props.timesNear ?? props.original))
const volumeLevels = computed(() => ['volume', 'advisory_volume', 'chime_volume'].includes(props.field.key) && props.field.min === 1 && props.field.max === 8
  ? Array.from({ length: 8 }, (_, i) => ({
      label: String(i + 1),
      value: i + 1,
    }))
  : undefined)
const schedule = computed(() => {
  const v = Number(props.value)
  return props.mixed || formatSchedule(v).startsWith('Invalid')
    ? undefined
    : new Time(Math.floor(v / 100), v % 100)
})
const message = computed(() => twoLineMessage(props.resourceKey, props.field))
const preview = ref(false)
const error = computed(() => {
  if (props.field.unit === 'hhmm' && !props.mixed && !schedule.value)
    return 'Enter a valid 24-hour time'
  if (props.field.kind === 'text' && props.field.writable && typeof props.value === 'string') {
    return message.value
      ? panelTextError(props.value.slice(0, 16), 16, true)
      : panelTextError(props.value, props.field.size)
  }
  return undefined
})
const hint = computed(() => {
  const { kind, writable, min = 0, max, unit, size } = props.field
  if (!writable || message.value)
    return undefined
  if (kind === 'text')
    return `${String(props.value ?? '').length}/${size}`
  if (kind === 'int' && unit !== 'hhmm' && max !== undefined) {
    return min < 0
      ? `${min} to ${max}`
      : `${min}–${max}`
  }
  return undefined
})
</script>

<template>
  <UFormField
    :label="field.label"
    :description="scheduleGroup ? undefined : field.help"
    :help="localRisk"
    :orientation="isSwitch ? 'horizontal' : 'vertical'"
    :ui="isSwitch ? switchUI : { label: 'min-w-0 wrap-anywhere', hint: 'shrink-0 tabular-nums' }"
    :error="error"
    :hint="hint"
  >
    <template v-if="message && field.writable" #hint>
      <UButton
        size="xs" :color="preview ? 'primary' : 'neutral'" :variant="preview ? 'soft' : 'ghost'" class="-my-1" :aria-pressed="preview"
        icon="i-lucide-eye" label="Preview" :aria-label="`Preview ${field.label}`"
        @click="preview = !preview"
      />
    </template>
    <template #label>
      <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
        {{ field.label }}
        <UBadge v-if="savedSummary" color="neutral" variant="subtle" label="On panel" />
        <UBadge v-if="mixed && (volumeLevels || field.unit === 'hhmm')" color="neutral" variant="subtle" label="Mixed values" />
        <UBadge v-if="changed" color="warning" variant="subtle" size="sm" label="Changed" />
        <UTooltip v-if="showStatus && field.status === 'inferred'" text="Where this lives in the panel's memory hasn't been checked yet, so it's read-only">
          <UBadge color="neutral" variant="subtle" size="sm" icon="i-lucide-circle-help" label="Unconfirmed" />
        </UTooltip>
        <UTooltip v-if="showStatus && field.status === 'derived'" text="Placed on this model from Wintex's own tables, but not yet checked on one by changing it at the keypad">
          <UBadge color="neutral" variant="subtle" size="sm" icon="i-lucide-circle-help" label="Not checked on this model" />
        </UTooltip>
        <UTooltip v-if="field.writable && field.risk" :text="field.risk">
          <UBadge color="warning" variant="outline" size="sm" icon="i-lucide-triangle-alert" label="Risky" />
        </UTooltip>
        <UTooltip v-if="shownRef" :text="shownRef.includes('Wintex') ? 'Wintex reference' : 'Manual section or keypad menu reference'">
          <span class="text-xs font-normal text-dimmed">{{ shownRef }}</span>
        </UTooltip>
      </span>
    </template>
    <template v-if="field.help && !scheduleGroup" #description>
      <span>
        <template v-for="(p, i) in helpShown" :key="i">
          <ULink v-if="p.link" :to="settingPlace(p.link.resource, p.link.field).to" class="text-primary underline underline-offset-2">{{ p.text }}</ULink>
          <template v-else>{{ p.text }}</template>
        </template>
      </span>
      <UButton
        v-if="shortHelp"
        variant="link"
        size="xs"
        class="ml-1 p-0 align-baseline"
        :label="showAllHelp ? 'Less' : 'More'"
        :aria-label="`${showAllHelp ? 'Less' : 'More'} about ${field.label}`"
        :aria-expanded="showAllHelp"
        @click="showAllHelp = !showAllHelp"
      />
    </template>

    <p v-if="unused" class="col-span-full mb-2 flex items-start gap-1.5 text-xs leading-relaxed text-muted">
      <UIcon name="i-lucide-info" class="mt-0.5 size-3.5 shrink-0" />
      <span>
        {{ unused.text }}
        <ULink v-if="unused.link" :to="unused.link.to" class="inline-block text-primary underline underline-offset-2">
          {{ unused.link.label }}
        </ULink>
      </span>
    </p>

    <USwitch
      v-if="isSwitch"
      :model-value="value as boolean"
      class="col-start-2 row-start-1"
      @update:model-value="v => emit('change', v)"
    />
    <div v-else-if="!field.writable" class="text-sm text-default">
      <UBadge v-if="field.kind === 'secret'" :color="value ? 'success' : 'neutral'" variant="subtle" :label="formatValue(field, value)" />
      <span v-else-if="message" class="font-mono whitespace-pre-wrap">{{ messageReading(value) }}</span>
      <span v-else>{{ linked.reading(field, value) }}</span>
    </div>
    <KeypadLines
      v-else-if="message" :value="String(value ?? '')" :label="field.label" :preview="preview"
      @change="v => emit('change', v)"
    />
    <UInput
      v-else-if="field.kind === 'text'"
      :model-value="String(value ?? '')"
      :maxlength="field.size"
      class="w-full font-mono"
      @update:model-value="v => emit('change', String(v))"
    />
    <URadioGroup
      v-else-if="paired" :aria-label="fieldLabel(field)"
      :model-value="value as number" :items="options" variant="card" orientation="horizontal"
      :ui="{
        fieldset: longChoices ? 'grid grid-cols-1 gap-1.5 @min-[26rem]/editor:grid-cols-2' : 'grid grid-cols-2 gap-1.5',
        item: 'px-2 py-2 @min-[26rem]/editor:px-3',
        wrapper: 'min-w-0 ms-2 wrap-anywhere',
      }"
      @update:model-value="v => emit('change', v as number)"
    />
    <template v-else-if="field.kind === 'enum'">
      <USelectMenu
        v-if="searchable"
        :model-value="enumPlaceholder ? undefined : value as number" :placeholder="enumPlaceholder"
        :items="options"
        :ui="optionUI"
        value-key="value"
        :search-input="optionSearch"
        class="w-full"
        @update:model-value="(v: unknown) => emit('change', v as number)"
      >
        <template v-if="reportCode" #default>
          <span v-if="mixed" class="text-muted">Mixed values</span>
          <ReportCode v-else :label="formatValue(field, value)" />
        </template>
        <template v-if="reportCode" #item-label="{ item }">
          <ReportCode :label="item.label" />
        </template>
      </USelectMenu>
      <USelect
        v-else
        :model-value="enumPlaceholder ? undefined : value as number" :placeholder="enumPlaceholder"
        :items="options"
        :ui="optionUI"
        class="w-full"
        @update:model-value="v => emit('change', v as number)"
      />
    </template>
    <UInputTime
      v-else-if="field.unit === 'hhmm'" :model-value="schedule" :hour-cycle="24" granularity="minute" locale="en-GB"
      :aria-label="fieldLabel(field)" @update:model-value="v => v && 'hour' in v && emit('change', v.hour * 100 + v.minute)"
    />
    <URadioGroup
      v-else-if="volumeLevels"
      :aria-label="fieldLabel(field)" :model-value="mixed ? undefined : value as number"
      :items="volumeLevels" variant="table" orientation="horizontal" indicator="hidden"
      class="max-w-sm" :ui="{ item: 'flex-1 justify-center px-0 py-2 tabular-nums' }"
      @update:model-value="v => emit('change', Number(v))"
    />
    <div v-else-if="field.kind === 'int'" class="@container/timer">
      <div class="flex flex-col items-start gap-2 @min-[28rem]/timer:flex-row @min-[28rem]/timer:items-center">
        <UFieldGroup>
          <!-- A blank input cancels the edit. Zero must be entered explicitly.
               The service omits a zero minimum, including on panel timers. -->
          <UInputNumber
            disable-wheel-change
            :model-value="mixed ? undefined : value as number" :placeholder="mixed ? 'Mixed values' : undefined"
            :min="field.min ?? 0"
            :max="field.max"
            class="w-36"
            @update:model-value="v => v != null && emit('change', v)"
          />
          <UBadge
            v-if="field.unit" color="neutral" variant="outline" size="lg" :label="field.unit"
            :class="{ 'w-10 shrink-0 justify-center px-1.5': chips.length }"
          />
        </UFieldGroup>
        <div v-if="chips.length" class="grid max-w-full auto-cols-fr grid-flow-col gap-1" role="group" :aria-label="`Common values for ${field.label}`">
          <UButton
            v-for="c in chips"
            :key="c"
            size="sm"
            :color="!mixed && value === c ? 'primary' : 'neutral'"
            :variant="!mixed && value === c ? 'soft' : 'outline'"
            :aria-pressed="!mixed && value === c"
            class="min-w-8 justify-center px-1 tabular-nums"
            @click="emit('change', c)"
          >
            <span>{{ c }}<span class="sr-only @min-[36rem]/timer:not-sr-only">{{ ` ${field.unit}` }}</span></span>
          </UButton>
        </div>
      </div>
    </div>
    <USelect v-else-if="field.kind === 'bool' && mixed" placeholder="Mixed values" :items="['Yes', 'No']" @update:model-value="v => emit('change', v === 'Yes')" />
    <TimerDays
      v-else-if="scheduleGroup && field.kind === 'bitmask'"
      :field="field" :value="value" @change="v => emit('change', v)"
    />
    <BitmaskOptions
      v-else-if="field.kind === 'bitmask'"
      :area-options="resourceKey === 'area_options'"
      :field="field"
      :value="value"
      @change="v => emit('change', v)"
    />
    <ULink v-if="field.key === 'attributes_2'" to="/tests" class="text-sm text-primary">
      View area soak tests
    </ULink>
    <div v-if="mappedZone" class="mt-2 space-y-2">
      <UAlert
        v-if="changed || !values" color="warning" variant="subtle" icon="i-lucide-cable"
        title="Check the zone wiring"
        :description="`Only one input can use zone ${mappedZone}. Check its programming after remapping.`"
      />
      <ULink :to="zoneSettings(mappedZone)" class="inline-flex items-center gap-1 text-sm text-primary">
        View zone {{ mappedZone }} settings
        <UIcon name="i-lucide-arrow-right" />
      </ULink>
    </div>
    <p v-if="chosenHelp" class="mt-1.5 text-xs text-muted">
      {{ chosenHelp }}
    </p>
    <p v-if="changed && field.writable" class="col-span-full mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <span v-if="message" class="inline-flex items-center gap-2">Was <span class="font-mono whitespace-pre-wrap">{{ messageReading(original) }}</span></span>
      <template v-else>
        Was {{ linked.reading(field, original) }}.
      </template>
      <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" label="Undo" @click="emit('change', original as FieldValue)" />
    </p>
    <template v-if="localRisk" #help>
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :description="localRisk"
        :ui="{ root: 'gap-2 p-3', icon: 'size-4', description: 'text-xs leading-relaxed' }"
      />
    </template>
  </UFormField>
</template>
