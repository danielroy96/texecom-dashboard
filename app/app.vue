<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const auth = useAuth()
const panel = usePanel()
const { clearOnSignOut, count, savedAt } = useChanges()
const fitted = useFitted()
const reviewing = useReviewing()
const route = useRoute()
const colorMode = useColorMode()
// The sidebar folded to its icons (the navbar's button, remembered with the sidebar's width).
const sidebarCollapsed = ref(false)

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
      clearOnSignOut()
  }
})

watch(savedAt, () => void fitted.check(true))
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
        label: resourceLabel(r),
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

// The panel-wide lists whole (System timers and the rest), which aren't in the sidebar: their
// settings are on the topic pages, which link to them. ⌘K still finds them by name.
const listPages = computed(() => (panel.schema.value?.resources ?? [])
  .filter(r => VIEWS[r.key] && !VIEWS[r.key]!.group)
  .map(r => ({
    label: resourceLabel(r),
    icon: viewFor(r.key).icon,
    to: `/settings/${r.key}`,
  })))

// The sidebar: the everyday pages, then the settings sections (a section with one page is that
// page; the others fold, open where the current page is), then the logs. Folded to icons, a
// section lists its pages on hover and, tapped, opens its first page (a tablet can't hover).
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
          ...(sidebarCollapsed.value
            ? {
                to: pages[0]!.to,
                active: pages.some(p => route.path === p.to),
              }
            : {}),
        }),
  ],
  [
    { label: 'Logs and backups', type: 'label' },
    { label: 'Event logs', icon: 'i-lucide-scroll-text', to: '/log' },
    { label: 'Settings history', icon: 'i-lucide-history', to: '/history' },
    { label: 'Backup and restore', icon: 'i-lucide-archive-restore', to: '/backups' },
  ],
])

// ⌘K: a few actions, every page, and every setting by its name, options, help, manual reference
// or section (settings named with the words typed first), opening where it's shown (a topic page
// for the panel-wide lists) with the setting's name in the page's filter.
const searchGroups = computed(() => {
  const resources = panel.schema.value?.resources ?? []
  const pages = [
    ...nav.value.flat().flatMap(i => i.children ?? [i]).filter(i => i.to) as Array<{ label: string, icon: string, to: string }>,
    ...listPages.value,
  ]
  const dark = colorMode.value === 'dark'
  return [
    {
      id: 'actions',
      label: 'Actions',
      items: [
        {
          label: 'Review changes',
          suffix: count.value === 1
            ? '1 change waiting'
            : count.value
              ? `${count.value} changes waiting`
              : 'Nothing waiting',
          icon: 'i-lucide-git-compare',
          onSelect: () => {
            reviewing.value = true
          },
        },
        {
          label: dark ? 'Switch to light mode' : 'Switch to dark mode',
          icon: dark ? 'i-lucide-sun' : 'i-lucide-moon',
          onSelect: () => {
            colorMode.preference = dark ? 'light' : 'dark'
          },
        },
        ...(fitted.hidden.value.size
          ? [
              {
                label: fitted.showAll.value
                  ? 'Hide unconfigured settings'
                  : 'Show hidden settings',
                icon: fitted.showAll.value ? 'i-lucide-eye-off' : 'i-lucide-eye',
                onSelect: () => {
                  fitted.showAll.value = !fitted.showAll.value
                },
              },
            ]
          : []),
      ],
    },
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
          label: fieldLabel(f),
          fieldName: f.label,
          description: settingDescription(place.label, f),
          icon: viewFor(r.key).icon,
          to: place.to,
          // Searched too (searchFuse), not shown.
          searchOptions: f.options?.map(o => o.label).join(' · '),
          refText: f.ref,
          options: f.options?.map(o => o.label),
          searchHelp: f.help,
        }
      })),
      postFilter: (q: string, items: Array<{ label?: string }>) => namesFirst(q, items).slice(0, 15),
    },
  ]
})
// Up to 50 found in all (the default, 12, let pages crowd out settings), and options and help
// searched as well as each one's name and place.
const searchFuse = {
  fuseOptions: {
    keys: [
      'fieldName',
      'searchOptions',
      'searchHelp',
      'refText',
    ],
  },
  resultLimit: 50,
}

