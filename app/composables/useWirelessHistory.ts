import type { WirelessKind } from '~/utils/trend'
import type { WirelessHistory } from '~/utils/types'
import { useQuery } from '@pinia/colada'

const DAY = 24 * 3_600_000
export const WIRELESS_RANGES = [
  { label: '7 days', value: 7 },
  { label: '30 days', value: 30 },
  { label: '1 year', value: 365 },
]

/** Parse the archive once for all the charts on the page and in the drawer. */
export function useWirelessHistory(days: () => number) {
  const { api } = useApi()
  const query = useQuery(() => {
    const asked = days()
    return {
      key: [CONFIG_KEY, 'wireless-history', asked],
      query: async ({ signal }) => {
        const history = await api<WirelessHistory>(`diagnostics/wireless/history?days=${asked}`, { signal })
        const to = Date.now()
        const samples = history.samples.map(s => ({
          t: Date.parse(s.at),
          zones: s.zones,
        }))
        return {
          samples,
          kept: history.kept,
          from: to - asked * DAY,
          to,
        }
      },
      staleTime: 10 * 60_000,
    }
  })

  function points(zone: number, kind: WirelessKind, most: number) {
    const data = query.data.value
    return data
      ? wirelessPoints(data, zone, kind, most)
      : []
  }

  const { data, error, isLoading, refetch } = query
  return {
    data,
    error,
    isLoading,
    refetch,
    points,
  }
}
