// Related settings still open when no fitted ARC appears in the sidebar.
export function useCommunicationsLinks() {
  const { schema } = usePanel()
  const route = useRoute()
  return computed(() => {
    const resources = schema.value?.resources ?? []
    const pages = [
      'arcs',
      'comms',
      'zone_reports',
      'event_reports',
    ].flatMap((key) => {
      const resource = resources.find(r => r.key === key)
      return resource
        ? [
            {
              label: resourceLabel(resource),
              icon: viewFor(key).icon,
              to: `/settings/${key}`,
            },
          ]
        : []
    })
    const reporting = TOPICS.reporting
    if (reporting?.parts.some(p => resources.some(r => r.key === p.resource)))
      pages.push({ label: reporting.label, icon: reporting.icon, to: '/settings/topic/reporting' })
    return pages.filter(p => p.to !== route.path)
  })
}
