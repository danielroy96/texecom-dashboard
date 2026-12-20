<script setup lang="ts">
import type { Screen } from '~/utils/types'

// Show a message on the keypad, as Wintex's "send messages to the panel" does (gateway.keypad):
// two lines of 16 characters, previewed on the same LCD as the keypad above. Only plain ASCII,
// since that's all the keypad's font is known to have. From the firmware: the keypads show it in
// place of the banner and time while disarmed or fully armed, until someone enters a code at a keypad
// or it's cleared from here.

const { api } = useApi()
const toast = useToast()

const open = ref(false)
const line1 = ref('')
const line2 = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

// Show unsupported input for correction. Never send a silently altered message.
function lineError(line: string) {
  const index = line.search(/[^\x20-\x7E]/u)
  return index < 0
    ? undefined
    : `Character ${index + 1} can’t be displayed.`
}
const invalidMessage = computed(() => !(line1.value + line2.value).trim() || !!lineError(line1.value) || !!lineError(line2.value))
const preview = (line: string) => line.replace(/[^\x20-\x7E]/gu, '?')
const clearing = ref(false)

const live = useLivePanel()
async function send(clear = false) {
  if (busy.value || !live.value)
    return
  if (invalidMessage.value && !clear)
    return
  busy.value = true
  clearing.value = clear
  error.value = null
  try {
    const res = await api<{ screen: Screen | null }>('keypad/message', {
      method: 'POST',
      body: clear
        ? { clear: true }
        : { text: `${line1.value}\n${line2.value}` },
    })
    const shown = res.screen?.lines.map(l => l.trim()).filter(Boolean).join(' / ')
    toast.add({
      title: clear ? 'Message cleared' : 'Message sent',
      description: shown
        ? `The app's keypad now shows: ${shown}`
        : undefined,
      color: 'success',
      icon: 'i-lucide-message-square',
    })
    open.value = false
  }
  catch (err) {
    error.value = explainError(err, {
      refused: 'The panel refused it.',
      not_unset: 'Messages only go to the keypad while the alarm is disarmed.',
    })
  }
  finally {
    busy.value = false
    clearing.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open" title="Keypad message" :dismissible="!busy" :close="!busy"
    description="The message stays until someone enters a code or you clear it."
    :ui="{ content: 'short:max-w-xl' }"
  >
    <UTooltip text="Show a message on the keypad">
      <UButton
        color="neutral" variant="ghost" size="sm" icon="i-lucide-message-square"
        aria-label="Show a message" class="@max-md/keypad:px-1.5" :ui="{ label: 'hidden @md/keypad:inline' }"
        label="Message" @click="error = null"
      />
    </UTooltip>
    <template #body>
      <form id="keypad-message" class="grid gap-4 short:gap-3 short:min-[32rem]:grid-cols-2" @submit.prevent="send()">
        <div class="space-y-2 short:min-[32rem]:self-center">
          <div class="mx-auto aspect-[4/1] w-full max-w-xs">
            <KeypadLcd :lines="[preview(line1), preview(line2)]" />
          </div>
          <p class="text-center text-xs text-muted">
            Use plain letters, numbers and punctuation.
          </p>
        </div>
        <div class="space-y-4 short:space-y-2">
          <UFormField label="Line 1" :hint="`${line1.length}/16`" :error="lineError(line1)">
            <UInput v-model="line1" maxlength="16" autofocus class="w-full" :ui="{ base: 'font-mono' }" />
          </UFormField>
          <UFormField label="Line 2" :hint="`${line2.length}/16`" :error="lineError(line2)">
            <UInput v-model="line2" maxlength="16" class="w-full" :ui="{ base: 'font-mono' }" />
          </UFormField>
        </div>
        <UAlert v-if="!live" class="col-span-full" color="warning" variant="subtle" icon="i-lucide-unplug" title="Wait for live panel status to show or clear a message." />
        <UAlert v-else-if="error" class="col-span-full" color="error" variant="subtle" icon="i-lucide-circle-x" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center gap-2">
        <UButton color="neutral" variant="outline" icon="i-lucide-eraser" label="Clear" aria-label="Clear message from keypad" :loading="busy && clearing" :disabled="!live || busy" @click="send(true)" />
        <UButton color="neutral" class="ms-auto" variant="ghost" label="Cancel" :disabled="busy" @click="open = false" />
        <UButton type="submit" form="keypad-message" icon="i-lucide-send" label="Show" aria-label="Show message on keypad" :loading="busy && !clearing" :disabled="!live || invalidMessage || busy" />
      </div>
    </template>
  </UModal>
</template>