// ⌘K's search box takes what's typed straight away: the dialog's own first focus is skipped (the
// first time it opens, that runs before the search box exists) and the box is focused once it's
// there.
function focusSearch(e: Event) {
  e.preventDefault()
  const dialog = e.target as HTMLElement
  let tries = 60
  const focus = () => {
    const input = dialog.querySelector('input')
    if (input)
      input.focus()
    else if (--tries)
      requestAnimationFrame(focus)
  }
  focus()
}

// The tab's title: the page's name from the sidebar (or the lists outside it). The overview sets
// its own.
const title = computed(() => {
  if (route.path === '/')
    return undefined
  const page = [
    ...nav.value.flat().flatMap(i => i.children ?? [i]),
    ...listPages.value,
  ].find(i => i.to === route.path)
  return typeof page?.label === 'string'
    ? page.label
    : 'Texecom Dashboard'
})
useHead({
  title: computed(() => title.value === undefined || title.value === 'Texecom Dashboard'
    ? title.value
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
  <UApp :toaster="{ position: 'bottom-right' }">
    <div v-if="auth.status.value !== 'ready'" class="min-h-dvh bg-default">
      <div v-if="auth.status.value === 'idle' || auth.status.value === 'checking'" class="flex justify-center py-24">
        <UIcon name="i-lucide-loader" class="size-8 animate-spin text-dimmed" />
      </div>
      <SignIn v-else />
    </div>

    <UDashboardGroup v-else unit="rem" storage="local" storage-key="texecom-dashboard">
      <UDashboardSidebar
        id="nav"
        v-model:collapsed="sidebarCollapsed"
        collapsible
        :default-size="17"
        :ui="{ body: 'gap-2', footer: 'border-t border-default' }"
      >
        <template #header="{ collapsed }">
          <div class="flex items-center gap-2 px-1">
            <UIcon name="i-lucide-shield" class="size-5 shrink-0 text-primary" />
            <span v-if="!collapsed" class="truncate font-semibold text-highlighted">Texecom Dashboard</span>
          </div>
        </template>
        <template #default="{ collapsed }">
          <UDashboardSearchButton :collapsed="collapsed" label="Find a setting" class="mb-1" />
          <UNavigationMenu
            v-for="(group, i) in nav"
            :key="`${i}-${i === 1 ? route.path : ''}`"
            :items="group"
            orientation="vertical"
            :collapsed="collapsed"
            :ui="{ linkLabel: collapsed ? 'sr-only block' : '' }"
            tooltip
            popover
          />
          <USwitch
            v-if="!collapsed && fitted.hidden.value.size"
            v-model="fitted.showAll.value"
            size="xs"
            class="mt-1 px-2.5 pb-1"
            label="Show hidden settings"
            :description="fitted.showAll.value ? undefined : notFittedNote(fitted.hidden.value)"
          />
        </template>
        <template #footer="{ collapsed }">
          <div class="flex w-full items-center gap-1" :class="collapsed ? 'justify-center' : 'justify-between'">
            <UDropdownMenu :items="menu">
              <UButton color="neutral" variant="ghost" class="min-w-0" :square="collapsed" :aria-label="collapsed ? 'Account' : undefined">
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

      <UDashboardSearch
        :groups="searchGroups"
        :fuse="searchFuse"
        :ui="{
          modal: 'sm:h-[min(38rem,calc(100dvh-4rem))]',
          itemLabel: 'whitespace-normal wrap-anywhere',
          itemDescription: 'whitespace-normal text-xs text-balance wrap-anywhere',
        }"
        placeholder="Find a setting, page or action"
        :color-mode="false"
        autofocus
        :content="{ onOpenAutoFocus: focusSearch }"
      />

      <NuxtPage />

      <ReviewChanges v-model:open="reviewing" />
    </UDashboardGroup>
  </UApp>
</template>
