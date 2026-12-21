import type { DeviceDiagnostics, WirelessDiagnostics, ZonesDiagnostics } from '~/utils/types'
import { useQuery } from '@pinia/colada'

interface Diagnostics {
  devices: DeviceDiagnostics
  wireless: WirelessDiagnostics
  zones: ZonesDiagnostics
}

// The sidebar can share the page's device read. Opening a diagnostics page
// checks again immediately. Signing out drops all three entries with config.
export function useDiagnosticQuery<K extends keyof Diagnostics>(name: K, options: {
  enabled?: () => boolean
  staleTime?: number
} = {}) {
  const { api } = useApi()
  return useQuery(() => {
    const enabled = options.enabled?.() ?? true
    return {
      key: [
        CONFIG_KEY,
        'diagnostics',
        enabled ? name : '',
      ],
      query: ({ signal }) => api<Diagnostics[K]>(`diagnostics/${name}`, { signal }),
      staleTime: options.staleTime ?? 0,
      enabled,
    }
  })
}
