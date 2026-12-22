<script setup lang="ts">
const links = useCommunicationsLinks()
const main = computed(() => links.value.filter(p => !p.to.endsWith('_reports')))
const codes = computed(() => links.value.filter(p => p.to.endsWith('_reports')))
// The report code pages share one menu in the two-column mobile layout.
const odd = computed(() => (main.value.length + (codes.value.length ? 1 : 0)) % 2 === 1)
</script>

<template>
  <nav v-if="links.length" aria-label="Related communications settings" class="grid grid-cols-2 gap-2 *:justify-center @min-[34rem]/panel:flex @min-[34rem]/panel:flex-wrap">
    <UButton
      v-for="(page, i) in main" :key="page.to"
      v-bind="page" :class="{ 'col-span-full': i === 0 && odd }"
      class="whitespace-normal" color="neutral" variant="outline" size="sm"
    />
    <UDropdownMenu v-if="codes.length" :items="codes" :modal="false">
      <UButton
        class="px-2 @min-[34rem]/panel:px-2.5" label="Report codes" icon="i-lucide-list-tree" trailing-icon="i-lucide-chevron-down"
        color="neutral" variant="outline" size="sm"
      />
    </UDropdownMenu>
  </nav>
</template>
