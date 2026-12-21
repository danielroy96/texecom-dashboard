<script setup lang="ts">
// A panel user's code, typed as at a keypad: 4 to 6 digits, hidden, never remembered by the
// browser. Disabled, with the time left, while wrong codes have the app locked out.

defineProps<{ autofocus?: boolean, newCode?: boolean, disabled?: boolean }>()
const code = defineModel<string>({ required: true })
const { left, leftText } = useCodeLockout()

// Remove non-digits before UInput reads the value. Filtering only the emitted model can
// leave extra dots in the password field when the model itself hasn't changed.
function digitsOnly(event: Event) {
  const input = event.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '').slice(0, 6)
  if (digits !== input.value)
    input.value = digits
}
</script>

<template>
  <div class="space-y-1">
    <UInput
      v-model="code"
      type="password"
      inputmode="numeric"
      :autocomplete="newCode ? 'new-password' : 'off'"
      maxlength="6"
      size="xl"
      :autofocus="autofocus"
      :disabled="disabled || left > 0"
      class="w-full"
      :ui="{ base: 'text-center tracking-[0.5em] tabular-nums' }"
      @input.capture="digitsOnly"
    />
    <p v-if="left > 0 && !newCode" class="text-sm text-warning" role="status">
      Too many incorrect codes. Try again in {{ leftText }} or use a keypad.
    </p>
  </div>
</template>
