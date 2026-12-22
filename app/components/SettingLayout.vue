<script setup lang="ts">
import type { SettingSection } from '~/utils/settingLists'
import { useEventListener, useResizeObserver } from '@vueuse/core'

const props = defineProps<{ links: SettingSection[] }>()
const index = useTemplateRef('index')
const content = useTemplateRef('content')
const scroller = computed(() => content.value?.closest<HTMLElement>('[data-slot="body"]'))
const active = ref('')
let jumpTop: number | undefined

function jump(id: string) {
  const target = document.getElementById(id)
  if (!target)
    return
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start' })
  // Several headings can share the last scroll position. Honour the
  // requested one until the panel actually moves again.
  jumpTop = scroller.value?.scrollTop
  active.value = id
}

// Dashboard panels scroll independently of the window. Keep the indicator
// in step when a long help note opens or when the last section is short.
function track() {
  const parent = scroller.value
  if (!parent || !index.value?.offsetWidth)
    return
  if (parent.scrollTop === jumpTop && props.links.some(link => link.target === active.value))
    return
  jumpTop = undefined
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

// The index has its own scrollbar in short windows. Moving it must not
// pull the main panel away from the setting that is being edited.
function revealActive() {
  const menu = index.value
  const item = menu?.querySelector('[aria-current="location"]')
  if (!menu || !item || menu.scrollHeight <= menu.clientHeight)
    return
  const bounds = menu.getBoundingClientRect()
  const row = item.getBoundingClientRect()
  if (row.top < bounds.top)
    menu.scrollTop += row.top - bounds.top
  else if (row.bottom > bounds.bottom)
    menu.scrollTop += row.bottom - bounds.bottom
}
watch(active, revealActive, { flush: 'post' })
useResizeObserver(index, revealActive)

const anchors = computed(() => props.links.map(link => ({
  'label': link.label,
  'description': link.description,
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
  <div class="grid min-w-0 max-w-5xl gap-5" :class="{ '@min-[60rem]/panel:grid-cols-[minmax(0,1fr)_14rem]': links.length > 1 }">
    <aside v-if="links.length > 1" ref="index" class="sticky top-0 col-start-2 row-start-1 hidden max-h-[calc(100dvh-12rem)] self-start overflow-auto p-1 @min-[60rem]/panel:block">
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
        <template #link-trailing="{ link, active: current }">
          <UBadge
            :color="current ? 'primary' : 'neutral'" size="sm" variant="soft"
            class="ms-auto min-w-5 shrink-0 justify-center tabular-nums" :title="link.description"
          >
            {{ link.count }}<span class="sr-only">{{ link.count === 1 ? ' setting' : ' settings' }}</span>
          </UBadge>
        </template>
      </UPageAnchors>
    </aside>
    <div ref="content" class="col-start-1 row-start-1 min-w-0 max-w-3xl space-y-5">
      <slot />
    </div>
  </div>
</template>
