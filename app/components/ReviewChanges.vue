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
  <USlideover v-model:open="open" title="Review changes" description="Nothing reaches the panel until you send it." :ui="{ content: 'max-w-xl' }">
    <template #body>
      <div v-if="!changes.length" class="py-12 text-center text-muted">
        No changes waiting.
      </div>
      <div v-else class="space-y-4">
        <UAlert
          v-if="writesOff"
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="Changes are turned off on the service"
          description="Sending changes is turned off in the alarm service's settings, so these can be reviewed but not sent yet."
        />
        <div v-for="change in changes" :key="`${change.resource.key}/${change.number}`" class="rounded-lg border border-default">
          <div class="flex items-center justify-between gap-2 border-b border-default px-4 py-2">
            <span class="font-medium text-highlighted">{{ change.title }}</span>
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" label="Undo" @click="discard(change)" />
          </div>
          <dl class="divide-y divide-default">
            <div v-for="(value, key) in change.after" :key="key" class="grid grid-cols-3 gap-2 px-4 py-2 text-sm">
              <dt class="text-muted">
                {{ fieldOf(change.resource.key, String(key))?.label ?? key }}
              </dt>
              <dd class="text-muted line-through">
                {{ formatValue(fieldOf(change.resource.key, String(key))!, change.before[key]) }}
              </dd>
              <dd class="font-medium text-highlighted">
                {{ formatValue(fieldOf(change.resource.key, String(key))!, value) }}
              </dd>
              <p v-if="fieldOf(change.resource.key, String(key))?.risk" class="col-span-3 flex items-start gap-1.5 text-xs text-warning">
                <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-3.5 shrink-0" />
                {{ fieldOf(change.resource.key, String(key))?.risk }}
              </p>
            </div>
          </dl>
          <p v-for="f in failures.filter(r => r.change === change)" :key="f.message" class="border-t border-default px-4 py-2 text-sm text-error">
            {{ f.message }}
          </p>
        </div>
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
        <UButton v-if="changes.length" color="neutral" variant="ghost" label="Discard all" @click="discard()" />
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
</template>
