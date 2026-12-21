import type { WirelessDiagnostics } from '~/utils/types'
import { useQuery } from '@pinia/colada'
import { useDocumentVisibility } from '@vueuse/core'

// Every wireless device's health as the service last read it, shared by the Wireless page and
// the summary on Diagnostics. Read again every minute while someone has a page open that shows
// it, and shortly after the panel logs something or a zone changes.

export type WirelessRow = ReturnType<typeof useWireless>['rows']['value'][number]

export function useWireless() {
  const { api } = useApi()
  const { recent, onConfigRead } = usePanel()

  // Under the config key: signing out forgets it and a send reads it again.
  const query = useQuery({
    key: [CONFIG_KEY, 'diagnostics', 'wireless'],
    query: ({ signal }) => api<WirelessDiagnostics>('diagnostics/wireless', { signal }),
    staleTime: 0,
  })
  const wireless = computed(() => query.data.value ?? null)
  const rows = computed(() => (wireless.value?.zones ?? []).map((zone) => {
    const warnings = wirelessWarnings(zone)
    return {
      ...zone,
      device: wireless.value!.devices.find(d => d.number === wirelessDevice(zone.zone)) ?? null,
      warnings,
      reported: hasWirelessReport(zone.radio),
      problems: wirelessProblems(warnings),
    }
  }))

  // Not in a background tab: each read takes the panel's time. It catches up when it's shown again.
  const visibility = useDocumentVisibility()
  let missed = false
  function load() {
    if (visibility.value === 'hidden') {
      missed = true
      return
    }
    missed = false
    void query.refetch()
  }
  watch(visibility, () => {
    if (missed)
      load()
  })
  const stopConfig = onConfigRead((resource, changed) => {
    if ((!resource || resource === 'zones' || resource === 'wireless') && (!changed || changed.length))
      load()
  })
  let timer: ReturnType<typeof setInterval> | undefined
  let soon: ReturnType<typeof setTimeout> | undefined
  onMounted(() => {
    timer = setInterval(load, 60_000)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    clearTimeout(soon)
    stopConfig()
  })
  watch(() => recent.value[0], (ev) => {
    if (ev && (ev.type === 'zone' || ev.type === 'log')) {
      clearTimeout(soon)
      soon = setTimeout(load, 2000)
    }
  })

  const receiverStatus = computed(() => {
    if (!wireless.value?.receivers?.length || wireless.value.live_error)
      return { color: 'neutral' as const, label: 'Unknown' }
    return query.error.value
      ? { color: 'neutral' as const, label: 'OK at last read' }
      : { color: 'success' as const, label: 'OK' }
  })

  return {
    wireless,
    rows,
    receiverStatus,
    notice: computed(() => wirelessReadNotice(wireless.value, query.error.value)),
    error: query.error,
    loading: query.isLoading,
    refetch: query.refetch,
  }
}
