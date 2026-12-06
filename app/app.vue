<script setup lang="ts">
const auth = useAuth()
const panel = usePanel()
const { count } = useChanges()
const reviewing = ref(false)

onMounted(() => {
  void auth.start()
})
watch(() => auth.status.value, (s) => {
  if (s === 'ready')
    void panel.start()
})

// The settings in the manual's order, grouped: Detection, People, Devices, System, then logs.
const nav = computed(() => {
  const resources = panel.schema.value?.resources ?? []
  return [
    [
      { label: 'Overview', icon: 'i-lucide-gauge', to: '/' },
      { label: 'Diagnostics', icon: 'i-lucide-activity', to: '/diagnostics' },
      { label: 'Walk test', icon: 'i-lucide-footprints', to: '/walk-test' },
      { label: 'System tests', icon: 'i-lucide-bell-ring', to: '/tests' },
    ],
    ...NAV_GROUPS.map(group => [
      { label: group, type: 'label' as const },
      ...resources.filter(r => viewFor(r.key).group === group).map(r => ({
        label: r.label,
        icon: viewFor(r.key).icon,
        to: `/settings/${r.key}`,
      })),
    ]).filter(items => items.length > 1),
    [
      { label: 'Logs', type: 'label' as const },
      { label: 'Event logs', icon: 'i-lucide-scroll-text', to: '/log' },
      { label: 'Settings history', icon: 'i-lucide-history', to: '/history' },
    ],
  ]
})

const area1 = computed(() => panel.state.value?.areas['1']?.state ?? null)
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
      <UDashboardSidebar collapsible :ui="{ footer: 'border-t border-default' }">
        <template #header="{ collapsed }">
          <div class="flex items-center gap-2 px-1">
            <UIcon name="i-lucide-shield" class="size-5 shrink-0 text-primary" />
            <span v-if="!collapsed" class="truncate font-semibold text-highlighted">Alarm</span>
          </div>
        </template>
        <template #default="{ collapsed }">
          <UNavigationMenu
            v-for="(group, i) in nav"
            :key="i"
            :items="group"
            orientation="vertical"
            :collapsed="collapsed"
          />
        </template>
        <template #footer="{ collapsed }">
          <div class="flex w-full items-center justify-between gap-1">
            <UDropdownMenu :items="menu">
              <UButton icon="i-lucide-circle-user" color="neutral" variant="ghost" :label="collapsed ? undefined : auth.user.value?.name" />
            </UDropdownMenu>
            <UColorModeButton v-if="!collapsed" />
          </div>
        </template>
      </UDashboardSidebar>

      <UDashboardPanel>
        <template #header>
          <UDashboardNavbar :title="panel.info.value?.panel?.model ?? 'Alarm'">
            <template #right>
              <UBadge
                v-if="area1 && AREA_STATES[area1]"
                :color="AREA_STATES[area1]!.color"
                variant="subtle"
                :icon="AREA_STATES[area1]!.icon"
                :label="AREA_STATES[area1]!.label"
              />
              <UBadge
                v-if="panel.info.value && !panel.info.value.link"
                color="error"
                variant="subtle"
                icon="i-lucide-unplug"
                label="Panel offline"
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
        </template>
        <template #body>
          <UAlert
            v-if="panel.loadError.value"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Can't reach the alarm service"
            :description="panel.loadError.value"
            class="mb-4"
          />
          <NuxtPage />
        </template>
      </UDashboardPanel>

      <ReviewChanges v-model:open="reviewing" />
    </UDashboardGroup>
  </UApp>
</template>
