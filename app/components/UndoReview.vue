<script setup lang="ts">
import type { DiffGroup } from './DiffList.vue'

const props = defineProps<{
  changes: DiffGroup[]
  description: string
  restore: boolean
  busy: boolean
}>()
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open', { required: true })
const live = useLivePanel()
const { info } = usePanel()
const groups = computed(() => undoGroups(props.changes))
const risky = computed(() => groups.value.some(g => g.rows.some(r => r.risk)))
const accepted = ref(false)
watch([open, groups], () => {
  accepted.value = false
}, { flush: 'sync' })

const ready = computed(() => live.value && info.value?.writes && !props.busy && groups.value.length
  && (!risky.value || accepted.value))
</script>

<template>
  <UModal
    v-model:open="open" :dismissible="!busy" :close="!busy"
    :title="restore ? 'Undo this restore?' : 'Undo this change?'" :description="description"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div tabindex="0" role="region" aria-label="Undo details" class="jump-target space-y-4">
        <p class="text-sm">
          All areas must be disarmed. Undo checks that the panel still holds the written values.
          <template v-if="changes.length > 1">
            Changes are undone newest first. Undo stops at the first conflict.
          </template>
        </p>
        <ChangeRisks
          v-model="accepted" :groups="groups" :disabled="busy"
          label="I understand the effects of putting these settings back"
        />
        <ComparisonList :groups="groups" label="Changes to undo" before-label="Written" after-label="Put back" />
      </div>
    </template>
    <template #footer>
      <div class="w-full space-y-2">
        <p v-if="!live" role="status" class="text-sm text-muted">
          Waiting for a live connection to the panel.
        </p>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :disabled="busy" @click="open = false" />
          <UButton
            icon="i-lucide-undo-2" :label="changes.length > 1 ? `Undo ${changes.length} changes` : 'Undo change'"
            :loading="busy" :disabled="!ready" @click="ready && emit('confirm')"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
