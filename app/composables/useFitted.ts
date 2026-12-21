// Hide only pages we know aren't used. The sidebar follows the same reads
// as settings and Diagnostics, including a replacement when a panel update
// interrupts the first read. A direct link or search still opens any page.

export function useFitted() {
  const { schema } = usePanel()
  const supported = (key: string) => schema.value?.resources.some(r => r.key === key)
  const wireless = useConfigItems(() => supported('wireless')
    ? 'wireless'
    : undefined)
  const arcs = useConfigItems(() => supported('arcs')
    ? 'arcs'
    : undefined)
  const devices = useDiagnosticQuery('devices', {
    enabled: () => !!supported('expanders'),
    // The sidebar only needs a first read and invalidations. Diagnostics
    // checks again whenever it opens and shares its later updates here.
    staleTime: Infinity,
  })

  const showAll = ref(import.meta.client && localStorage.getItem('texecom-dashboard-show-all') === '1')
  watch(showAll, v => localStorage.setItem('texecom-dashboard-show-all', v
    ? '1'
    : '0'))

  const hidden = computed<Set<string>>((previous) => {
    const out = new Set<string>()
    if (wireless.status.value === 'success' && !wireless.items.value.some(i => wirelessLearned(i.values)))
      out.add('wireless')
    if (arcs.status.value === 'success' && arcs.items.value.every(i => i.values.protocol === 0))
      ['arcs', 'zone_reports', 'event_reports'].forEach(k => out.add(k))
    const network = devices.data.value
    if (devices.status.value === 'success' && network?.status_mapped && network.expanders.length
      && network.expanders.every(e => !networkDeviceInUse(e.status, true))) {
      out.add('expanders')
    }
    // Preserving the directory also preserves the selection in Find a setting.
    return previous?.size === out.size && [...out].every(key => previous.has(key))
      ? previous
      : out
  })

  const isHidden = (key: string) => !showAll.value && hidden.value.has(key)
  return { hidden, showAll, isHidden }
}
