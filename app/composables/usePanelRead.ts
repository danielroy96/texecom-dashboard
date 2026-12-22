import type { Alerts, Chime, Clock, KeypadScreen, LogPage, Snapshot, SnapshotDiff, Tests, WriteEntry } from '~/utils/types'
import { useQuery, useQueryCache } from '@pinia/colada'

// Everything read from the service that isn't a resource's settings (useConfig) or a diagnostics
// page's reading (useDiagnosticQuery), in the same cache and under the same key: a page shows the
// last answer at once and always asks again behind it, a send or a dropped event stream makes them
// all out of date, and signing out forgets them.
//
// The last answer is for looking at. Don't offer an action that depends on it until `checked`.

interface Reads {
  'alerts': Alerts
  'chime': Chime
  'clock': Clock
  'display/screens': { screens: KeypadScreen[] | null }
  'snapshots': { snapshots: Snapshot[] | null }
  'tests': Tests
  'writes': { writes: WriteEntry[] | null }
}
type Api = ReturnType<typeof useApi>['api']

// What the panel is doing now goes out of date: once off screen, it's kept no longer than the
// time between two reads on screen, so an old alarm or clock doesn't greet someone coming back.
const KEEP: Partial<Record<keyof Reads, number>> = {
  alerts: 60_000,
  chime: 60_000,
  clock: 5 * 60_000,
  tests: 30_000,
}

function options<K extends keyof Reads>(api: Api, name: K) {
  return {
    key: [CONFIG_KEY, 'read', name],
    query: ({ signal }: { signal: AbortSignal }) => api<Reads[K]>(name, { signal }),
    staleTime: 0,
    ...(KEEP[name] && { gcTime: KEEP[name] }),
  }
}

/** One of the service's reads, shared by everything on screen that shows it. */
export function usePanelRead<K extends keyof Reads>(name: K) {
  const { api } = useApi()
  const queryCache = useQueryCache()
  const query = useQuery(() => options(api, name))

  // Each finished read replaces the state, so the first good one since this opened means what's
  // shown isn't left from an earlier visit. A later failure shows in `error`.
  const checked = ref(false)
  watch(query.state, (state) => {
    if (state.status !== 'error')
      checked.value = state.status === 'success'
  }, { flush: 'sync' })

  /** Show an answer a command gave, dropping any read that went out before it. */
  function put(data: Reads[K]) {
    const filter = { key: options(api, name).key, exact: true }
    if (!queryCache.getEntries(filter).length)
      return // signed out meanwhile
    queryCache.cancelQueries(filter)
    queryCache.setQueryData(filter.key, data as never)
  }

  const loading = computed(() => query.isLoading.value || query.isPending.value)
  return {
    data: query.data,
    error: query.error,
    /** A read is under way, or none has finished yet. */
    loading,
    checked,
    /** A control that relies on this reading must wait for the latest request to succeed. */
    current: computed(() => checked.value && !loading.value && !query.error.value),
    put,
    /** Ask again now, dropping a read under way. Never rejects: a failure shows in `error`. */
    refetch: () => query.refetch(),
    /** The read under way, or else a new one. */
    refresh: () => query.refresh(),
  }
}

/** The same reads for something that isn't on screen itself (the keypad sounder). */
export function useSharedRead<K extends keyof Reads>(name: K) {
  const { api } = useApi()
  const queryCache = useQueryCache()

  /**
   * The answer read in the last `maxAge` ms, or the read under way, or else a new one. Without
   * `maxAge` it's always a new one, for seeing what a command just changed.
   */
  return async (maxAge?: number): Promise<Reads[K]> => {
    const entry = queryCache.ensure(options(api, name))
    if (maxAge === undefined)
      return (await queryCache.fetch(entry)).data as Reads[K]
    const state = entry.state.value
    if (state.status === 'success' && Date.now() - entry.when < maxAge)
      return state.data as Reads[K]
    return (await queryCache.refresh(entry)).data as Reads[K]
  }
}

/** What changed between two snapshots. Snapshots never change, so each pair is only asked for once. */
export function useSnapshotDiff(pair: () => { from: number, to: number } | undefined) {
  const { api } = useApi()
  return useQuery(() => {
    const p = pair()
    return {
      key: [
        CONFIG_KEY,
        'diff',
        p?.from ?? 0,
        p?.to ?? 0,
      ],
      query: ({ signal }: { signal: AbortSignal }) => api<SnapshotDiff>(`snapshots/${p!.from}/diff/${p!.to}`, { signal }),
      staleTime: Number.POSITIVE_INFINITY,
      enabled: !!p,
    }
  })
}

/**
 * The newest page of each log and date range. The page itself adds the older ones and decides when
 * to read again, so a reconnect never swaps the list under someone scrolling through it.
 */
export function useLogPages() {
  const queryCache = useQueryCache()
  const keyOf = (log: string, dates: { from: string, to: string }) => [
    CONFIG_KEY,
    'log',
    log,
    dates.from,
    dates.to,
  ]
  return {
    last: (log: string, dates: { from: string, to: string }) => queryCache.getQueryData<LogPage>(keyOf(log, dates)),
    keep(log: string, dates: { from: string, to: string }, page: LogPage) {
      const key = keyOf(log, dates)
      queryCache.ensure({
        key,
        query: async () => page,
      }) // with options, so it's dropped in time
      queryCache.setQueryData(key, page)
    },
  }
}
