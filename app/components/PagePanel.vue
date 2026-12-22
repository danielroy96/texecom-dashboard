<script setup lang="ts">
// Every page's frame: a dashboard panel with the page's name in the navbar (with the alarm's
// state, the panel's link and staged changes on the right), a toolbar for the page's filters and
// actions (with no filters, the actions sit in the navbar instead), and its description at the
// top of the body. Banners say when the panel or the alarm service can't be reached.

const props = withDefaults(defineProps<{
  id: string
  title: string
  icon?: string
  description?: string
  /** Narrow pages (tests, walk test) keep their body to a readable width. */
  narrow?: boolean
  /** Let the main table scroll in the available space, keeping its headings visible. */
  fitTable?: boolean
  /** Replace loading placeholders if the first read of this data failed. */
  requires?: 'state' | 'schema'
}>(), {
  icon: undefined,
  description: undefined,
  narrow: false,
  fitTable: false,
  requires: undefined,
})

const live = useLivePanel()
const { info, state, schema, loadError, updatedAt, streaming, connecting, refreshing, retry, schemaError, readingSchema, readSchema } = usePanel()
const { count } = useChanges()
const reviewing = useReviewing()

const houseState = computed(() => areaSummary(state.value))
const panelOffline = computed(() => info.value?.link === false || state.value?.link === false)
const settingsFailed = computed(() => !schema.value && !!schemaError.value && !!info.value?.memory_map)
const unavailable = computed(() => {
  if (props.requires === 'state' && !updatedAt.value && (loadError.value || panelOffline.value))
    return 'panel'
  if (props.requires === 'schema' && !schema.value) {
    if (settingsFailed.value && !loadError.value && !panelOffline.value)
      return 'settings'
    if (loadError.value || panelOffline.value)
      return 'panel'
  }
  return null
})

const connectionNotice = computed(() => {
  if (live.value || unavailable.value || (!info.value && !loadError.value))
    return ''
  if (connecting.value && !loadError.value && !panelOffline.value)
    return ''
  if (loadError.value)
    return updatedAt.value ? 'Couldn’t refresh panel status' : 'Can’t reach the alarm service'
  if (panelOffline.value)
    return 'Panel offline'
  return streaming.value ? 'Waiting for current panel status' : 'Reconnecting to live events'
})
const lastKnown = computed(() => {
  const last = new Date(updatedAt.value)
  return formatTime(last, { date: last.toDateString() !== new Date().toDateString(), seconds: true })
})
</script>

