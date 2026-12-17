<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const auth = useAuth()
const panel = usePanel()
const { discard } = useChanges()
const fitted = useFitted()
const reviewing = useReviewing()
const route = useRoute()

onMounted(() => {
  void auth.start()
})
watch(() => auth.status.value, (s) => {
  if (s === 'ready') {
    void panel.start()
  }
  else {
    // Not signed in (yet, or any more): nothing of the panel stays on screen or in memory.
    panel.stop()
    fitted.reset()
    reviewing.value = false
    // Staged changes survive a reload (the sign-in is checked again first), but not a sign-out
    // or a refused sign-in.
    if (s === 'signed-out' || s === 'forbidden')
      discard()
  }
})

watch(() => panel.schema.value, s => s && void fitted.check(), { immediate: true })

// What needs someone now, for the Overview's badge: areas in alarm, and the panel's faults and
// tampers.
const alertCount = computed(() => {
  const s = panel.state.value
  if (!s)
    return 0
  return Object.values(s.areas ?? {}).filter(a => a.state === 'triggered').length
    + (s.conditions?.faults.length ?? 0) + (s.conditions?.tampers.length ?? 0)
})

// Every settings page, by section (NAV_GROUPS): each section's own settings, then its topic
// pages, which gather the matching parts of the panel-wide lists.
const settingPages = computed(() => {
  const resources = panel.schema.value?.resources ?? []
  return NAV_GROUPS.map(group => ({
    group,
    pages: [
      ...resources.filter(r => viewFor(r.key).group === group && !fitted.isHidden(r.key)).map(r => ({
        label: r.label,
        icon: viewFor(r.key).icon,
        to: `/settings/${r.key}`,
      })),
      ...Object.entries(TOPICS)
        .filter(([slug, t]) => t.group === group && !(slug === 'reporting' && fitted.isHidden('arcs'))
          && t.parts.some(p => resources.some(r => r.key === p.resource)))
        .map(([slug, t]) => ({ label: t.label, icon: t.icon, to: `/settings/topic/${slug}` })),
    ],
  })).filter(g => g.pages.length)
})

// The sidebar: the everyday pages, then the settings sections (a section with one page is that
// page; the others fold, open where the current page is), then the logs.
const nav = computed<NavigationMenuItem[][]>(() => [
  [
    {
      label: 'Overview',
      icon: 'i-lucide-gauge',
      to: '/',
      badge: alertCount.value
        ? {
            label: String(alertCount.value),
            color: 'error',
            variant: 'subtle',
          }
        : undefined,
    },
    { label: 'Diagnostics', icon: 'i-lucide-activity', to: '/diagnostics' },
    { label: 'Walk test', icon: 'i-lucide-footprints', to: '/walk-test' },
    { label: 'System tests', icon: 'i-lucide-bell-ring', to: '/tests' },
  ],
  [
    { label: 'Settings', type: 'label' },
    ...settingPages.value.map(({ group, pages }): NavigationMenuItem => pages.length === 1
      ? pages[0]!
      : {
          label: group,
          icon: NAV_GROUP_ICONS[group],
          defaultOpen: pages.some(p => route.path === p.to),
          children: pages,
        }),
  ],
  [
    { label: 'Logs and backups', type: 'label' },
    { label: 'Event logs', icon: 'i-lucide-scroll-text', to: '/log' },
    { label: 'Settings history', icon: 'i-lucide-history', to: '/history' },
    { label: 'Backup and restore', icon: 'i-lucide-archive-restore', to: '/backups' },
  ],
])

