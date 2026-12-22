<script setup lang="ts">
import type { SettingSection } from '~/utils/settingLists'
import { useElementSize } from '@vueuse/core'

defineProps<{ links: SettingSection[], matches?: number, numbered?: boolean, messages?: boolean }>()
const filter = defineModel<string>('filter', { required: true })
const search = useTemplateRef('search')
const { width } = useElementSize(() => search.value?.$el)
const changed = defineModel<boolean>('changed', { required: true })
</script>

<template>
  <FilterInput ref="search" v-model="filter" label="Find a setting" :placeholder="width < 210 ? 'Search' : numbered ? 'Name or menu number' : messages ? 'Setting or saved text' : 'Find a setting'" class="basis-25" />
  <span v-if="filter && matches !== undefined" role="status" class="shrink-0 text-xs text-muted tabular-nums">
    {{ matches === 1 ? '1 match' : `${matches} matches` }}
  </span>
  <template v-if="!filter">
    <JumpMenu v-if="links.length > 1 && !changed" :links="links" :search="links.length > 6 ? 'Find a section' : undefined">
      <UButton
        icon="i-lucide-list" label="Sections" aria-label="Sections" title="Jump to a section"
        color="neutral" variant="outline" class="@min-[64rem]/panel:hidden @max-[35rem]/panel:px-1.5"
        :ui="{ label: 'hidden @min-[35rem]/panel:inline' }"
      />
    </JumpMenu>
    <USwitch v-model="changed" label="Changed only" class="shrink-0 @max-[22.5rem]/panel:order-last @max-[22.5rem]/panel:basis-full" />
  </template>
</template>
