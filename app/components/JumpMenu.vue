<script setup lang="ts">
// Let Escape return focus to the trigger as usual. After a selection, move focus to
// the destination when the menu closes, so restoring focus doesn't scroll back up.
const props = withDefaults(defineProps<{
  links: { label: string, target: string }[]
  align?: 'start' | 'end'
}>(), { align: 'start' })

let destination: string | undefined
const items = computed(() => props.links.map(link => ({
  label: link.label,
  onSelect: () => { destination = link.target },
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
  <UDropdownMenu
    :items="items"
    :content="{ align, onCloseAutoFocus: followLink }"
    :ui="{ content: 'max-w-[calc(100vw-2rem)]', itemLabel: 'whitespace-normal wrap-anywhere' }"
  >
    <slot />
  </UDropdownMenu>
</template>
