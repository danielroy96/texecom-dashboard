<script setup lang="ts">
import { messageLines, messageReading, messageValue, panelTextError, pastedMessage, previewLine } from '~/utils/panelText'

// A System text message is one field in the panel. Keep each line
// independent while editing, including spaces just typed before a word.
const props = defineProps<{ value: string, label: string, preview: boolean }>()
const emit = defineEmits<{ change: [value: string] }>()
const lines = ref(messageLines(props.value))
const second = useTemplateRef('second')
const pasted = ref<[string, string]>()
const pasteError = ref('')
const ui = { base: 'font-mono ps-8 pe-12 @min-[18rem]/editor:ps-14', leading: 'text-xs text-muted', trailing: 'text-xs text-muted tabular-nums' }
watch(() => props.value, (next) => {
  clearPaste()
  if (messageValue(lines.value) !== next)
    lines.value = messageLines(next)
})

function edit(row: 0 | 1, text: string) {
  clearPaste()
  lines.value[row] = text
  emit('change', messageValue(lines.value))
}

function clearPaste() {
  pasted.value = undefined
  pasteError.value = ''
}

function paste(event: ClipboardEvent, first = false) {
  clearPaste()
  const text = event.clipboardData?.getData('text/plain')
  if (!text)
    return
  const input = event.target as HTMLInputElement
  const selected = (input.selectionEnd ?? 0) - (input.selectionStart ?? 0)
  if (!/[\r\n]/.test(text) && input.value.length - selected + text.length <= 16)
    return
  event.preventDefault()
  if (first && (/[\r\n]/.test(text) || text.length > 16)) {
    pasted.value = pastedMessage(text)
    if (!pasted.value)
      pasteError.value = 'Paste two lines of up to 16 characters each, or up to 32 characters without a line break.'
    return
  }
  pasteError.value = 'This line holds 16 characters. Select the text to replace, or paste a full message on line 1.'
}

function replaceMessage() {
  if (!pasted.value)
    return
  lines.value = pasted.value
  clearPaste()
  emit('change', messageValue(lines.value))
  second.value?.inputRef?.focus()
}
</script>

<template>
  <div class="grid items-center gap-3" :class="{ '@min-[37rem]/editor:grid-cols-2': preview }">
    <div class="space-y-1.5">
      <UInput
        :model-value="lines[0]" :aria-label="`${label} · Line 1`" maxlength="16" :ui="ui" class="w-full"
        enterkeyhint="next" @paste="paste($event, true)" @keydown.enter.prevent="second?.inputRef?.focus()"
        @update:model-value="v => edit(0, String(v))"
      >
        <template #leading>
          <span class="hidden @min-[18rem]/editor:inline">Line&nbsp;</span>1
        </template>
        <template #trailing>
          {{ lines[0].length }}/16
        </template>
      </UInput>
      <UFormField :error="panelTextError(lines[1], 16)">
        <UInput
          ref="second" :model-value="lines[1]" :aria-label="`${label} · Line 2`" maxlength="16" :ui="ui" class="w-full" @paste="paste($event)"
          @update:model-value="v => edit(1, String(v))"
        >
          <template #leading>
            <span class="hidden @min-[18rem]/editor:inline">Line&nbsp;</span>2
          </template>
          <template #trailing>
            {{ lines[1].length }}/16
          </template>
        </UInput>
      </UFormField>
    </div>
    <div v-if="preview" class="mx-auto aspect-[4/1] w-full max-w-xs">
      <KeypadLcd :lines="[previewLine(lines[0]), previewLine(lines[1])]" />
    </div>
    <UAlert
      v-if="pasted" class="col-span-full" title="Replace both lines?" color="neutral" variant="subtle" icon="i-lucide-clipboard"
    >
      <template #description>
        <span class="font-mono whitespace-pre-wrap">{{ messageReading(messageValue(pasted)) }}</span>
      </template>
      <template #actions>
        <UButton label="Use both lines" size="sm" @click="replaceMessage" />
        <UButton label="Cancel" size="sm" variant="outline" color="neutral" @click="clearPaste" />
      </template>
    </UAlert>
    <UAlert
      v-if="pasteError" class="col-span-full" color="warning" variant="subtle" icon="i-lucide-clipboard"
      title="Text didn’t fit" :description="pasteError" close @update:open="clearPaste"
    />
  </div>
</template>
