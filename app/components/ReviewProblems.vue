<script setup lang="ts">
import type { reviewIssue } from '~/composables/useChanges'
import type { Field } from '~/utils/types'

const props = defineProps<{ issue: NonNullable<ReturnType<typeof reviewIssue>> }>()
const emit = defineEmits<{ edit: [] }>()
const { discardField, resolveConflict } = useChanges()
const change = computed(() => props.issue.change)
const holiday = computed(() => wholeHoliday(change.value))
function label(field: Field) {
  return holiday.value
    ? 'Holiday date'
    : fieldLabel(field)
}
function editLink(field: Field) {
  return settingPlace(change.value.resource, field, change.value.number).to
}
</script>

<template>
  <div class="space-y-3 border-t border-default bg-elevated/30 px-3 py-3 text-sm wrap-anywhere sm:px-4">
    <div v-for="field in issue.fields" :key="field.key" class="space-y-2">
      <div class="flex flex-wrap items-center gap-1.5">
        <UIcon :name="onPanel(change, field.key) ? 'i-lucide-check' : 'i-lucide-git-compare'" class="shrink-0 text-primary" />
        <span class="font-semibold text-highlighted">{{ label(field) }}</span>
      </div>
      <template v-if="onPanel(change, field.key)">
        <p>The panel already has your value. Nothing needs sending for this setting.</p>
        <UButton
          color="neutral" variant="outline" icon="i-lucide-check" label="Remove from review"
          @click="resolveConflict(change, field.key, false)"
        />
      </template>
      <template v-else>
        <p>The panel value changed while you were editing.</p>
        <dl class="flex flex-wrap items-baseline gap-x-2">
          <dt class="text-muted">
            Now on panel
          </dt>
          <dd class="font-semibold whitespace-pre-wrap text-highlighted">
            {{ holiday && change.observed ? holidayReading(change.observed).label : reviewValue(change.resource.key, field, change.observed?.[field.key]) }}
          </dd>
        </dl>
        <div class="flex flex-wrap gap-2">
          <UButton
            icon="i-lucide-server" label="Use panel value" color="neutral" variant="outline" class="max-sm:flex-1 max-sm:justify-center"
            @click="resolveConflict(change, field.key, false)"
          />
          <UButton
            icon="i-lucide-git-compare" label="Keep my change" variant="outline" class="max-sm:flex-1 max-sm:justify-center"
            @click="resolveConflict(change, field.key, true)"
          />
        </div>
        <p class="text-xs text-muted">
          If you keep your change, you can compare it with the current panel value before sending.
        </p>
      </template>
    </div>
    <UAlert
      v-for="{ field, error } in issue.invalid" :key="field.key" color="error" variant="subtle" icon="i-lucide-type"
      :title="fieldLabel(field)" :description="error"
    >
      <template #actions>
        <UButton
          :to="editLink(field)" :aria-label="`Correct ${fieldLabel(field)}`" label="Correct text"
          icon="i-lucide-pencil" color="neutral" variant="outline" size="sm" @click="emit('edit')"
        />
      </template>
    </UAlert>
    <div v-for="key in issue.inactive" :key="key" class="flex flex-wrap items-center justify-between gap-2">
      <span>{{ change.resource.fields.find(f => f.key === key)?.label }} no longer applies.</span>
      <UButton icon="i-lucide-undo-2" label="Discard this field" size="sm" variant="outline" @click="discardField(change, key)" />
    </div>
    <UAlert
      v-if="issue.missing" color="warning" variant="subtle" icon="i-lucide-list-filter"
      title="Choose an output type" description="The stored type number isn’t valid in this group."
    >
      <template #actions>
        <UButton
          :to="editLink(issue.missing)" :label="`Choose ${fieldLabel(issue.missing).toLowerCase()}`"
          icon="i-lucide-pencil" color="neutral" variant="outline" size="sm" @click="emit('edit')"
        />
      </template>
    </UAlert>
  </div>
</template>
