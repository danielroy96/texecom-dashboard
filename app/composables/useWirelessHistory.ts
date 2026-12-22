import type { TrendPoint } from '~/utils/trend'
import type { WirelessHistory } from '~/utils/types'
import { useQuery } from '@pinia/colada'

const DAY = 24 * 3_600_000
/** The service reads them every hour, or every six when nobody has a page open: two missed is a gap. */
const MISSED = 13 * 3_600_000

export type WirelessKind = 'signal' | 'temperature_c'

/** Each wireless device's signal and temperature over the last days, as the service kept them. */
export function useWirelessHistory(days: () => number) {
  const { api } = useApi()
  const query = useQuery(() => {
    const asked = days()
    return {
      key: [CONFIG_KEY, 'wireless-history', asked],
      query: async ({ signal }) => {
        const history = await api<WirelessHistory>(`diagnostics/wireless/history?days=${asked}`, { signal })
        const to = Date.now()
        return { ...history, from: to - asked * DAY, to }
      },
      staleTime: 10 * 60_000,
    }
  })

  function points(zone: number, kind: WirelessKind, most: number): TrendPoint[] {
    const data = query.data.value
    if (!data)
      return []
    return thin(data.samples.flatMap((s) => {
      const v = s.zones[zone]?.[kind]
      return typeof v === 'number'
        ? [
            {
              t: Date.parse(s.at),
              v,
            },
          ]
        : []
    }), data.from, data.to, most)
  }

  return {
    query,
    points,
    /** The longest break a line still crosses, once the points are thinned to `most`. */
    gap: (most: number) => Math.max(MISSED, days() * DAY / most * 2.5),
  }
}
