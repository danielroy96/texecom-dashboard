import type { MaybeRefOrGetter } from 'vue'
import type { Item } from '~/utils/types'
import { useQuery, useQueryCache } from '@pinia/colada'

// Settings as read from the panel, kept per resource in Pinia Colada's query cache for the
// whole sign-in. A page shows what was last read at once and reads again behind it. Everything
// that reads a resource's items goes through here, so a page, the keypad sounder and the omit
// buttons share one read instead of each asking the panel.

export interface ConfigItems {
  items: Item[]
  /** When the oldest bytes in the answer were read from the panel. */
  read_at?: string
  /** Some of it is over a minute old, or from before a change was made or logged. */
  stale?: boolean
  /** The service is reading it again behind this answer: a `config` event follows. */
  checking?: boolean
}
type Api = ReturnType<typeof useApi>['api']

/**
 * Every cached settings read starts with this key, for invalidating them all.
 * A resource's items are [CONFIG_KEY, 'items', resource], including on topic pages.
 */
export const CONFIG_KEY = 'config'

// Reads ask for whatever the service has cached (?stale=1): it answers at once and reads the
// panel again behind the answer when that's old, then says so with a `config` event (usePanel),
// which reads the resource here again. "Read again" asks the panel itself (?fresh=1).
function options(api: Api, resource: string, fresh = false) {
  return {
    key: [CONFIG_KEY, 'items', resource],
    query: async ({ signal }: { signal: AbortSignal }) => {
      const res = await api<ConfigItems>(`config/${resource}?${fresh ? 'fresh' : 'stale'}=1`, { signal })
      if (!res.stale)
        notePanelValues(resource, res.items)
      return res
    },
  }
}

/**
 * Reads outside a page's own query: a resource's items (from the cache while they're recent),
 * a read straight from the panel, and forgetting every read (after a send, or on sign-out).
 * Call in setup: the query keeps the signed-in API from there.
 */
export function useConfig() {
  const { api } = useApi()
  const queryCache = useQueryCache()

  const entry = (resource: string) => queryCache.ensure(options(api, resource))

  /** A resource's items: the cached read while it's recent, else read now (shared if under way). */
  async function items(resource: string): Promise<Item[]> {
    const state = await queryCache.refresh(entry(resource))
    if (state.status !== 'success')
      throw state.error ?? new Error(`No ${resource} read`)
    return state.data.items
  }

  /**
   * Read a resource again, skipping the service's cache too ("Read again"). The new read goes
   * into the same cache entry, so every page showing it follows. Rejects if the read fails; the
   * failure is also kept on the entry, for pages watching it.
   */
  async function readAgain(resource: string): Promise<Item[]> {
    const e = entry(resource)
    const state = await queryCache.fetch(e, { ...e.options!, query: options(api, resource, true).query })
    if (state.status !== 'success')
      throw state.error ?? new Error(`No ${resource} read`)
    return state.data.items
  }

  /** Mark every read stale: pages showing one read again now, the rest when next opened. */
  function invalidate() {
    return queryCache.invalidateQueries({
      key: [CONFIG_KEY],
    })
  }

  /**
   * The service has read a resource again (a `config` event): read it here again, from the
   * service's now fresh cache, with every page built from it. An empty resource means any of
   * them (the event stream came back after dropping, so some may have been missed).
   */
  function changed(resource: string) {
    void queryCache.invalidateQueries(resource
      ? {
          key: [CONFIG_KEY, 'items', resource],
          exact: true,
        }
      : {
          key: [CONFIG_KEY],
        })
  }

  /** Forget every read: on sign-out, nothing of the panel stays in memory. */
  function clear() {
    for (const e of queryCache.getEntries({
      key: [CONFIG_KEY],
    }))
      queryCache.remove(e)
  }

  return {
    items,
    cachedItems: (resource: string) => queryCache.getQueryData<ConfigItems>([CONFIG_KEY, 'items', resource])?.items,
    readAgain,
    invalidate,
    changed,
    clear,
  }
}

/**
 * A page's view of one resource: the last read at once (if there is one), read again behind it
 * when it's older than the cache's staleTime. `items` is empty until the first read; `isLoading`
 * is true while any read is under way, `isPending` only before the first one has finished.
 */
export function useConfigItems(resource: MaybeRefOrGetter<string | undefined>) {
  const { api } = useApi()
  const { readAgain } = useConfig()
  const query = useQuery(() => {
    const key = toValue(resource)
    return {
      ...options(api, key ?? ''),
      enabled: !!key,
    }
  })
  const items = computed(() => query.data.value?.items ?? [])
  // A fast background check can finish before the first events stream opens.
  // If its notification never arrives, look in the shared cache once more.
  // A busy panel can still be checking. Leave further updates to its events.
  watch(() => query.data.value?.checking && !query.error.value && toValue(resource), (key, _, onCleanup) => {
    if (!key)
      return
    const timer = setTimeout(() => {
      if (!query.isLoading.value)
        void query.refetch()
    }, 2000)
    onCleanup(() => clearTimeout(timer))
  }, { immediate: true })
  return {
    ...query,
    items,
    readAt: computed(() => query.data.value?.read_at ?? null),
    stale: computed(() => !!query.data.value?.stale),
    checking: computed(() => !!query.data.value?.checking),
    /** Read again from the panel. A failure shows in `error`, as for any other read. */
    readAgain: async () => {
      const key = toValue(resource)
      if (key)
        await readAgain(key).catch(() => {})
    },
  }
}
