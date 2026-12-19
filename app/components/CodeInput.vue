<script setup lang="ts">
// A panel user's code, typed as at a keypad: 4 to 6 digits, hidden, never remembered by the
// browser. Disabled, with the time left, while wrong codes have the app locked out.

withDefaults(defineProps<{ placeholder?: string, autofocus?: boolean, newCode?: boolean }>(), { placeholder: 'Code', autofocus: false, newCode: false })
const code = defineModel<string>({ required: true })
const { left, leftText } = useCodeLockout()
</script>

<template>
  <div class="space-y-1">
    <UInput
      :model-value="code"
      type="password"
      inputmode="numeric"
      :autocomplete="newCode ? 'new-password' : 'off'"
      maxlength="6"
      :placeholder="placeholder"
      size="xl"
      :autofocus="autofocus"
      :disabled="left > 0"
      class="w-full"
      :ui="{ base: 'text-center tracking-[0.5em] tabular-nums' }"
      @update:model-value="v => (code = String(v).replace(/\D/g, '').slice(0, 6))"
    />
    <p v-if="left > 0 && !newCode" class="text-sm text-warning" role="status">
      Codes are locked out after too many wrong ones. Try again in {{ leftText }}, or use a keypad.
    </p>
  </div>
</template>
