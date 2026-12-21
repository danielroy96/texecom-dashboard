<script setup lang="ts">
const props = defineProps<{ title: string, raw: string, at?: string }>()
const hex = computed(() => props.raw.match(/../g)?.join(' ') ?? '')
const canCopy = import.meta.client && !!navigator.clipboard?.writeText
const copied = ref<boolean | null>(null)
watch(hex, () => copied.value = null)

async function copy() {
  const text = hex.value
  try {
    await navigator.clipboard.writeText(text)
    // A refresh can change the bytes while the browser asks for permission.
    if (hex.value === text)
      copied.value = true
  }
  catch {
    copied.value = false
  }
}
</script>

<template>
  <UPopover :content="{ align: 'end', collisionPadding: 12 }" @update:open="copied = null">
    <UButton class="-my-1" color="neutral" variant="ghost" size="sm" icon="i-lucide-binary" label="Raw reply" />
    <template #content>
      <div class="w-64 max-w-[calc(100vw-2rem)] space-y-2 p-3 text-sm">
        <div class="flex items-center justify-between gap-1">
          <p class="font-medium text-highlighted">
            {{ title }}
          </p>
          <UButton
            v-if="canCopy" color="neutral" variant="ghost" size="xs" class="-me-1.5"
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" :label="copied ? 'Copied' : 'Copy'"
            loading-auto @click="copy"
          />
        </div>
        <code class="block rounded-md bg-elevated p-2 text-xs text-balance text-highlighted select-all">{{ hex }}</code>
        <p class="text-xs text-muted">
          Hexadecimal<template v-if="at">
            · {{ formatTime(at, { seconds: true }) }}
          </template>
        </p>
        <span v-if="copied" role="status" class="sr-only">Reply copied</span>
        <p v-else-if="copied === false" role="status" class="text-xs text-warning">
          Couldn’t copy automatically. Select the bytes and copy them manually.
        </p>
      </div>
    </template>
  </UPopover>
</template>
