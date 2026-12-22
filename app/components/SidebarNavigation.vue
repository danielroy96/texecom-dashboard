<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'
import { useElementSize } from '@vueuse/core'

const props = defineProps<{
  groups: NavigationMenuItem[][]
  collapsed: boolean
  alertLabel: string
}>()
const route = useRoute()
const { schema } = usePanel()
const list = useTemplateRef('list')
const { height } = useElementSize(() => list.value?.$el)

// The desktop rail and mobile drawer each have a list. Reveal the current
// page when this one opens or changes size, without moving keyboard focus.
watch([
  height,
  () => route.path,
  () => !!schema.value,
  () => props.collapsed,
], () => {
  if (height.value)
    list.value?.$el.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
</script>

<template>
  <UScrollArea
    ref="list" class="-mx-4 min-h-14 flex-1 scroll-py-[min(3rem,34%)] px-4"
    :shadow="{ size: 12 }" :ui="{ viewport: 'gap-2 py-1' }"
  >
    <!-- Nuxt UI reads defaultOpen when it mounts. On a direct visit the schema arrives after the sidebar. -->
    <UNavigationMenu
      v-for="(group, i) in groups"
      :key="i === 1 ? `settings-${route.path}-${!!schema}` : i"
      :items="group"
      :aria-label="group[0]?.type === 'label' ? group[0].label : 'Panel status and tests'"
      orientation="vertical"
      :collapsed="collapsed"
      :ui="{ linkLabel: collapsed ? 'sr-only block' : '' }"
      tooltip
      :popover="{ mode: 'click' }"
    >
      <template v-if="collapsed" #item-leading="{ item, ui, active }">
        <UTooltip v-if="item.children" :text="item.label" :content="{ side: 'right' }" :delay-duration="0">
          <span :aria-current="active ? 'true' : undefined" class="relative -m-1.5 flex size-8 shrink-0 items-center justify-center">
            <UIcon :name="item.icon!" :class="ui.linkLeadingIcon({ active })" />
            <UIcon name="i-lucide-chevron-right" class="absolute -end-2 size-3 text-muted" />
          </span>
        </UTooltip>
        <UChip v-else :show="!!item.badge" color="error" size="sm" inset>
          <UIcon :name="item.icon!" :class="ui.linkLeadingIcon({ active })" />
        </UChip>
      </template>
      <template v-if="collapsed" #item-label="{ item }">
        {{ item.badge ? alertLabel : item.label }}
      </template>
      <!-- Close even on the current page, where no route change will dismiss the popover. -->
      <template v-if="collapsed" #item-content="{ item, close }">
        <UNavigationMenu
          orientation="vertical"
          :aria-label="item.label"
          :items="[
            { type: 'label', label: item.label },
            ...(item.children ?? []).map(page => ({ ...page, onSelect: close })),
          ]"
        />
      </template>
    </UNavigationMenu>
  </UScrollArea>
</template>
