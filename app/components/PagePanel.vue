<script setup lang="ts">
// Every page's frame: a dashboard panel with the page's name in the navbar (with the alarm's
// state, the panel's link and staged changes on the right), a toolbar for the page's filters and
// actions (with no filters, the actions sit in the navbar instead), and its description at the
// top of the body. Banners say when the panel or the alarm service can't be reached.

withDefaults(defineProps<{
  id: string
  title: string
  icon?: string
  description?: string
  /** Narrow pages (tests, walk test) keep their body to a readable width. */
  narrow?: boolean
}>(), { icon: undefined, description: undefined, narrow: false })

const { info, state, loadError } = usePanel()
const { count } = useChanges()
const reviewing = useReviewing()

// The navbar's badge: one state for the whole house when every area in use agrees, otherwise
// the most urgent (an alarm, then armed, then arming), naming the areas.
const URGENCY = [
  'triggered',
  'pending',
  'armed_away',
  'armed_home',
  'arming',
  'disarmed',
]
const houseState = computed(() => {
  const areas = areasInUse(state.value).filter(a => a.state && AREA_STATES[a.state])
  if (!areas.length)
    return null
  const top = [...areas].sort((a, b) => URGENCY.indexOf(a.state!) - URGENCY.indexOf(b.state!))[0]!
  const all = areas.every(a => a.state === top.state)
  const look = AREA_STATES[top.state!]!
  return {
    ...look,
    label: all || areas.length === 1
      ? look.label
      : `${look.label}: ${areas.filter(a => a.state === top.state).map(a => areaLetter(a.n)).join(', ')}`,
  }
})
const offline = computed(() => !!info.value && !info.value.link)
</script>

<template>
  <UDashboardPanel :id="id">
    <template #header>
      <UBanner
        v-if="loadError"
        color="error"
        icon="i-lucide-triangle-alert"
        :title="`Can't reach the alarm service: ${loadError}`"
      />
      <UBanner
        v-else-if="offline"
        color="error"
        icon="i-lucide-unplug"
        title="The alarm service has lost its link to the panel. What's shown may be out of date."
      />
      <UDashboardNavbar :title="title">
        <template #leading="{ ui }">
          <UDashboardSidebarCollapse />
          <UIcon v-if="icon" :name="icon" :class="ui.icon()" />
        </template>
        <template #right>
          <slot v-if="!$slots.filters" name="actions" />
          <UBadge
            v-if="houseState"
            :color="houseState.color"
            variant="subtle"
            :icon="houseState.icon"
            :label="houseState.label"
          />
          <UButton
            v-if="count"
            color="warning"
            variant="subtle"
            icon="i-lucide-git-compare"
            :label="count === 1 ? '1 change to review' : `${count} changes to review`"
            @click="reviewing = true"
          />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar v-if="$slots.filters">
        <template #left>
          <slot name="filters" />
        </template>
        <template #right>
          <slot name="actions" />
        </template>
      </UDashboardToolbar>
    </template>

    <template #body>
      <div :class="narrow ? 'mx-auto w-full max-w-3xl space-y-4' : 'space-y-4'">
        <p v-if="description || $slots.description" class="max-w-3xl text-sm text-muted">
          <slot name="description">
            {{ description }}
          </slot>
        </p>
        <slot />
      </div>
    </template>
  </UDashboardPanel>
</template>