<template>
  <UDashboardPanel :id="id" role="main" tabindex="-1" :aria-label="title" class="@container/panel">
    <template #header>
      <UBanner
        v-if="connectionNotice"
        role="status"
        :color="loadError || panelOffline ? 'error' : 'warning'"
        :icon="loadError ? 'i-lucide-circle-x' : 'i-lucide-unplug'"
        :ui="{
          root: 'shrink-0',
          container: 'h-auto min-h-12 gap-0 py-2 short:py-1',
          title: 'whitespace-normal text-pretty wrap-anywhere short:text-xs',
          center: 'gap-2',
        }"
      >
        <template #title>
          {{ connectionNotice }}<span v-if="updatedAt"> · Last known at {{ lastKnown }}</span>.
          Use a physical keypad for immediate control.
        </template>
        <template #actions>
          <UButton color="neutral" variant="outline" size="sm" icon="i-lucide-refresh-cw" label="Retry" :loading="refreshing || connecting" @click="retry" />
        </template>
      </UBanner>
      <UDashboardNavbar
        :title="title"
        :ui="{
          root: 'h-auto min-h-16 flex-wrap py-2 short:min-h-12',
          title: 'whitespace-normal',
          right: 'ms-auto max-w-full flex-wrap justify-end gap-2',
        }"
      >
        <template #leading="{ ui }">
          <UDashboardSidebarCollapse />
          <UIcon v-if="icon" :name="icon" class="hidden @lg/panel:block" :class="ui.icon()" />
        </template>
        <template #right>
          <slot v-if="!$slots.filters" name="actions" />
          <UBadge v-if="connecting && !connectionNotice && !unavailable" color="neutral" variant="subtle" icon="i-lucide-hourglass" label="Connecting" role="status" />
          <template v-else-if="houseState && live">
            <UBadge
              v-if="houseState.total === 1"
              :color="houseState.color" variant="subtle" :icon="houseState.icon" :label="houseState.label"
            />
            <UPopover v-else :content="{ align: 'end', collisionPadding: 12 }">
              <UButton
                size="xs" variant="subtle" :color="houseState.color" :icon="houseState.icon"
                :label="houseState.label" :aria-label="`Area status · ${houseState.label}`"
                trailing-icon="i-lucide-chevron-down" class="group min-h-8 gap-1"
                :ui="{ trailingIcon: 'size-3 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none' }"
              />
              <template #content>
                <div class="w-80 max-w-[calc(100vw-2rem)] space-y-3 p-3 text-sm">
                  <p class="font-semibold text-highlighted">
                    Area status
                  </p>
                  <dl class="space-y-3" aria-live="polite">
                    <div v-for="group in houseState.groups" :key="group.key" class="grid grid-cols-[7rem_1fr] items-start gap-2">
                      <dt>
                        <UBadge :color="group.color" variant="subtle" :icon="group.icon" :label="group.label" />
                      </dt>
                      <dd class="pt-0.5">
                        {{ areaList(group.numbers) }}
                      </dd>
                    </div>
                  </dl>
                  <p v-if="houseState.groups.some(group => group.key === 'unknown')" class="text-xs text-muted">
                    Check the keypad for areas marked Unknown.
                  </p>
                  <UButton v-if="id !== 'overview'" to="/" variant="link" class="-ms-2" size="sm" trailing-icon="i-lucide-arrow-right" label="View areas on Overview" />
                </div>
              </template>
            </UPopover>
          </template>
          <UButton
            v-if="count"
            id="review-trigger"
            color="warning"
            variant="subtle"
            icon="i-lucide-git-compare"
            class="@max-md/panel:px-2 @max-md/panel:py-2 @max-md/panel:text-xs"
            :ui="{ leadingIcon: 'hidden @xl/panel:block' }"
            :aria-label="`Review (${count}) · ${count} ${count === 1 ? 'change' : 'changes'} to review`"
            :label="`Review (${count})`"
            @click="reviewing = true"
          />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar
        v-if="$slots.filters"
        :ui="{
          root: 'flex-wrap justify-start gap-2 overflow-visible py-2',
          left: 'contents',
          right: 'ms-auto max-w-full flex-wrap justify-end gap-2',
        }"
      >
        <template #left>
          <slot name="filters" />
        </template>
        <template #right>
          <slot name="actions" />
        </template>
      </UDashboardToolbar>
    </template>

    <template #body>
      <UEmpty
        v-if="unavailable"
        role="alert"
        :icon="unavailable === 'settings' ? 'i-lucide-settings' : 'i-lucide-unplug'"
        :title="unavailable === 'settings' ? 'Panel settings unavailable' : panelOffline ? 'Panel offline' : 'Panel status unavailable'"
        :description="unavailable === 'settings' ? schemaError ?? undefined : loadError ?? 'Waiting for the alarm service to reconnect to the panel.'"
        :ui="{ header: 'min-w-0 wrap-anywhere' }"
      >
        <template #body>
          <p class="text-center text-sm text-muted">
            {{ unavailable === 'settings' ? 'Live status is still available on Overview.' : 'The dashboard will retry automatically. Use a physical keypad for immediate control.' }}
          </p>
          <UButton v-if="unavailable === 'settings'" label="Retry" icon="i-lucide-refresh-cw" :loading="readingSchema" @click="readSchema" />
          <UButton v-else label="Retry" icon="i-lucide-refresh-cw" :loading="refreshing || connecting" @click="retry" />
        </template>
      </UEmpty>
      <UEmpty
        v-else-if="requires === 'schema' && !schema && info && !info.memory_map"
        icon="i-lucide-settings"
        title="Panel settings unavailable"
        description="The alarm service can't read settings for this panel model and firmware."
      />
      <div v-else class="w-full min-w-0 space-y-4" :class="{ 'mx-auto max-w-3xl': narrow, 'flex min-h-0 flex-1 flex-col': fitTable }">
        <UAlert
          v-if="id === 'overview' && settingsFailed && live"
          title="Couldn’t load panel settings" :description="schemaError ?? undefined"
          color="warning" variant="subtle" icon="i-lucide-circle-x"
          :actions="[{ label: 'Read settings again', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: readingSchema, onClick: readSchema }]"
        />
        <p v-if="description || $slots.description" class="max-w-3xl text-sm text-muted">
          <slot name="description">
            {{ description }}
          </slot>
        </p>
        <slot />
      </div>
    </template>
    <template v-if="$slots.footer" #footer>
      <div class="shrink-0 border-t border-default px-4 py-2 sm:px-6">
        <slot name="footer" />
      </div>
    </template>
  </UDashboardPanel>
</template>
