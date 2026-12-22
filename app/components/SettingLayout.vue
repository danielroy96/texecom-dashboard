<script setup lang="ts">
import type { SettingSection } from '~/utils/settingLists'
import { useEventListener, useResizeObserver } from '@vueuse/core'

const props = defineProps<{ links: SettingSection[] }>()
const index = useTemplateRef('index')
const content = useTemplateRef('content')
const scroller = computed(() => content.value?.closest<HTMLElement>('[data-slot="body"]'))
const active = ref('')

function jump(id: string) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}

// Dashboard panels scroll independently of the window. Keep the indicator
// in step when a long help note opens or when the last section is short.
function track() {
  const parent = scroller.value
  if (!parent || !index.value?.offsetWidth)
    return
  const top = parent.getBoundingClientRect().top + 42
  const bottom = parent.scrollTop > 0 && parent.scrollHeight - parent.scrollTop <= parent.clientHeight + 1
  let current = props.links[0]?.target
  for (const link of props.links) {
    const target = document.getElementById(link.target)
    if (target && (bottom || target.getBoundingClientRect().top <= top))
      current = link.target
  }
  active.value = current ?? ''
}
useEventListener(scroller, 'scroll', track, { passive: true })
useResizeObserver(content, track)
watch(() => props.links, track, { flush: 'post' })

const anchors = computed(() => props.links.map(link => ({
  'label': link.label,
  'menu': link.menu,
  'aria-current': active.value === link.target
    ? 'location'
    : undefined,
  'icon': link.icon,
  'count': link.count,
  'active': active.value === link.target,
  'onClick': () => jump(link.target),
})))
</script>

<template>
  <div class="grid min-w-0 max-w-5xl gap-5" :class="{ '@min-[64rem]/panel:grid-cols-[minmax(0,1fr)_14rem]': links.length > 1 }">
    <aside v-if="links.length > 1" ref="index" class="sticky top-0 col-start-2 row-start-1 hidden max-h-[calc(100dvh-12rem)] self-start overflow-auto p-1 @min-[64rem]/panel:block">
      <h2 class="mb-2 text-xs font-semibold text-highlighted">
        On this page
      </h2>
      <UPageAnchors
        :links="anchors" aria-label="On this page"
        :ui="{ link: 'w-full py-2 text-start', linkLabel: 'whitespace-normal wrap-anywhere' }"
      >
        <template #link-label="{ link }">
          {{ link.label }}
          <span v-if="link.menu" class="block text-xs font-normal text-muted">{{ link.menu }}</span>
        </template>
        <template #link-trailing="{ link }">
          <span class="ms-auto shrink-0 text-xs font-normal tabular-nums text-muted">{{ link.count }}<span class="sr-only">{{ link.count === 1 ? ' setting' : ' settings' }}</span></span>
        </template>
      </UPageAnchors>
    </aside>
    <div ref="content" class="col-start-1 row-start-1 min-w-0 max-w-3xl space-y-5">
      <slot />
    </div>
  </div>
</template>