// ⌘K: every page, and every setting by its name, manual reference or section, opening where it's
// shown (a topic page for the panel-wide lists) with the setting's name in the page's filter.
const searchGroups = computed(() => {
  const resources = panel.schema.value?.resources ?? []
  const pages = nav.value.flat().flatMap(i => i.children ?? [i]).filter(i => i.to) as Array<{ label: string, icon: string, to: string }>
  return [
    {
      id: 'pages',
      label: 'Pages',
      items: pages.map(p => ({ label: p.label, icon: p.icon, to: p.to })),
    },
    {
      id: 'settings',
      label: 'Settings',
      items: resources.flatMap(r => r.fields.filter(f => !f.detail).map((f) => {
        const place = settingPlace(r, f)
        return {
          label: f.label,
          suffix: [place.label, f.ref].filter(Boolean).join(' · '),
          icon: viewFor(r.key).icon,
          to: place.to,
        }
      })),
    },
  ]
})

// The tab's title: the page's name from the sidebar (the overview's is the panel's model).
const title = computed(() => {
  if (route.path === '/')
    return panel.info.value?.panel?.model ?? 'Texecom Dashboard'
  const page = nav.value.flat().flatMap(i => i.children ?? [i]).find(i => i.to === route.path)
  return typeof page?.label === 'string'
    ? page.label
    : 'Texecom Dashboard'
})
useHead({
  title: computed(() => title.value === 'Texecom Dashboard'
    ? 'Texecom Dashboard'
    : `${title.value} · Texecom Dashboard`),
})

const menu = computed(() => [
  [
    { label: auth.user.value?.name ?? 'Signed in', icon: 'i-lucide-user', type: 'label' as const },
    {
      label: 'Open Home Assistant',
      icon: 'i-lucide-external-link',
      to: auth.hassUrl,
      target: '_blank',
    },
    {
      label: 'Sign out',
      icon: 'i-lucide-log-out',
      onSelect: () => auth.signOut(),
    },
  ],
])
</script>

<template>
  <UApp :toaster="{ position: 'bottom-center' }">
    <div v-if="auth.status.value !== 'ready'" class="min-h-dvh bg-default">
      <div v-if="auth.status.value === 'idle' || auth.status.value === 'checking'" class="flex justify-center py-24">
        <UIcon name="i-lucide-loader" class="size-8 animate-spin text-dimmed" />
      </div>
      <SignIn v-else />
    </div>

    <UDashboardGroup v-else unit="rem" storage="local" storage-key="texecom-dashboard">
      <UDashboardSidebar collapsible :default-size="17" :ui="{ footer: 'border-t border-default' }">
        <template #header="{ collapsed }">
          <div class="flex items-center gap-2 px-1">
            <UIcon name="i-lucide-shield" class="size-5 shrink-0 text-primary" />
            <span v-if="!collapsed" class="truncate font-semibold text-highlighted">Texecom Dashboard</span>
          </div>
        </template>
        <template #default="{ collapsed }">
          <UDashboardSearchButton :collapsed="collapsed" label="Find a setting" class="mb-2" />
          <UNavigationMenu
            v-for="(group, i) in nav"
            :key="i"
            :items="group"
            orientation="vertical"
            :collapsed="collapsed"
            tooltip
            popover
          />
          <USwitch
            v-if="!collapsed && fitted.hidden.value.size"
            v-model="fitted.showAll.value"
            size="xs"
            class="mt-2 px-2.5"
            label="Show settings for things not fitted"
            :description="fitted.showAll.value ? undefined : notFittedNote(fitted.hidden.value)"
          />
        </template>
        <template #footer="{ collapsed }">
          <div class="flex w-full items-center justify-between gap-1">
            <UDropdownMenu :items="menu">
              <UButton color="neutral" variant="ghost" class="min-w-0">
                <UUser
                  :name="collapsed ? undefined : auth.user.value?.name"
                  :avatar="{ icon: 'i-lucide-user' }"
                  size="sm"
                />
              </UButton>
            </UDropdownMenu>
            <UColorModeButton v-if="!collapsed" />
          </div>
        </template>
      </UDashboardSidebar>

      <UDashboardSearch :groups="searchGroups" placeholder="Find a setting or page" :color-mode="false" />

      <NuxtPage />

      <ReviewChanges v-model:open="reviewing" />
    </UDashboardGroup>
  </UApp>
</template>
