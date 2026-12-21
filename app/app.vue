<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'
import { useMediaQuery } from '@vueuse/core'

const auth = useAuth()
const panel = usePanel()
const { clearOnSignOut, count, savedAt } = useChanges()
const fitted = useFitted()
const config = useConfig()
const reviewing = useReviewing()
const route = useRoute()
const colorMode = useColorMode()
// The sidebar folded to its icons (the navbar's button, remembered with the sidebar's width).
const sidebarCollapsed = ref(false)
// DashboardSidebar hides its desktop layout at lg. Retire its portalled popovers
// and the mobile drawer when the visible layout changes, e.g. rotating a tablet.
const desktop = useMediaQuery('(min-width: 64rem)')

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
    config.clear()
    forgetScreens()
    fitted.reset()
    reviewing.value = false
    // Staged changes survive a reload (the sign-in is checked again first), but not a sign-out
    // or a refused sign-in.
    if (s === 'signed-out' || s === 'forbidden')
      clearOnSignOut()
  }
})

// The service read some settings again behind what it showed: pages showing them follow.
panel.onConfigRead(config.changed)

// After a send, every settings read is out of date: pages showing one read again now.
watch(savedAt, () => {
  void config.invalidate().finally(() => fitted.check(true))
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

const alertLabel = computed(() => alertCount.value
  ? `Overview · ${alertCount.value} ${alertCount.value === 1
    ? 'alert'
    : 'alerts'}`
  : 'Overview')

// Keep one directory for navigation, search and tab titles. The sidebar omits
// whole panel-wide lists and unconfigured hardware, but direct links still work.
const settings = computed(() => {
  const resources = panel.schema.value?.resources ?? []
  return [
    ...resources.map(r => ({
      group: viewFor(r.key).group,
      hidden: fitted.isHidden(r.key),
      label: resourceLabel(r),
      icon: viewFor(r.key).icon,
      to: `/settings/${r.key}`,
    })),
    ...Object.entries(TOPICS)
      .filter(([, t]) => t.parts.some(p => resources.some(r => r.key === p.resource)))
      .map(([slug, t]) => ({
        group: t.group,
        hidden: slug === 'reporting' && fitted.isHidden('arcs'),
        label: t.label,
        icon: t.icon,
        to: `/settings/topic/${slug}`,
      })),
  ].map(page => ({
    ...page,
    // A direct link or a search can open a page normally hidden on this panel.
    hidden: page.hidden && page.to !== route.path,
  }))
})
const settingPages = computed(() => NAV_GROUPS.map(group => ({
  group,
  pages: settings.value.filter(p => p.group === group && !p.hidden)
    .map(({ label, icon, to }) => ({ label, icon, to })),
})).filter(g => g.pages.length))
const listPages = computed(() => settings.value.filter(p => !p.group || p.hidden))

// Search the names already in the live snapshot. No extra panel reads or user records.
function buildZoneLinks() {
  const resource = panel.schema.value?.resources.find(r => r.key === 'zones')
  if (!resource)
    return []
  return Object.entries(panel.state.value?.zones ?? {}).map(([n, zone]) => ({
    number: Number(n),
    name: zone.name,
    label: itemTitle(resource, Number(n), { name: zone.name }),
    description: zone.type_name,
    icon: viewFor('zones').icon,
    to: zoneSettings(Number(n)),
    exactQuery: true,
  }))
}

// Nuxt UI highlights the first result when the groups change. Activity and alert
// counts mustn't move the operator's selection, even on a busy panel.
const zoneLinks = computed<ReturnType<typeof buildZoneLinks>>((previous) => {
  const links = buildZoneLinks()
  return previous?.length === links.length && previous.every((zone, i) =>
    zone.number === links[i]!.number && zone.label === links[i]!.label && zone.description === links[i]!.description)
    ? previous
    : links
})
const overview = { label: 'Overview', icon: 'i-lucide-gauge', to: '/' }
const statusPages = [
  { label: 'Diagnostics', icon: 'i-lucide-activity', to: '/diagnostics' },
  { label: 'Walk test', icon: 'i-lucide-footprints', to: '/walk-test' },
  { label: 'System tests', icon: 'i-lucide-flask-conical', to: '/tests' },
]
const logPages = [
  { label: 'Event logs', icon: 'i-lucide-scroll-text', to: '/log' },
  { label: 'Settings history', icon: 'i-lucide-history', to: '/history' },
  { label: 'Backup and restore', icon: 'i-lucide-archive-restore', to: '/backups' },
]

// The sidebar: the everyday pages, then the settings sections (a section with one page is that
// page; the others fold, open where the current page is), then the logs. A section
// always opens its list, even after switching from the desktop rail to the mobile menu.
const nav = computed<NavigationMenuItem[][]>(() => [
  [
    {
      ...overview,
      tooltip: { text: alertLabel.value },
      badge: alertCount.value
        ? {
            label: String(alertCount.value),
            color: 'error',
            variant: 'subtle',
          }
        : undefined,
    },
    ...statusPages,
  ],
  [
    { label: 'Settings', type: 'label' },
    ...settingPages.value.map(({ group, pages }): NavigationMenuItem => pages.length === 1
      ? pages[0]!
      : {
          label: group,
          value: group,
          icon: NAV_GROUP_ICONS[group],
          defaultOpen: pages.some(p => route.path === p.to),
          children: pages,
          active: desktop.value && sidebarCollapsed.value && pages.some(p => route.path === p.to),
        }),
  ],
  [
    { label: 'Logs and backups', type: 'label' },
    ...logPages,
  ],
])

const pages = computed(() => [
  overview,
  ...statusPages,
  ...settingPages.value.flatMap(group => group.pages),
  ...logPages,
  ...listPages.value,
].map(({ label, icon, to }) => ({ label, icon, to, exactQuery: true })))

// Match a page by its whole title before fuzzy field help, so "Reporting"
// opens that page rather than one of the reporting channel settings.
function exactPage(query: string) {
  const q = query.trim().toLowerCase()
  return pages.value.find(p => p.label.toLowerCase() === q)
}

const searchFields = computed(() => {
  const resources = panel.schema.value?.resources ?? []
  return resources.flatMap(r => r.fields.filter(f => !f.detail).map((f) => {
    const place = settingPlace(r, f)
    return {
      label: fieldLabel(f),
      fieldName: f.label,
      description: settingDescription(place.label, f),
      icon: viewFor(r.key).icon,
      to: place.to,
      exactQuery: true,
      // Searched too (searchFuse), not shown.
      searchOptions: f.options?.map(o => o.label).join(' · '),
      refText: f.ref,
      options: f.options?.map(o => o.label),
      searchHelp: f.help,
    }
  }))
})
const searchTerm = ref('')
const searchGroups = computed(() => {
  const dark = colorMode.value === 'dark'
  return [
    {
      id: 'direct',
      label: 'Open',
      items: [
        ...pages.value,
        ...zoneLinks.value,
      ],
      ignoreFilter: true,
      postFilter: (q: string) => {
        const page = exactPage(q)
        const zones = matchingZones(q, zoneLinks.value)
        return page
          ? [page, ...zones]
          : zones
      },
    },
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
      items: pages.value,
      postFilter: (q: string, items: Array<{ label?: string }>) => {
        const page = exactPage(q)
        return page
          ? items.filter(item => item.label !== page.label)
          : items
      },
    },
    {
      id: 'settings',
      label: 'Settings',
      items: searchFields.value,
      postFilter: settingResults,
    },
  ]
})
// Up to 50 found in all (the default, 12, let pages crowd out settings), and options and help
// searched as well as each one's name and place.
const searchFuse = {
  fuseOptions: {
    // A query like "Entry 2 delay" should not offer every setting mentioning 2.
    tokenMatch: 'all' as const,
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
  return pages.value.find(p => p.to === route.path)?.label ?? 'Texecom Dashboard'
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
    <main v-if="auth.status.value !== 'ready'" class="flex min-h-dvh items-center justify-center bg-muted p-4 short:py-2">
      <div v-if="auth.status.value === 'idle' || auth.status.value === 'checking'" role="status" class="flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-5 motion-safe:animate-spin" />
        Checking sign-in…
      </div>
      <LazySignIn v-else />
    </main>

    <!-- Only the individual panels scroll. An overflow-hidden frame can itself
         scroll on focus, taking the navbar out of view with it. -->
    <UDashboardGroup v-else class="overflow-clip" unit="rem" storage="local" storage-key="texecom-dashboard">
      <UDashboardSidebar
        id="nav"
        :key="desktop ? 'desktop' : 'mobile'"
        v-model:collapsed="sidebarCollapsed"
        collapsible
        :default-size="17"
        :ui="{ body: 'gap-2', footer: 'border-t border-default' }"
      >
        <template #header="{ collapsed }">
          <div class="flex items-center gap-2" :class="collapsed ? 'w-full justify-center' : 'px-1'">
            <UIcon name="i-lucide-shield" class="size-5 shrink-0 text-primary" />
            <span v-if="!collapsed" class="truncate font-semibold text-highlighted">Texecom Dashboard</span>
          </div>
        </template>
        <template #default="{ collapsed }">
          <UDashboardSearchButton :collapsed="collapsed" :tooltip="collapsed" label="Find a setting" class="mb-1" />
          <!-- Nuxt UI reads defaultOpen when it mounts. On a direct visit the schema arrives after the sidebar. -->
          <UNavigationMenu
            v-for="(group, i) in nav"
            :key="i === 1 ? `settings-${route.path}-${!!panel.schema.value}` : i"
            :items="group"
            orientation="vertical"
            :collapsed="collapsed"
            :ui="{ linkLabel: collapsed ? 'sr-only block' : '' }"
            tooltip
            :popover="{ mode: 'click' }"
          >
            <template v-if="collapsed" #item-leading="{ item, ui, active }">
              <UTooltip v-if="item.children" :text="item.label" :content="{ side: 'right' }" :delay-duration="0">
                <span class="relative -m-1.5 flex size-8 shrink-0 items-center justify-center">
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
              <UTooltip text="Account" :disabled="!collapsed" :content="{ side: 'right' }">
                <UButton color="neutral" variant="ghost" class="min-w-0" :class="{ 'p-0.5': collapsed }" :square="collapsed" :aria-label="collapsed ? 'Account' : undefined">
                  <UUser
                    :name="collapsed ? undefined : auth.user.value?.name"
                    :avatar="{ icon: 'i-lucide-user' }"
                    size="sm"
                  />
                </UButton>
              </UTooltip>
            </UDropdownMenu>
            <UColorModeButton v-if="!collapsed" />
          </div>
        </template>
      </UDashboardSidebar>

      <!-- Search local names immediately so Enter cannot run the previous query's first action. -->
      <UDashboardSearch
        v-model:search-term="searchTerm"
        title="Find a setting, zone or page"
        :groups="searchGroups"
        :fuse="searchFuse"
        :search-delay="0"
        :ui="{
          modal: 'sm:h-[min(38rem,calc(100dvh-4rem))]',
          itemLabel: 'whitespace-normal wrap-anywhere',
          itemLabelSuffix: 'text-muted',
          itemDescription: 'whitespace-normal text-xs wrap-anywhere',
        }"
        placeholder="Find a setting, zone or page"
        :color-mode="false"
        autofocus
        :content="{ onOpenAutoFocus: focusSearch }"
        @update:open="v => { if (v) searchTerm = '' }"
      >
        <template #empty>
          <UEmpty
            size="sm" variant="naked" icon="i-lucide-search-x" title="No matches"
            description="Try a zone number like Z9, a setting such as Force omit or a reference like Area timers 3."
          />
        </template>
      </UDashboardSearch>

      <NuxtPage />

      <ReviewChanges v-model:open="reviewing" />
    </UDashboardGroup>
  </UApp>
</template>
