<script setup lang="ts">
// Let Escape return focus to the trigger as usual. After a selection, move focus to
// the destination when the menu closes, so restoring focus doesn't scroll back up.
const props = withDefaults(defineProps<{
  links: { label: string, target: string, description?: string, icon?: string }[]
  search?: string
  align?: 'start' | 'end'
}>(), { align: 'start' })

const open = ref(false)
const searchInput = computed(() => ({ 'placeholder': props.search, 'aria-label': props.search }))
let destination: string | undefined
const items = computed(() => props.links.map(link => ({
  label: link.label,
  icon: link.icon,
  description: link.description,
  onSelect: () => {
    destination = link.target
    open.value = false
  },
})))

function followLink(event: Event) {
  if (!destination)
    return
  const target = document.getElementById(destination)
  destination = undefined
  if (!target)
    return
  event.preventDefault()
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start' })
}
</script>

<template>
  <UPopover
    v-if="search" v-model:open="open"
    :content="{ align, collisionPadding: 12, onCloseAutoFocus: followLink }"
  >
    <slot />
    <template #content>
      <UCommandPalette
        :input="searchInput" :aria-label="search"
        :groups="[{ id: 'destinations', items }]" :fuse="{ resultLimit: items.length }"
        class="max-h-[min(22rem,var(--reka-popover-content-available-height))] w-[min(24rem,calc(100vw-1.5rem))]"
        :ui="{ itemLabel: 'whitespace-normal wrap-anywhere' }"
      />
    </template>
  </UPopover>
  <UDropdownMenu
    v-else
    :items="items" :modal="false"
    :content="{ align, onCloseAutoFocus: followLink }"
    :ui="{ content: 'max-w-[calc(100vw-2rem)]', itemLabel: 'whitespace-normal wrap-anywhere' }"
  >
    <slot />
  </UDropdownMenu>
</template>
