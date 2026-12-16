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
const options = computed(() => props.field.options?.map(o => ({ label: o.label, value: o.value })) ?? [])
// UCheckboxGroup works in strings; the gateway in numbers.
const bitmaskItems = computed(() => props.field.options?.map(o => ({
  label: o.label,
  value: String(o.value),
})) ?? [])
const bitmaskValue = computed(() => ((props.value as number[] | undefined) ?? []).map(String))
</script>

<template>
  <UFormField
    :label="field.label"
    :description="field.help"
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
    <div v-else-if="field.kind === 'int'" class="flex items-center gap-2">
      <UInputNumber
        :model-value="value as number"
        :min="field.min"
        :max="field.max"
        class="w-40"
        @update:model-value="v => emit('change', v ?? 0)"
      />
      <span v-if="field.unit" class="text-sm text-muted">{{ field.unit }}</span>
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
