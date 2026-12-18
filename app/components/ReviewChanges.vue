<script setup lang="ts">
import type { SendResult } from '~/composables/useChanges'

// Every staged change, before and after, then one button to send them all to the panel.

const open = defineModel<boolean>('open', { default: false })
const { changes, discard, send, risky } = useChanges()
const { info } = usePanel()
const toast = useToast()
const sending = ref(false)
const failures = ref<SendResult[]>([])
// Risky settings (engineer access, tampers, remote arming...) need a tick before sending.
const riskAccepted = ref(false)
watch(risky, (r) => {
  if (!r)
    riskAccepted.value = false
})

const writesOff = computed(() => info.value && !info.value.writes)

function fieldOf(resourceKey: string, key: string) {
  return changes.value.find(c => c.resource.key === resourceKey)?.resource.fields.find(f => f.key === key)
}

const keyOf = (c: { resource: { key: string }, number: number }) => `${c.resource.key}/${c.number}`

/** The changes as before-and-after boxes, each with a link to where its setting is edited. */
const groups = computed(() => changes.value.map((c) => {
  const keys = Object.keys(c.after)
  const first = c.resource.fields.find(f => f.key === keys[0])
  return {
    key: keyOf(c),
    title: c.title,
    to: first
      ? settingPlace(c.resource, first).to
      : undefined,
    rows: keys.map((k) => {
      const f = fieldOf(c.resource.key, k)
      return {
        label: f?.label ?? k,
        ref: f?.ref,
        before: f
          ? formatValue(f, c.before[k])
          : String(c.before[k]),
        after: f
          ? formatValue(f, c.after[k])
          : String(c.after[k]),
        risk: f?.risk,
      }
    }),
  }
}))
const changeOf = (key: string) => changes.value.find(c => keyOf(c) === key)

const confirmDiscard = ref(false)
function discardAll() {
  confirmDiscard.value = false
  discard()
}

async function sendAll() {
  sending.value = true
  const results = await send(riskAccepted.value)
  sending.value = false
  failures.value = results.filter(r => !r.ok)
  const saved = results.length - failures.value.length
  if (saved) {
    toast.add({
      title: saved === 1
        ? '1 item saved to the panel'
        : `${saved} items saved to the panel`,
      color: 'success',
      icon: 'i-lucide-check',
    })
  }
  if (!failures.value.length) {
    open.value = false
    riskAccepted.value = false
  }
}
</script>

<template>
  <USlideover v-model:open="open" title="Review changes" description="Nothing reaches the panel until you send it." :ui="{ content: 'sm:max-w-xl' }">
    <template #body>
      <UEmpty v-if="!changes.length" icon="i-lucide-check-check" title="No changes waiting" variant="naked" />
      <div v-else class="space-y-4">
        <UAlert
          v-if="writesOff"
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="Changes are turned off on the service"
          description="Sending changes is turned off in the alarm service's settings, so these can be reviewed but not sent yet."
        />
        <DiffList :groups="groups" before-label="On the panel" after-label="After sending">
          <template #actions="{ group }">
            <UButton v-if="group.to" :to="group.to" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" label="Edit" @click="open = false" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" label="Undo" @click="changeOf(group.key) && discard(changeOf(group.key)!)" />
          </template>
          <template #footer="{ group }">
            <p v-for="f in failures.filter(r => keyOf(r.change) === group.key)" :key="f.message" class="border-t border-default px-4 py-2 text-sm text-error">
              {{ f.message }}
            </p>
          </template>
        </DiffList>
        <UAlert v-if="risky && !writesOff" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Some of these are risky settings">
          <template #description>
            <p>They were kept out of reach until now. Each says above what a change could do.</p>
            <UCheckbox v-model="riskAccepted" class="mt-2" label="I understand, send them anyway" />
          </template>
        </UAlert>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <UButton v-if="changes.length" color="neutral" variant="ghost" label="Discard all" @click="confirmDiscard = true" />
        <span v-else />
        <UButton
          v-if="changes.length && !writesOff"
          icon="i-lucide-send"
          label="Send to panel"
          :loading="sending"
          :disabled="risky && !riskAccepted"
          @click="sendAll"
        />
      </div>
    </template>
  </USlideover>

  <UModal v-model:open="confirmDiscard" title="Discard every change?" :description="`${changes.length} ${changes.length === 1 ? 'item' : 'items'} waiting. Nothing has been sent, so the panel keeps what it has.`">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Keep them" @click="confirmDiscard = false" />
        <UButton color="error" variant="soft" icon="i-lucide-trash-2" label="Discard all" @click="discardAll" />
      </div>
    </template>
  </UModal>
</template>
