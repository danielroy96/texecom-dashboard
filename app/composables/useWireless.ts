import type { WirelessDiagnostics } from '~/utils/types'
import { useQuery } from '@pinia/colada'

// Every wireless device's health as the service last read it, shared by the Wireless page and
// the summary on Diagnostics. Read again every minute while someone has a page open that shows
// it, and shortly after the panel logs something or a zone changes.

export type WirelessRow = ReturnType<typeof useWireless>['rows']['value'][number]

export function useWireless() {
  const { api } = useApi()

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

  // Receiver names come from expander settings.
  useDiagnosticRefresh(['zones', 'wireless', 'expanders'], query.refetch)

  const stale = computed(() => !!query.error.value && !!wireless.value)
  const okStatus = computed(() => stale.value
    ? { color: 'neutral' as const, label: 'OK at last read' }
    : { color: 'success' as const, label: 'OK' })
  const receiverStatus = computed(() => {
    if (!wireless.value?.receivers?.length || wireless.value.live_error)
      return { color: 'neutral' as const, label: 'Unknown' }
    return okStatus.value
  })

  return {
    wireless,
    rows,
    stale,
    okStatus,
    receiverStatus,
    notice: computed(() => wirelessReadNotice(wireless.value, query.error.value)),
    error: query.error,
    loading: query.isLoading,
    refetch: query.refetch,
  }
}
