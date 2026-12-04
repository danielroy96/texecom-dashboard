<script setup lang="ts">
// Shown while the panel isn't letting us read it (see usePanelBusy).
defineProps<{ secondsLeft: number }>()
</script>

<template>
  <UAlert
    color="warning"
    variant="subtle"
    icon="i-lucide-hourglass"
    title="The panel isn't letting us read it just now"
    :description="`It ignores reads for about a minute after someone types at a keypad (this app's keypad too), and while an engineer is in the menu. ${secondsLeft > 0 ? `Trying again in ${secondsLeft} s.` : 'Trying again…'}`"
  />
</template>
