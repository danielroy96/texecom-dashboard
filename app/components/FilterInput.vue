<script setup lang="ts">
// A toolbar filter. Clearing it keeps the keyboard in the input, ready for the next search.
defineProps<{ label: string, placeholder?: string }>()
const query = defineModel<string>({ required: true })
const input = useTemplateRef('input')

function clear() {
  query.value = ''
  input.value?.inputRef?.focus()
}
function escape(event: KeyboardEvent) {
  if (query.value) {
    event.preventDefault() // leave the surrounding drawer open while clearing the search
    clear()
  }
}
</script>

<template>
  <!-- Nuxt UI calculates icon padding from these props. A conditional slot
       alone can leave the initial padding in place while the button is visible. -->
  <UInput
    ref="input" v-model="query" icon="i-lucide-search" leading :trailing="!!query"
    :placeholder="placeholder ?? label" :aria-label="label"
    class="min-w-0 max-w-64 flex-[1_1_8rem]" :ui="{ trailing: 'pe-1' }"
    @keydown.esc="escape"
  >
    <template v-if="query" #trailing>
      <UButton color="neutral" variant="ghost" size="xs" icon="i-lucide-x" aria-label="Clear search" @click="clear" />
    </template>
  </UInput>
</template>
